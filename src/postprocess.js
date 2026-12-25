import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

/**
 * P6: ミニチュア写真ルック（ポストプロセス＆画質プリセット）調整用定数
 */
export const LOOK_CFG = {
  // 弱ブルーム（明るいパステル床・壁・雲・人形は一切光らせず、マズル・3反射星・窓・強いツヤだけ上品に光らせる）
  BLOOM: {
    STRENGTH_HIGH: 0.18,
    STRENGTH_MEDIUM: 0.14,
    RADIUS: 0.28,
    THRESHOLD_HDR: 2.25,       // 明るいパステル空間（リニア最大~2.0）で白霞を完全防止する高しきい値
    THRESHOLD_LDR: 0.98,       // WebGL1フォールバック時
    MEDIUM_RES_SCALE: 0.65,    // 中設定時のブルーム解像度倍率（軽量化）
  },

  // 統合ルックシェーダー（チルトシフト＋色収差＋ビネット＋フィルムグレイン）
  GRADE: {
    VIGNETTE_BASE: 0.16,       // 常時の柔らかいミニチュアレンズ周辺減光
    VIGNETTE_DAMAGE: 0.24,     // 被弾パルス時の追加ビネット
    VIGNETTE_LOW_HP: 0.16,     // 低HP時の追加ビネット（CSS補色ビネットと協調）
    VIGNETTE_INNER: 0.38,
    VIGNETTE_OUTER: 0.94,

    CA_BASE: 0.00065,          // ごく弱い光学色収差（周辺のみ・中央は0）
    CA_DAMAGE: 0.0036,         // 被弾時の色収差パルス
    CA_LOW_HP: 0.0014,         // 低HP時の微弱色収差

    GRAIN_HIGH: 0.015,         // 繊細なフィルム粒状感（高画質）
    GRAIN_MEDIUM: 0.009,       // 中画質
    GRAIN_REDUCED: 0.005,      // prefers-reduced-motion 時

    // ミニチュア写真風チルトシフト（タイトル＆リザルト画面のみ有効）
    TILT_SHIFT_BLUR_PX: 5.2,   // 上下端の最大ボケ半径（CSSピクセル相当）
    TILT_SHIFT_CENTER: 0.50,   // ピント中央（画面高さ比）
    TILT_SHIFT_BAND: 0.22,     // くっきり領域の半幅
    TILT_SHIFT_FALLOFF: 0.26,  // ボケ遷移幅
    TILT_SHIFT_SAT_BOOST: 0.06,// ミニチュア撮影写真風の軽微な彩度強調

    TILT_SHIFT_LERP_K: 6.5,
    DAMAGE_DECAY_K: 6.2,
    LOW_HP_LERP_K: 5.5,
  },

  // 画質プリセット（低 / 中 / 高）
  QUALITY_PRESETS: {
    high: {
      label: '高',
      maxDpr: 2.0,
      shadowSize: 2048,
      shadowRadius: 3.2,
      useComposer: true,
      bloom: true,
      fxaa: true,
      msaaSamples: 4,
      dustRatio: 1.0,
      godRayOpacity: 1.0,
    },
    medium: {
      label: '中',
      maxDpr: 1.5,
      shadowSize: 1024,
      shadowRadius: 2.4,
      useComposer: true,
      bloom: true,
      fxaa: true,
      msaaSamples: 0,
      dustRatio: 0.6,
      godRayOpacity: 0.85,
    },
    low: {
      label: '低',
      maxDpr: 1.0,
      shadowSize: 512,
      shadowRadius: 1.5,
      useComposer: false,      // 低画質はポストプロセス完全バイパスで最速描画
      bloom: false,
      fxaa: false,
      msaaSamples: 0,
      dustRatio: 0.25,
      godRayOpacity: 0.55,
    },
  },

  // 自動画質（直近2秒の平均FPSが50未満なら1段階下げる）
  AUTO_FPS: {
    WINDOW_SEC: 2.0,
    DOWNGRADE_FPS: 50,
    MIN_SAMPLES: 28,
    WARMUP_SEC: 2.5,
    COOLDOWN_SEC: 3.5,
    MAX_RING_SIZE: 240,
  },
};

export const QUALITY_LABELS = {
  auto: '自動',
  high: '高',
  medium: '中',
  low: '低',
};

const _baseVigColor = new THREE.Color(0x181f33);
const _damageVigColor = new THREE.Color(0x5a1626);
const _lowHpVigColor = new THREE.Color(0x3a1c36);
const _tmpVigColor = new THREE.Color();

/**
 * ビネット・ごく弱い色収差・フィルムグレイン・チルトシフト（被写界深度風ボケ）を
 * 1パスに統合したカスタムポストプロセスシェーダー（OutputPass後のsRGB空間で適用）
 */
const ToyboxLookShader = {
  name: 'ToyboxLookShader',
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uTime: { value: 0 },
    uVignette: { value: LOOK_CFG.GRADE.VIGNETTE_BASE },
    uVignetteInner: { value: LOOK_CFG.GRADE.VIGNETTE_INNER },
    uVignetteOuter: { value: LOOK_CFG.GRADE.VIGNETTE_OUTER },
    uVignetteColor: { value: new THREE.Color(0x181f33) },
    uChromatic: { value: LOOK_CFG.GRADE.CA_BASE },
    uGrain: { value: LOOK_CFG.GRADE.GRAIN_HIGH },
    uTiltShift: { value: 0 },
    uTiltCenter: { value: LOOK_CFG.GRADE.TILT_SHIFT_CENTER },
    uTiltBand: { value: LOOK_CFG.GRADE.TILT_SHIFT_BAND },
    uTiltFalloff: { value: LOOK_CFG.GRADE.TILT_SHIFT_FALLOFF },
    uTiltBlurPx: { value: LOOK_CFG.GRADE.TILT_SHIFT_BLUR_PX },
    uTiltSatBoost: { value: LOOK_CFG.GRADE.TILT_SHIFT_SAT_BOOST },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uTime;
    uniform float uVignette;
    uniform float uVignetteInner;
    uniform float uVignetteOuter;
    uniform vec3 uVignetteColor;
    uniform float uChromatic;
    uniform float uGrain;
    uniform float uTiltShift;
    uniform float uTiltCenter;
    uniform float uTiltBand;
    uniform float uTiltFalloff;
    uniform float uTiltBlurPx;
    uniform float uTiltSatBoost;

    varying vec2 vUv;

    // 高速・バンディングレスな擬似ランダムノイズ
    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    vec3 sampleTiltBlurred(vec2 uv, float radiusPx) {
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));
      vec2 r = texel * radiusPx;
      // 9タップの滑らかな円盤ボケ（ミニチュアレンズの柔らかい前ボケ・後ボケ）
      vec3 acc = texture2D(tDiffuse, uv).rgb * 0.20;
      acc += texture2D(tDiffuse, clamp(uv + vec2( 0.000,  0.550) * r, 0.001, 0.999)).rgb * 0.11;
      acc += texture2D(tDiffuse, clamp(uv + vec2( 0.476, -0.275) * r, 0.001, 0.999)).rgb * 0.11;
      acc += texture2D(tDiffuse, clamp(uv + vec2(-0.476, -0.275) * r, 0.001, 0.999)).rgb * 0.11;
      acc += texture2D(tDiffuse, clamp(uv + vec2( 0.966,  0.259) * r, 0.001, 0.999)).rgb * 0.094;
      acc += texture2D(tDiffuse, clamp(uv + vec2( 0.259,  0.966) * r, 0.001, 0.999)).rgb * 0.094;
      acc += texture2D(tDiffuse, clamp(uv + vec2(-0.707,  0.707) * r, 0.001, 0.999)).rgb * 0.094;
      acc += texture2D(tDiffuse, clamp(uv + vec2(-0.966, -0.259) * r, 0.001, 0.999)).rgb * 0.094;
      acc += texture2D(tDiffuse, clamp(uv + vec2( 0.259, -0.966) * r, 0.001, 0.999)).rgb * 0.094;
      return acc;
    }

    void main() {
      vec2 centered = vUv - 0.5;
      float dist2 = dot(centered, centered);
      float dist = sqrt(dist2);

      // 1. チルトシフト（タイトル＆リザルト時のみ。戦闘中は uTiltShift == 0 で完全スキップ）
      float tiltWeight = 0.0;
      if (uTiltShift > 0.001) {
        float yDist = abs(vUv.y - uTiltCenter);
        tiltWeight = smoothstep(uTiltBand, uTiltBand + uTiltFalloff, yDist) * uTiltShift;
      }

      vec3 col;
      if (tiltWeight > 0.002) {
        col = sampleTiltBlurred(vUv, uTiltBlurPx * tiltWeight);
        // 上下ボケの端にわずかな色収差を添えてマクロレンズ感を高める
        if (uChromatic > 0.00001) {
          vec2 caOff = centered * (uChromatic * (0.8 + dist * 1.4));
          col.r = mix(col.r, texture2D(tDiffuse, clamp(vUv + caOff, 0.001, 0.999)).r, 0.35);
          col.b = mix(col.b, texture2D(tDiffuse, clamp(vUv - caOff, 0.001, 0.999)).b, 0.35);
        }
      } else if (uChromatic > 0.00001) {
        // 2. ごく弱い光学色収差（中央は0、周辺ほどわずかに分離）
        vec2 caOff = centered * (uChromatic * dist2 * 3.4);
        float r = texture2D(tDiffuse, clamp(vUv + caOff, 0.001, 0.999)).r;
        float g = texture2D(tDiffuse, vUv).g;
        float b = texture2D(tDiffuse, clamp(vUv - caOff, 0.001, 0.999)).b;
        col = vec3(r, g, b);
      } else {
        col = texture2D(tDiffuse, vUv).rgb;
      }

      // タイトル＆リザルト時のみ、ミニチュア撮影写真風の軽微な彩度ブースト（白飛び防止）
      if (uTiltShift > 0.001 && uTiltSatBoost > 0.0001) {
        float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
        float satScale = 1.0 + uTiltSatBoost * uTiltShift;
        col = clamp(mix(vec3(luma), col, satScale), 0.0, 1.0);
      }

      // 3. 光学ビネット（パステルカラーを濁らせない滑らかな周辺減光）
      float vig = smoothstep(uVignetteInner, uVignetteOuter, dist * 1.4142);
      float vigAmt = clamp(vig * uVignette, 0.0, 0.65);
      col = mix(col, col * (0.48 + 0.52 * uVignetteColor) + uVignetteColor * 0.08, vigAmt);

      // 4. 微細フィルムグレイン（中間調中心に乗せてパステル階調を美しく保つ）
      if (uGrain > 0.0001) {
        float n = hash12(gl_FragCoord.xy + fract(uTime * 17.3) * 256.0) - 0.5;
        float lumaG = dot(col, vec3(0.299, 0.587, 0.114));
        float midMask = 1.0 - abs(lumaG * 2.0 - 1.0) * 0.45;
        col = clamp(col + n * uGrain * midMask, 0.0, 1.0);
      }

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export class PostProcessManager {
  constructor(renderer, scene, camera, { initialMode = 'auto', onQualityApplied = null } = {}) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.onQualityApplied = onQualityApplied;

    this._width = Math.max(1, window.innerWidth);
    this._height = Math.max(1, window.innerHeight);
    this._isWebGL2 = Boolean(renderer.capabilities?.isWebGL2);

    this.qualityMode = this._normalizeMode(initialMode);
    this.effectiveQuality = this.qualityMode === 'auto' ? 'high' : this.qualityMode;

    // 演出ステート（フレームレート非依存補間）
    this._tiltShiftAmount = 0;
    this._damagePulse = 0;
    this._lowHpAmount = 0;
    this._elapsed = 0;
    this._lastFps = 60;

    // 自動FPS監視用リングバッファ（毎フレーム new ゼロ）
    const maxRing = LOOK_CFG.AUTO_FPS.MAX_RING_SIZE;
    this._dtRing = new Float32Array(maxRing);
    this._ringHead = 0;
    this._ringCount = 0;
    this._ringTimeSum = 0;
    this._autoWarmup = LOOK_CFG.AUTO_FPS.WARMUP_SEC;
    this._autoCooldown = 0;

    this._composer = null;
    this._renderTarget = null;
    this._renderPass = null;
    this._bloomPass = null;
    this._outputPass = null;
    this._fxaaPass = null;
    this._lookPass = null;

    this._buildPipeline();
    this._applyEffectiveQuality(true);
  }

  _normalizeMode(mode) {
    if (mode === 'low' || mode === 'medium' || mode === 'high' || mode === 'auto') {
      return mode;
    }
    return 'auto';
  }

  _createRenderTarget(width, height, dpr, msaaSamples) {
    const rtW = Math.max(1, Math.floor(width * dpr));
    const rtH = Math.max(1, Math.floor(height * dpr));
    const options = {
      type: this._isWebGL2 ? THREE.HalfFloatType : THREE.UnsignedByteType,
      samples: this._isWebGL2 ? msaaSamples : 0,
    };
    const rt = new THREE.WebGLRenderTarget(rtW, rtH, options);
    rt.texture.name = 'ToyboxHDRRenderTarget';
    return rt;
  }

  _buildPipeline() {
    this._disposeComposer();

    const preset = LOOK_CFG.QUALITY_PRESETS[this.effectiveQuality] || LOOK_CFG.QUALITY_PRESETS.high;
    const dpr = Math.min(window.devicePixelRatio || 1, preset.maxDpr);

    // 1. HDR レンダーターゲット＋EffectComposer
    this._renderTarget = this._createRenderTarget(this._width, this._height, dpr, preset.msaaSamples);
    this._composer = new EffectComposer(this.renderer, this._renderTarget);
    this._composer.setPixelRatio(dpr);
    this._composer.setSize(this._width, this._height);

    // 2. RenderPass（シーン本描画・リニアHDR空間）
    this._renderPass = new RenderPass(this.scene, this.camera);
    this._composer.addPass(this._renderPass);

    // 3. UnrealBloomPass（高しきい値・弱強さ：ペンキのツヤ＆マズルフラッシュだけ光る）
    const bloomRes = new THREE.Vector2(this._width, this._height);
    const threshold = this._isWebGL2 ? LOOK_CFG.BLOOM.THRESHOLD_HDR : LOOK_CFG.BLOOM.THRESHOLD_LDR;
    const strength = this.effectiveQuality === 'medium'
      ? LOOK_CFG.BLOOM.STRENGTH_MEDIUM
      : LOOK_CFG.BLOOM.STRENGTH_HIGH;
    this._bloomPass = new UnrealBloomPass(bloomRes, strength, LOOK_CFG.BLOOM.RADIUS, threshold);
    this._composer.addPass(this._bloomPass);

    // 4. OutputPass（ACESFilmicToneMapping + Linear→sRGB を1回だけ正しく適用）
    this._outputPass = new OutputPass();
    this._composer.addPass(this._outputPass);

    // 5. FXAA（アンチエイリアス。グレインより手前に置いてジャギーだけ滑らかに除去）
    this._fxaaPass = new ShaderPass(FXAAShader);
    this._composer.addPass(this._fxaaPass);

    // 6. 統合カスタム ShaderPass（チルトシフト＋色収差＋ビネット＋フィルムグレイン）
    this._lookPass = new ShaderPass(ToyboxLookShader);
    this._composer.addPass(this._lookPass);

    this._syncPassResolutions(dpr);
  }

  _syncPassResolutions(dpr) {
    const rw = Math.max(1, Math.floor(this._width * dpr));
    const rh = Math.max(1, Math.floor(this._height * dpr));

    if (this._composer) {
      this._composer.setPixelRatio(dpr);
      this._composer.setSize(this._width, this._height);
    }

    if (this._bloomPass) {
      const scale = this.effectiveQuality === 'medium' ? LOOK_CFG.BLOOM.MEDIUM_RES_SCALE : 1.0;
      this._bloomPass.setSize(
        Math.max(1, Math.floor(rw * scale)),
        Math.max(1, Math.floor(rh * scale))
      );
      this._bloomPass.strength = this.effectiveQuality === 'medium'
        ? LOOK_CFG.BLOOM.STRENGTH_MEDIUM
        : LOOK_CFG.BLOOM.STRENGTH_HIGH;
    }

    if (this._fxaaPass && this._fxaaPass.uniforms?.resolution) {
      this._fxaaPass.uniforms.resolution.value.set(1 / rw, 1 / rh);
    }

    if (this._lookPass && this._lookPass.uniforms?.uResolution) {
      // チルトシフトのボケ幅がDPR差で見え方が変わらないよう、CSS解像度基準へ正規化
      this._lookPass.uniforms.uResolution.value.set(this._width, this._height);
    }
  }

  _applyEffectiveQuality(forceNotify = false) {
    const preset = LOOK_CFG.QUALITY_PRESETS[this.effectiveQuality] || LOOK_CFG.QUALITY_PRESETS.high;
    const dpr = Math.min(window.devicePixelRatio || 1, preset.maxDpr);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this._width, this._height);

    // MSAA サンプル数の変更時はレンダーターゲットを安全に再構築
    const desiredSamples = this._isWebGL2 ? preset.msaaSamples : 0;
    if (preset.useComposer) {
      if (!this._composer || (this._renderTarget && this._renderTarget.samples !== desiredSamples)) {
        this._buildPipeline();
      } else {
        this._syncPassResolutions(dpr);
      }
      if (this._bloomPass) this._bloomPass.enabled = preset.bloom;
      if (this._fxaaPass) this._fxaaPass.enabled = preset.fxaa;
    }

    if (forceNotify && typeof this.onQualityApplied === 'function') {
      this.onQualityApplied(this.effectiveQuality, preset, this.qualityMode);
    }
  }

  getPreset() {
    return LOOK_CFG.QUALITY_PRESETS[this.effectiveQuality] || LOOK_CFG.QUALITY_PRESETS.high;
  }

  getStatusSummary() {
    const effLabel = QUALITY_LABELS[this.effectiveQuality] || '高';
    if (this.qualityMode === 'auto') {
      return `自動（現在: ${effLabel} / ${Math.round(this._lastFps)}fps）`;
    }
    return QUALITY_LABELS[this.qualityMode] || effLabel;
  }

  setQualityMode(mode) {
    const nextMode = this._normalizeMode(mode);
    const prevMode = this.qualityMode;
    const prevEff = this.effectiveQuality;
    this.qualityMode = nextMode;

    if (nextMode === 'auto') {
      // 手動から「自動」へ戻した時は高設定から再計測
      if (prevMode !== 'auto') {
        this.effectiveQuality = 'high';
      }
      this._resetFpsWindow(LOOK_CFG.AUTO_FPS.WARMUP_SEC);
    } else {
      this.effectiveQuality = nextMode;
    }

    if (prevEff !== this.effectiveQuality || prevMode !== nextMode) {
      this._applyEffectiveQuality(true);
    }
  }

  _resetFpsWindow(warmupSec = LOOK_CFG.AUTO_FPS.WARMUP_SEC) {
    this._ringHead = 0;
    this._ringCount = 0;
    this._ringTimeSum = 0;
    this._autoWarmup = warmupSec;
  }

  /**
   * タブ非表示からの復帰時など、大きな dt スパイクでの誤降格を防ぐ
   */
  notifyVisibilityResume() {
    this._resetFpsWindow(1.5);
  }

  /**
   * ウィンドウリサイズ同期
   */
  setSize(width, height) {
    this._width = Math.max(1, width);
    this._height = Math.max(1, height);
    const preset = this.getPreset();
    const dpr = Math.min(window.devicePixelRatio || 1, preset.maxDpr);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this._width, this._height);
    if (preset.useComposer && this._composer) {
      this._syncPassResolutions(dpr);
    }
  }

  /**
   * 被弾時の色収差＋ビネット一瞬パルスをトリガー
   */
  triggerDamagePulse(strength = 1.0) {
    const clamped = Math.max(0.2, Math.min(1.5, strength));
    this._damagePulse = Math.min(1.35, Math.max(this._damagePulse, clamped));
  }

  /**
   * リスポーン・リマッチ・タイトル復帰時のエフェクトリセット
   */
  resetEffects() {
    this._damagePulse = 0;
    this._lowHpAmount = 0;
  }

  /**
   * 直近2秒の平均FPSを計測し、自動モード時に50fps未満なら1段階下げる
   */
  recordFrame(rawDt, isDocumentVisible = true) {
    if (!isDocumentVisible || rawDt <= 0) return;

    // 極端な一時停止スパイク（タブ切替・PointerLockダイアログ等）は除外
    if (rawDt > 0.25) {
      this._resetFpsWindow(1.2);
      return;
    }

    if (this._autoWarmup > 0) {
      this._autoWarmup = Math.max(0, this._autoWarmup - rawDt);
      return;
    }

    if (this._autoCooldown > 0) {
      this._autoCooldown = Math.max(0, this._autoCooldown - rawDt);
    }

    const maxRing = this._dtRing.length;
    if (this._ringCount < maxRing) {
      this._dtRing[this._ringHead] = rawDt;
      this._ringTimeSum += rawDt;
      this._ringHead = (this._ringHead + 1) % maxRing;
      this._ringCount += 1;
    } else {
      this._ringTimeSum -= this._dtRing[this._ringHead];
      this._dtRing[this._ringHead] = rawDt;
      this._ringTimeSum += rawDt;
      this._ringHead = (this._ringHead + 1) % maxRing;
    }

    // 古いサンプルを直近 WINDOW_SEC（2秒）以内に収める
    while (this._ringCount > 1 && this._ringTimeSum > LOOK_CFG.AUTO_FPS.WINDOW_SEC) {
      const tailIdx = (this._ringHead - this._ringCount + maxRing) % maxRing;
      const oldest = this._dtRing[tailIdx];
      if (this._ringTimeSum - oldest < LOOK_CFG.AUTO_FPS.WINDOW_SEC * 0.9) break;
      this._ringTimeSum -= oldest;
      this._ringCount -= 1;
    }

    if (this._ringTimeSum > 0.25 && this._ringCount >= 10) {
      this._lastFps = this._ringCount / this._ringTimeSum;
    }

    if (
      this.qualityMode === 'auto' &&
      this._autoCooldown <= 0 &&
      this._ringTimeSum >= LOOK_CFG.AUTO_FPS.WINDOW_SEC * 0.92 &&
      this._ringCount >= LOOK_CFG.AUTO_FPS.MIN_SAMPLES
    ) {
      const avgFps = this._ringCount / this._ringTimeSum;
      if (avgFps < LOOK_CFG.AUTO_FPS.DOWNGRADE_FPS) {
        if (this.effectiveQuality === 'high') {
          this.effectiveQuality = 'medium';
          this._autoCooldown = LOOK_CFG.AUTO_FPS.COOLDOWN_SEC;
          this._resetFpsWindow(1.0);
          this._applyEffectiveQuality(true);
        } else if (this.effectiveQuality === 'medium') {
          this.effectiveQuality = 'low';
          this._autoCooldown = LOOK_CFG.AUTO_FPS.COOLDOWN_SEC;
          this._resetFpsWindow(1.0);
          this._applyEffectiveQuality(true);
        }
      }
    }
  }

  /**
   * 毎フレームの uniform 更新（フレームレート非依存・new ゼロ）
   */
  update(dt, {
    tiltShiftActive = false,
    lowHpActive = false,
    lowHpIntensity = 0,
    lowHpCompHue = 0,
    reducedMotion = false,
  } = {}) {
    this._elapsed += dt;

    // チルトシフト（タイトル＆リザルトのみ滑らかにオン、戦闘中は完全オフ）
    const targetTilt = tiltShiftActive ? 1.0 : 0.0;
    const tiltAlpha = 1 - Math.exp(-LOOK_CFG.GRADE.TILT_SHIFT_LERP_K * dt);
    this._tiltShiftAmount += (targetTilt - this._tiltShiftAmount) * tiltAlpha;
    if (Math.abs(this._tiltShiftAmount - targetTilt) < 0.002) {
      this._tiltShiftAmount = targetTilt;
    }

    // 被弾パルス減衰
    if (this._damagePulse > 0.001) {
      this._damagePulse *= Math.exp(-LOOK_CFG.GRADE.DAMAGE_DECAY_K * dt);
      if (this._damagePulse < 0.002) this._damagePulse = 0;
    }

    // 低HP強度補間
    const targetLowHp = lowHpActive ? Math.max(0, Math.min(1, lowHpIntensity)) : 0;
    const lowAlpha = 1 - Math.exp(-LOOK_CFG.GRADE.LOW_HP_LERP_K * dt);
    this._lowHpAmount += (targetLowHp - this._lowHpAmount) * lowAlpha;
    if (Math.abs(this._lowHpAmount - targetLowHp) < 0.002) {
      this._lowHpAmount = targetLowHp;
    }

    if (!this._lookPass) return;
    const u = this._lookPass.uniforms;
    const motionMult = reducedMotion ? 0.35 : 1.0;

    u.uTime.value = this._elapsed;
    u.uTiltShift.value = this._tiltShiftAmount;

    // 低HP脈動（prefers-reduced-motion時は固定）
    const lowPulse = reducedMotion ? 0.65 : 0.62 + 0.38 * Math.sin(this._elapsed * 5.2);
    const lowFactor = this._lowHpAmount * lowPulse;

    // ビネット強度＆色（通常: 温かい深紺 → 低HP: 補色寄り → 被弾: ほのかな赤み）
    u.uVignette.value =
      LOOK_CFG.GRADE.VIGNETTE_BASE +
      this._damagePulse * LOOK_CFG.GRADE.VIGNETTE_DAMAGE * motionMult +
      lowFactor * LOOK_CFG.GRADE.VIGNETTE_LOW_HP;

    _tmpVigColor.copy(_baseVigColor);
    if (lowFactor > 0.01) {
      _lowHpVigColor.setHSL((lowHpCompHue % 360) / 360, 0.58, 0.24);
      _tmpVigColor.lerp(_lowHpVigColor, Math.min(0.75, lowFactor * 0.8));
    }
    if (this._damagePulse > 0.01) {
      _tmpVigColor.lerp(_damageVigColor, Math.min(0.85, this._damagePulse * 0.72));
    }
    u.uVignetteColor.value.copy(_tmpVigColor);

    // 色収差（通常はごく弱く、被弾・低HP時にわずかに強調）
    u.uChromatic.value =
      LOOK_CFG.GRADE.CA_BASE +
      this._damagePulse * LOOK_CFG.GRADE.CA_DAMAGE * motionMult +
      lowFactor * LOOK_CFG.GRADE.CA_LOW_HP * motionMult;

    // フィルムグレイン（高/中/reduced-motionで最適強度）
    u.uGrain.value = reducedMotion
      ? LOOK_CFG.GRADE.GRAIN_REDUCED
      : this.effectiveQuality === 'medium'
        ? LOOK_CFG.GRADE.GRAIN_MEDIUM
        : LOOK_CFG.GRADE.GRAIN_HIGH;
  }

  /**
   * 描画実行（低画質はポストプロセス完全バイパス）
   */
  render() {
    const preset = this.getPreset();
    if (!preset.useComposer || !this._composer) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this._composer.render();
  }

  _disposeComposer() {
    if (this._bloomPass) {
      this._bloomPass.dispose();
      this._bloomPass = null;
    }
    if (this._outputPass) {
      this._outputPass.dispose();
      this._outputPass = null;
    }
    if (this._fxaaPass) {
      this._fxaaPass.dispose?.();
      this._fxaaPass = null;
    }
    if (this._lookPass) {
      this._lookPass.dispose?.();
      this._lookPass = null;
    }
    if (this._renderPass) {
      this._renderPass.dispose?.();
      this._renderPass = null;
    }
    if (this._composer) {
      this._composer.dispose?.();
      this._composer = null;
    }
    if (this._renderTarget) {
      this._renderTarget.dispose();
      this._renderTarget = null;
    }
  }

  dispose() {
    this._disposeComposer();
  }
}
