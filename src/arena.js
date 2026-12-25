import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { STAGES, setActiveArenaBounds } from './constants.js';
import {
  createFloorTextures,
  createWallpaperTexture,
  createWoodBlockTexture,
  createRubiksFaceTexture,
  createBoardGameTexture,
  createBookCoverTexture,
  createBookPagesTexture,
  createPosterTexture,
  createRugTexture,
  createDreamFloorTextures,
  createDreamSkyWallTexture,
  createDreamCeilingTexture,
  createDiceFaceTexture,
  createStripedToyTexture,
} from './textures.js';

/**
 * P6: アリーナのライティング・ソフトシャドウ・ゴッドレイ・埃パーティクル調整定数
 */
export const ARENA_LOOK_CFG = {
  SHADOW: {
    DREAMLAND_BIAS: -0.00038,
    DREAMLAND_NORMAL_BIAS: 0.036,
    TOYBOX_BIAS: -0.00035,
    TOYBOX_NORMAL_BIAS: 0.028,
    DEFAULT_RADIUS: 3.2,
  },
  GODRAY: {
    COLOR_HEX: 0xffe6ad,
    DREAMLAND_OPACITY: 0.032,  // 天井視点や重複時でも白霞しない繊細な光筋
    TOYBOX_OPACITY: 0.048,     // 西壁の窓から差し込む上品な斜光
    PULSE_SPEED: 0.42,
    PULSE_AMP: 0.11,
  },
  DUST: {
    MAX_COUNT_DREAMLAND: 240,
    MAX_COUNT_TOYBOX: 165,
    COLOR_HEX: 0xfff4d4,
    BASE_OPACITY: 0.34,
    DRIFT_SPEED: 0.34,
    SIZE_MIN: 2.0,
    SIZE_MAX: 4.8,
  },
};

/**
 * P7: ステージの生命感・動く背景・被弾リアクション・環境小物 調整定数
 */
export const ARENA_LIFE_CFG = {
  // 動くおもちゃ機関車（true にすると当たり判定ありの移動障害物になる・デフォルトは見た目のみ）
  TRAIN_COLLIDE: false,
  TRAIN_SPEED: 7.4,             // 線路走行速度（u/s）
  TRAIN_PUFF_CYCLE: 1.85,       // 煙突の雲パフが昇る周期（秒）

  // 上下浮遊する雲の足場（衝突判定 Box3 も毎フレーム同期）
  CLOUD_BOB_AMP: 0.72,          // 上下振幅（u）
  CLOUD_BOB_SPEED: 0.74,        // 浮遊角速度（rad/s）

  // 積み木・本・小物の被弾リアクション（見た目のみ・衝突形状は不動）
  HIT_WOBBLE_DURATION: 0.30,    // 揺れ継続時間（秒）
  HIT_WOBBLE_POS_AMP: 0.13,     // 押され振幅（u）
  HIT_WOBBLE_ROT_AMP: 0.052,    // 傾き振幅（rad）
  HIT_WOBBLE_FREQ: 34.0,        // 振動周波数（rad/s）
  HIT_WOBBLE_DECAY: 7.8,        // 指数減衰係数

  // 鏡への着弾キラッと発光＆光学クロス閃光
  MIRROR_GLINT_DURATION: 0.36,  // 鏡のキラッと発光時間（秒）
  MIRROR_GLINT_EMISSIVE: 2.65,  // HDRブルームしきい値(2.25)を上品に超える閃光強度
  MIRROR_GLINT_SPRITE_POOL: 6,
  MIRROR_GLINT_SPRITE_SCALE: 2.6,
  MIRROR_GLINT_SPRITE_DUR: 0.28,

  // 環境小物のアニメーション速度・振幅
  CURTAIN_SWAY_SPEED: 0.92,
  CURTAIN_SWAY_AMP: 0.068,
  FLAG_WAVE_SPEED: 2.7,
  MOBILE_SPIN_SPEED: 0.32,
  WINDMILL_SPIN_SPEED: 1.55,
  BALLOON_BOB_AMP: 0.32,
  CHANDELIER_SPIN_SPEED: 0.22,
};

let _sharedEnvTex = null;
let _sharedMirrorGlintTex = null;

// 毎フレーム更新用スクラッチ（new ゼロ維持）
const _lifeV1 = new THREE.Vector3();
const _lifeV2 = new THREE.Vector3();
const _lifeV3 = new THREE.Vector3();
const _lifeQ1 = new THREE.Quaternion();
const _lifeAxisY = new THREE.Vector3(0, 1, 0);

/**
 * 鏡着弾時の上品な光学クロス閃光スプライトテクスチャ（共有・1回のみ生成）
 */
function getMirrorGlintTexture() {
  if (_sharedMirrorGlintTex) return _sharedMirrorGlintTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);

  const glow = ctx.createRadialGradient(64, 64, 2, 64, 64, 54);
  glow.addColorStop(0, 'rgba(255,255,255,1)');
  glow.addColorStop(0.22, 'rgba(220,248,255,0.85)');
  glow.addColorStop(0.55, 'rgba(170,235,255,0.22)');
  glow.addColorStop(1, 'rgba(170,235,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 128, 128);

  // 細長い4芒光学スパイク（鏡のキランッ反射）
  ctx.save();
  ctx.translate(64, 64);
  const drawSpike = (len, thick, rot) => {
    ctx.save();
    ctx.rotate(rot);
    const g = ctx.createLinearGradient(-len, 0, len, 0);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.5, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(-len, 0);
    ctx.lineTo(0, -thick);
    ctx.lineTo(len, 0);
    ctx.lineTo(0, thick);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };
  drawSpike(62, 5.5, 0);
  drawSpike(62, 5.5, Math.PI * 0.5);
  drawSpike(36, 3.0, Math.PI * 0.25);
  drawSpike(36, 3.0, -Math.PI * 0.25);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _sharedMirrorGlintTex = tex;
  return tex;
}

/**
 * 壁掛けおもちゃ時計の文字盤テクスチャ（ステージ固有・disposeArenaで解放）
 */
function createClockFaceTexture(accentHex = '#ff8fab', faceBg = '#fffdf6') {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');

  ctx.fillStyle = faceBg;
  ctx.beginPath();
  ctx.arc(128, 128, 124, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(128, 128, 114, 0, Math.PI * 2);
  ctx.stroke();

  // 目盛り＆パステル数字
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2 - Math.PI * 0.5;
    const isMajor = i % 3 === 0;
    const r0 = isMajor ? 92 : 98;
    const r1 = 107;
    ctx.strokeStyle = isMajor ? '#38445c' : '#94a3b8';
    ctx.lineWidth = isMajor ? 5 : 2.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(128 + Math.cos(ang) * r0, 128 + Math.sin(ang) * r0);
    ctx.lineTo(128 + Math.cos(ang) * r1, 128 + Math.sin(ang) * r1);
    ctx.stroke();

    const num = i === 0 ? 12 : i;
    ctx.fillStyle = isMajor ? '#24304a' : '#64748b';
    ctx.font = isMajor ? 'bold 24px sans-serif' : '600 17px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(num), 128 + Math.cos(ang) * 74, 128 + Math.sin(ang) * 74 + 1);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * 柔らかい布カーテンの縦ストライプテクスチャ
 */
function createCurtainTexture(baseHex = '#fff8ee', stripeHex = '#ffd4e0') {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = stripeHex;
  for (let x = 0; x < 256; x += 32) {
    ctx.fillRect(x, 0, 14, 256);
  }
  // 織り目の繊細な布感
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  for (let y = 0; y < 256; y += 4) {
    ctx.fillRect(0, y, 256, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.5, 2.5);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 端がわずかにめくれた壁ポスター（細分割曲面＋四隅マスキングテープ付き）
 */
function createCurledPoster(w, h, texture, curlCorner = 'br') {
  const group = new THREE.Group();
  const geo = new THREE.PlaneGeometry(w, h, 10, 14);
  const pos = geo.attributes.position;
  const signX = curlCorner.includes('l') ? -1 : 1;
  const signY = curlCorner.includes('t') ? 1 : -1;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    // めくれる角への正規化近接度 (0..1)
    const nx = (x / (w * 0.5)) * signX; // +1 が対象端
    const ny = (y / (h * 0.5)) * signY;
    const u = Math.max(0, (nx - 0.15) / 0.85);
    const v = Math.max(0, (ny - 0.25) / 0.75);
    const corner = u * v;
    const zLift = Math.pow(corner, 1.85) * 0.42;
    const pullIn = Math.pow(corner, 2.1) * 0.12;
    pos.setXYZ(i, x - signX * pullIn, y - signY * pullIn * 0.8, zLift);
  }
  geo.computeVertexNormals();

  const posterMat = new THREE.MeshStandardMaterial({
    map: texture,
    roughness: 0.44,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  const posterMesh = new THREE.Mesh(geo, posterMat);
  posterMesh.castShadow = true;
  posterMesh.receiveShadow = true;
  group.add(posterMesh);

  // マスキングテープ（めくれていない3隅に貼る＋めくれた角は剥がれかけ）
  const tapeMat = new THREE.MeshStandardMaterial({
    color: 0xfff3c4,
    roughness: 0.65,
    transparent: true,
    opacity: 0.88,
  });
  const tapeGeo = new THREE.BoxGeometry(0.95, 0.28, 0.03);
  const corners = [
    [-w * 0.44,  h * 0.45,  0.42, !(signX < 0 && signY > 0)],
    [ w * 0.44,  h * 0.45, -0.42, !(signX > 0 && signY > 0)],
    [-w * 0.44, -h * 0.45, -0.38, !(signX < 0 && signY < 0)],
    [ w * 0.44, -h * 0.45,  0.38, !(signX > 0 && signY < 0)],
  ];
  for (const [tx, ty, rot, keep] of corners) {
    if (!keep) continue;
    const tape = new THREE.Mesh(tapeGeo, tapeMat);
    tape.position.set(tx, ty, 0.035);
    tape.rotation.z = rot;
    group.add(tape);
  }

  return { group, mesh: posterMesh };
}

/**
 * 動く壁掛けおもちゃ時計（実際に動く時針・分針・秒針＋オプション振り子）
 */
function createWallClock({ radius = 2.0, frameColor = 0xff9eb5, accentHex = '#ff8fab', withPendulum = false }) {
  const group = new THREE.Group();
  const frameMat = makePlasticMat(frameColor, 0.22);
  const darkHandMat = makePlasticMat(0x222c42, 0.28);
  const secHandMat = makePlasticMat(0xff4d6d, 0.22);

  // 外枠リング＋裏蓋
  const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, radius * 0.12, 12, 32), frameMat);
  rim.castShadow = true;
  const back = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.98, radius * 0.98, 0.22, 28), frameMat);
  back.rotation.x = Math.PI * 0.5;
  back.position.z = -0.06;

  // 文字盤
  const faceMat = new THREE.MeshStandardMaterial({
    map: createClockFaceTexture(accentHex),
    roughness: 0.35,
  });
  const face = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.94, 28), faceMat);
  face.position.z = 0.065;

  // 時針・分針・秒針（それぞれピボット回転）
  const hourPivot = new THREE.Group();
  hourPivot.position.z = 0.11;
  const hourMesh = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.085, radius * 0.46, 0.04), darkHandMat);
  hourMesh.position.y = radius * 0.2;
  hourPivot.add(hourMesh);

  const minPivot = new THREE.Group();
  minPivot.position.z = 0.145;
  const minMesh = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.062, radius * 0.68, 0.035), darkHandMat);
  minMesh.position.y = radius * 0.3;
  minPivot.add(minMesh);

  const secPivot = new THREE.Group();
  secPivot.position.z = 0.18;
  const secMesh = new THREE.Mesh(new THREE.BoxGeometry(radius * 0.028, radius * 0.78, 0.025), secHandMat);
  secMesh.position.y = radius * 0.32;
  secPivot.add(secMesh);

  const centerCap = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.09, 12, 10), secHandMat);
  centerCap.position.z = 0.2;

  group.add(rim, back, face, hourPivot, minPivot, secPivot, centerCap);

  let pendulumPivot = null;
  if (withPendulum) {
    pendulumPivot = new THREE.Group();
    pendulumPivot.position.set(0, -radius * 0.85, -0.02);
    const rod = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.03, radius * 0.03, radius * 1.15, 8),
      makePlasticMat(0xffe066, 0.22)
    );
    rod.position.y = -radius * 0.56;
    const bob = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.24, radius * 0.24, 0.16, 18),
      makePlasticMat(0xffd43b, 0.2)
    );
    bob.rotation.x = Math.PI * 0.5;
    bob.position.y = -radius * 1.16;
    pendulumPivot.add(rod, bob);
    group.add(pendulumPivot);
  }

  return { group, hourPivot, minPivot, secPivot, pendulumPivot };
}

/**
 * 角丸長方形（オーバル）線路の弧長パラメータから位置＆接線方向をサンプル（new ゼロ）
 */
function sampleOvalTrack(sDist, track, posOut, dirOut) {
  const { cx, cz, halfStraight, radius, dirSign } = track;
  const straightLen = halfStraight * 2;
  const arcLen = Math.PI * radius;
  const totalLen = straightLen * 2 + arcLen * 2;

  let s = ((sDist % totalLen) + totalLen) % totalLen;
  if (dirSign < 0) s = (totalLen - s) % totalLen;

  let lx;
  let lz;
  let dx;
  let dz;
  if (s < straightLen) {
    // 北側直線（-halfStraight → +halfStraight, z = -radius）
    lx = -halfStraight + s;
    lz = -radius;
    dx = 1;
    dz = 0;
  } else if (s < straightLen + arcLen) {
    // 東側半円カーブ
    const a = -Math.PI * 0.5 + (s - straightLen) / radius;
    lx = halfStraight + Math.cos(a) * radius;
    lz = Math.sin(a) * radius;
    dx = -Math.sin(a);
    dz = Math.cos(a);
  } else if (s < straightLen * 2 + arcLen) {
    // 南側直線（+halfStraight → -halfStraight, z = +radius）
    const u = s - (straightLen + arcLen);
    lx = halfStraight - u;
    lz = radius;
    dx = -1;
    dz = 0;
  } else {
    // 西側半円カーブ
    const a = Math.PI * 0.5 + (s - (straightLen * 2 + arcLen)) / radius;
    lx = -halfStraight + Math.cos(a) * radius;
    lz = Math.sin(a) * radius;
    dx = -Math.sin(a);
    dz = Math.cos(a);
  }

  if (dirSign < 0) {
    dx = -dx;
    dz = -dz;
  }
  posOut.set(cx + lx, 0, cz + lz);
  dirOut.set(dx, 0, dz).normalize();
}

/**
 * 窓・天窓から差し込む柔らかなゴッドレイ（ボリューメトリック風・視線角度フェード付き）
 * 6方向重力でどの角度から見上げても板の断面が見えないカスタムシェーダー
 */
function createGodRayShaft({
  origin,
  target,
  widthTop = 4.0,
  widthBottom = 7.5,
  opacity = 0.15,
  colorHex = ARENA_LOOK_CFG.GODRAY.COLOR_HEX,
  phase = 0,
}) {
  const dir = new THREE.Vector3().subVectors(target, origin);
  const length = Math.max(1.0, dir.length());
  const dirNorm = dir.clone().normalize();
  const mid = new THREE.Vector3().addVectors(origin, target).multiplyScalar(0.5);

  // 台形クロス平面（2枚直交）でどの方向から見ても柔らかい光の柱に見える
  const makeTrapezoidPlane = (rotY) => {
    const hwT = widthTop * 0.5;
    const hwB = widthBottom * 0.5;
    const hl = length * 0.5;
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    const pts = [
      [-hwB, -hl, 0], [hwB, -hl, 0], [hwT, hl, 0],
      [-hwB, -hl, 0], [hwT, hl, 0], [-hwT, hl, 0],
    ];
    const pos = new Float32Array(pts.length * 3);
    const norm = new Float32Array(pts.length * 3);
    const nx = s;
    const nz = c;
    for (let i = 0; i < pts.length; i++) {
      const [px, py] = pts[i];
      pos[i * 3] = px * c;
      pos[i * 3 + 1] = py;
      pos[i * 3 + 2] = -px * s;
      norm[i * 3] = nx;
      norm[i * 3 + 1] = 0;
      norm[i * 3 + 2] = nz;
    }
    const uvs = new Float32Array([
      0, 0,  1, 0,  1, 1,
      0, 0,  1, 1,  0, 1,
    ]);
    return { pos, norm, uvs };
  };

  const p1 = makeTrapezoidPlane(0);
  const p2 = makeTrapezoidPlane(Math.PI * 0.5);
  const posAll = new Float32Array(p1.pos.length + p2.pos.length);
  posAll.set(p1.pos, 0);
  posAll.set(p2.pos, p1.pos.length);
  const normAll = new Float32Array(p1.norm.length + p2.norm.length);
  normAll.set(p1.norm, 0);
  normAll.set(p2.norm, p1.norm.length);
  const uvAll = new Float32Array(p1.uvs.length + p2.uvs.length);
  uvAll.set(p1.uvs, 0);
  uvAll.set(p2.uvs, p1.uvs.length);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(posAll, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normAll, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvAll, 2));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uQualityOpacity: { value: 1.0 },
      uTime: { value: 0 },
      uPhase: { value: phase },
      uPulseAmp: { value: ARENA_LOOK_CFG.GODRAY.PULSE_AMP },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      varying float vViewDist;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewNormal = normalize(normalMatrix * normal);
        vViewDir = normalize(-mvPos.xyz);
        vViewDist = length(mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uQualityOpacity;
      uniform float uTime;
      uniform float uPhase;
      uniform float uPulseAmp;

      varying vec2 vUv;
      varying vec3 vViewNormal;
      varying vec3 vViewDir;
      varying float vViewDist;

      void main() {
        // 横方向の柔らかいガウス減衰
        float xDist = abs(vUv.x * 2.0 - 1.0);
        float edgeX = pow(max(0.0001, 1.0 - xDist), 2.1);

        // 縦方向（上端=1.0が窓/光源側、下端=0.0が床側）のフェード
        float fadeTop = smoothstep(1.0, 0.86, vUv.y);
        float fadeBot = pow(max(0.0001, smoothstep(0.0, 0.88, vUv.y)), 1.55);

        // 細かな光の筋の揺らぎ
        float streak = 0.78 + 0.22 * sin(vUv.x * 18.0 + uPhase + uTime * 0.25);
        float pulse = 1.0 + sin(uTime * ${ARENA_LOOK_CFG.GODRAY.PULSE_SPEED.toFixed(2)} + uPhase) * uPulseAmp;

        // 視線が板に対して浅い角度になった時に自然消滅させ、断面感をなくす
        float grazing = pow(max(0.0001, abs(dot(normalize(vViewNormal), normalize(vViewDir)))), 0.75);

        // カメラが光筋の至近距離（天井張り付き時等）に入った時の白霞を防止
        float nearFade = smoothstep(4.5, 14.0, vViewDist);

        float alpha = edgeX * fadeTop * fadeBot * streak * pulse * grazing * nearFade * uOpacity * uQualityOpacity;
        if (alpha < 0.0015) discard;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(mid);
  // ジオメトリの -Y 軸（上端 +Y → 下端 -Y）を光線進行方向 dirNorm に一致させる
  const fromDown = new THREE.Vector3(0, -1, 0);
  mesh.quaternion.setFromUnitVectors(fromDown, dirNorm);
  mesh.renderOrder = 3;
  mesh.frustumCulled = false;
  return { mesh, mat };
}

/**
 * 空気中をふわりと舞う光の埃パーティクル（GPU頂点シェーダー完結・CPU負荷ゼロ）
 */
function createDustMotes({ width, height, depth, count, sunFocusCenter, sunFocusRadius }) {
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 4); // x: phase, y: size, z: sunGlow, w: speed
  const hw = width * 0.46;
  const hd = depth * 0.46;

  // 再現性のある軽量擬似乱数（ロードごとに綺麗に分布）
  let s = Math.floor(width * 131 + depth * 37) >>> 0;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  for (let i = 0; i < count; i++) {
    // 半分は太陽光の差し込むゾーン周辺に重点配置、残りは部屋全体へ
    let x;
    let y;
    let z;
    if (i < count * 0.55 && sunFocusCenter) {
      x = sunFocusCenter.x + (rand() * 2 - 1) * sunFocusRadius;
      y = 1.2 + rand() * (height - 3.0);
      z = sunFocusCenter.z + (rand() * 2 - 1) * sunFocusRadius;
      x = Math.max(-hw, Math.min(hw, x));
      z = Math.max(-hd, Math.min(hd, z));
    } else {
      x = (rand() * 2 - 1) * hw;
      y = 1.0 + rand() * (height - 2.4);
      z = (rand() * 2 - 1) * hd;
    }
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;

    let glow = 0.45;
    if (sunFocusCenter) {
      const dx = x - sunFocusCenter.x;
      const dz = z - sunFocusCenter.z;
      const d = Math.hypot(dx, dz) / Math.max(1, sunFocusRadius);
      glow = Math.max(0.35, 1.25 - d * 0.72);
    }

    seeds[i * 4] = rand() * Math.PI * 2;
    seeds[i * 4 + 1] = ARENA_LOOK_CFG.DUST.SIZE_MIN + rand() * (ARENA_LOOK_CFG.DUST.SIZE_MAX - ARENA_LOOK_CFG.DUST.SIZE_MIN);
    seeds[i * 4 + 2] = glow;
    seeds[i * 4 + 3] = 0.6 + rand() * 0.9;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 4));
  geo.setDrawRange(0, count);

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(ARENA_LOOK_CFG.DUST.COLOR_HEX) },
      uTime: { value: 0 },
      uOpacity: { value: ARENA_LOOK_CFG.DUST.BASE_OPACITY },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uMotionScale: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uMotionScale;

      varying float vAlpha;

      void main() {
        float phase = aSeed.x;
        float size = aSeed.y;
        float glow = aSeed.z;
        float spd = aSeed.w;

        float t = uTime * ${ARENA_LOOK_CFG.DUST.DRIFT_SPEED.toFixed(2)} * spd * uMotionScale;
        vec3 pos = position;
        pos.x += sin(t + phase) * 0.55;
        pos.y += cos(t * 0.72 + phase * 1.37) * 0.42;
        pos.z += sin(t * 0.85 + phase * 2.11) * 0.55;

        vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
        float dist = max(1.0, -mvPos.z);

        // 近距離での目障り防止＆遠距離フェード
        float nearFade = smoothstep(1.2, 4.2, dist);
        float farFade = smoothstep(58.0, 20.0, dist);
        float twinkle = 0.55 + 0.45 * sin(uTime * (1.2 + spd * 0.8) + phase * 3.1);

        vAlpha = nearFade * farFade * twinkle * glow;
        gl_PointSize = clamp((size * 24.0 * uPixelRatio) / dist, 1.5, 11.0);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      varying float vAlpha;

      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float r = length(c) * 2.0;
        if (r > 1.0) discard;
        // 柔らかい丸ボケ（マクロ写真のホコリ玉）
        float soft = pow(max(0.0001, 1.0 - r), 2.2);
        float a = soft * vAlpha * uOpacity;
        if (a < 0.004) discard;
        gl_FragColor = vec4(uColor, a);
      }
    `,
  });

  const points = new THREE.Points(geo, mat);
  points.name = 'ArenaDustMotes';
  points.frustumCulled = false;
  points.renderOrder = 2;
  return { points, mat, maxCount: count };
}

/**
 * 画質プリセットをアリーナ（太陽光シャドウ解像度/柔らかさ・埃・ゴッドレイ）へ反映
 */
export function applyArenaQuality(arena, preset) {
  if (!arena || !preset) return;
  if (arena.sunLight) {
    const sun = arena.sunLight;
    sun.shadow.radius = preset.shadowRadius ?? ARENA_LOOK_CFG.SHADOW.DEFAULT_RADIUS;
    const nextSize = preset.shadowSize || 2048;
    if (sun.shadow.mapSize.x !== nextSize || sun.shadow.mapSize.y !== nextSize) {
      sun.shadow.mapSize.set(nextSize, nextSize);
      if (sun.shadow.map) {
        sun.shadow.map.dispose();
        sun.shadow.map = null;
      }
      sun.shadow.needsUpdate = true;
    }
  }
  if (arena.dustPoints && arena.dustMaxCount) {
    const drawCount = Math.max(16, Math.round(arena.dustMaxCount * (preset.dustRatio ?? 1.0)));
    arena.dustPoints.geometry.setDrawRange(0, drawCount);
  }
  if (arena.dustMaterial?.uniforms?.uPixelRatio) {
    arena.dustMaterial.uniforms.uPixelRatio.value = Math.min(window.devicePixelRatio || 1, preset.maxDpr || 2.0);
  }
  if (Array.isArray(arena.godRayMaterials)) {
    const qOp = preset.godRayOpacity ?? 1.0;
    for (let i = 0; i < arena.godRayMaterials.length; i++) {
      arena.godRayMaterials[i].uniforms.uQualityOpacity.value = qOp;
    }
  }
}

/**
 * ステージ切替時の安全なGPUリソース解放（ジオメトリ・マテリアル・テクスチャ・シャドウマップ）
 */
export function disposeArena(arena) {
  if (!arena || !arena.arenaGroup) return;
  const geos = new Set();
  const mats = new Set();
  const texs = new Set();

  arena.arenaGroup.traverse((obj) => {
    if (obj.userData?.isPaintDecal) return;
    if (obj.geometry) geos.add(obj.geometry);
    if (obj.material) {
      if (Array.isArray(obj.material)) {
        for (const m of obj.material) if (m) mats.add(m);
      } else {
        mats.add(obj.material);
      }
    }
    if (obj.isLight && obj.shadow && obj.shadow.map) {
      obj.shadow.map.dispose();
      obj.shadow.map = null;
    }
  });

  for (const m of mats) {
    if (m.map && m.map !== _sharedEnvTex && m.map !== _sharedMirrorGlintTex) texs.add(m.map);
    if (m.roughnessMap && m.roughnessMap !== _sharedEnvTex) texs.add(m.roughnessMap);
    if (m.normalMap && m.normalMap !== _sharedEnvTex) texs.add(m.normalMap);
    m.dispose();
  }
  for (const t of texs) t.dispose();
  for (const g of geos) g.dispose();
}

function ensureEnvironment(scene, renderer, bgColorHex, intensity = 0.68) {
  if (!_sharedEnvTex) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    _sharedEnvTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
  }
  scene.environment = _sharedEnvTex;
  scene.environmentIntensity = intensity;
  scene.background = new THREE.Color(bgColorHex);
}

function makePlasticMat(colorHex, roughness = 0.22) {
  return new THREE.MeshPhysicalMaterial({
    color: colorHex,
    roughness,
    metalness: 0.02,
    clearcoat: 0.78,
    clearcoatRoughness: 0.15,
    reflectivity: 0.82,
  });
}

/**
 * ステージの生命感（動く機関車・浮遊雲足場・被弾0.3s揺れ・鏡キラッと・環境小物）を一元管理
 */
function createArenaLifeController(arenaGroup) {
  const movingPlatforms = []; // { group, mesh, collider, baseY, prevY, deltaY, phase, amp, speed, halfH }
  const trains = [];          // { track, dist, cars, wheels, puffs, speed, wheelRadius }
  const wobbleEntries = [];
  const activeWobbles = [];
  const mirrorEntries = [];
  const activeMirrors = [];
  const clocks = [];
  const curtains = [];
  const flags = [];
  const windmills = [];
  const mobiles = [];
  const balloons = [];
  const curledPosters = [];
  const chandeliers = [];

  // 鏡着弾時の光学クロス閃光スプライトプール（最大6個・毎フレーム new ゼロ）
  const glintTex = getMirrorGlintTexture();
  const glintPool = [];
  let glintCursor = 0;
  for (let i = 0; i < ARENA_LIFE_CFG.MIRROR_GLINT_SPRITE_POOL; i++) {
    const mat = new THREE.SpriteMaterial({
      map: glintTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.visible = false;
    sp.renderOrder = 6;
    arenaGroup.add(sp);
    glintPool.push({
      active: false,
      sprite: sp,
      mat,
      life: 0,
      maxLife: ARENA_LIFE_CFG.MIRROR_GLINT_SPRITE_DUR,
      spin: 0,
      baseScale: ARENA_LIFE_CFG.MIRROR_GLINT_SPRITE_SCALE,
    });
  }

  function registerWobble(primaryMesh, opts = {}) {
    if (!primaryMesh) return null;
    const targets = [primaryMesh, ...(opts.linkedObjs || [])];
    const basePositions = targets.map((o) => o.position.clone());
    const baseRotations = targets.map((o) => o.rotation.clone());
    const entry = {
      targets,
      basePositions,
      baseRotations,
      posScale: opts.posScale ?? 1.0,
      rotScale: opts.rotScale ?? 1.0,
      active: false,
      elapsed: 0,
      dirX: 0,
      dirY: 0,
      dirZ: 1,
    };
    primaryMesh.userData.wobbleEntry = entry;
    for (const lo of opts.linkedObjs || []) {
      lo.userData.wobbleEntry = entry;
    }
    wobbleEntries.push(entry);
    return entry;
  }

  function registerMirror(glassMesh, frameMesh, glassMat) {
    const entry = {
      mat: glassMat,
      active: false,
      timer: 0,
      duration: ARENA_LIFE_CFG.MIRROR_GLINT_DURATION,
    };
    glassMesh.userData.mirrorEntry = entry;
    if (frameMesh) frameMesh.userData.mirrorEntry = entry;
    mirrorEntries.push(entry);
    return entry;
  }

  function spawnMirrorGlintSprite(point, normal) {
    let slot = null;
    for (let i = 0; i < glintPool.length; i++) {
      const idx = (glintCursor + i) % glintPool.length;
      if (!glintPool[idx].active) {
        slot = glintPool[idx];
        glintCursor = (idx + 1) % glintPool.length;
        break;
      }
    }
    if (!slot) {
      slot = glintPool[glintCursor % glintPool.length];
      glintCursor = (glintCursor + 1) % glintPool.length;
    }
    slot.active = true;
    slot.maxLife = ARENA_LIFE_CFG.MIRROR_GLINT_SPRITE_DUR;
    slot.life = slot.maxLife;
    slot.spin = (Math.random() > 0.5 ? 1 : -1) * 3.8;
    slot.baseScale = ARENA_LIFE_CFG.MIRROR_GLINT_SPRITE_SCALE * (0.85 + Math.random() * 0.35);
    // HDRしきい値 2.25 を一瞬超えて上品にキランッと光る
    slot.mat.color.setHex(0xe8fbff).multiplyScalar(3.1);
    slot.mat.opacity = 1.0;
    slot.mat.rotation = Math.random() * Math.PI * 0.5;
    if (normal) {
      slot.sprite.position.copy(point).addScaledVector(normal, 0.14);
    } else {
      slot.sprite.position.copy(point);
    }
    slot.sprite.scale.set(slot.baseScale * 0.35, slot.baseScale * 0.35, 1);
    slot.sprite.visible = true;
  }

  /**
   * 弾着弾時のリアクション（積み木/本/小物の0.3秒揺れ・鏡のキラッと発光）
   */
  function onImpact(hitObject, hitPoint, hitNormal) {
    if (!hitObject || !hitObject.userData) return;

    // 1. 鏡のキラッと発光＋光学クロス閃光
    const mEntry = hitObject.userData.mirrorEntry;
    if (mEntry) {
      mEntry.mat.emissive.setHex(0xdff6ff);
      mEntry.mat.emissiveIntensity = ARENA_LIFE_CFG.MIRROR_GLINT_EMISSIVE;
      mEntry.timer = mEntry.duration;
      if (!mEntry.active) {
        mEntry.active = true;
        activeMirrors.push(mEntry);
      }
      if (hitPoint) {
        spawnMirrorGlintSprite(hitPoint, hitNormal);
      }
      return;
    }

    // 2. 積み木・本・小物の 0.3 秒見た目揺れ（衝突形状は一切動かさない）
    const wEntry = hitObject.userData.wobbleEntry;
    if (wEntry) {
      if (hitNormal) {
        wEntry.dirX = -hitNormal.x;
        wEntry.dirY = -hitNormal.y;
        wEntry.dirZ = -hitNormal.z;
      } else {
        wEntry.dirX = 0;
        wEntry.dirY = -0.5;
        wEntry.dirZ = 0.86;
      }
      wEntry.elapsed = 0;
      if (!wEntry.active) {
        wEntry.active = true;
        activeWobbles.push(wEntry);
      }
    }
  }

  function updateLife(dt, elapsedSec, reducedMotion = false) {
    const motionScale = reducedMotion ? 0.25 : 1.0;

    // 1. 動くおもちゃ機関車（一定速度走行・連結車両曲線追従・車輪回転・煙突雲パフ）
    for (let i = 0; i < trains.length; i++) {
      const tr = trains[i];
      const step = tr.speed * motionScale * dt;
      tr.dist += step;
      const wheelRot = tr.dist / Math.max(0.2, tr.wheelRadius);

      for (let c = 0; c < tr.cars.length; c++) {
        const car = tr.cars[c];
        sampleOvalTrack(tr.dist - car.trailOffset, tr.track, _lifeV1, _lifeV2);
        car.group.position.set(_lifeV1.x, car.baseY, _lifeV1.z);
        // 進行方向 (+X ローカル前方) を接線方向 (_lifeV2) へ回転
        car.group.rotation.y = Math.atan2(-_lifeV2.z, _lifeV2.x);

        // TRAIN_COLLIDE === true 時のみ動的コライダー Box3 を同期
        if (car.collider) {
          car.collider.box.setFromCenterAndSize(
            _lifeV3.set(_lifeV1.x, car.colCenterY, _lifeV1.z),
            car.colSize
          );
        }
      }

      // 車輪回転
      for (let w = 0; w < tr.wheels.length; w++) {
        tr.wheels[w].rotation.z = -wheelRot;
      }

      // 煙突からぽこぽこ昇る雲パフ（ループ）
      const cycle = ARENA_LIFE_CFG.TRAIN_PUFF_CYCLE;
      for (let p = 0; p < tr.puffs.length; p++) {
        const pf = tr.puffs[p];
        const phase = ((elapsedSec * motionScale) / cycle + pf.offset) % 1.0;
        pf.mesh.position.set(
          pf.baseX - phase * 2.8,
          pf.baseY + phase * 3.2,
          pf.baseZ + Math.sin(phase * Math.PI * 2 + p) * 0.24
        );
        const s = Math.sin(phase * Math.PI) * pf.maxScale;
        const clamped = Math.max(0.05, s);
        pf.mesh.scale.setScalar(clamped);
      }
    }

    // 2. 上下浮遊する雲の足場（衝突 Box3 同期＋前フレーム差分 deltaY 記録）
    for (let i = 0; i < movingPlatforms.length; i++) {
      const mp = movingPlatforms[i];
      mp.prevY = mp.group.position.y;
      const bob = Math.sin(elapsedSec * mp.speed * motionScale + mp.phase) * mp.amp * motionScale;
      const nextY = mp.baseY + bob;
      mp.group.position.y = nextY;
      mp.group.updateMatrixWorld(true);
      mp.deltaY = nextY - mp.prevY;
      if (mp.collider) {
        mp.collider.box.min.y = nextY - mp.halfH;
        mp.collider.box.max.y = nextY + mp.halfH;
      }
    }

    // 3. 積み木・本・小物の被弾 0.3 秒揺れ更新（揺れ中リストのみ O(少数)）
    const wobbleDur = ARENA_LIFE_CFG.HIT_WOBBLE_DURATION;
    for (let i = activeWobbles.length - 1; i >= 0; i--) {
      const w = activeWobbles[i];
      w.elapsed += dt;
      if (w.elapsed >= wobbleDur) {
        for (let k = 0; k < w.targets.length; k++) {
          w.targets[k].position.copy(w.basePositions[k]);
          w.targets[k].rotation.copy(w.baseRotations[k]);
        }
        w.active = false;
        activeWobbles.splice(i, 1);
      } else {
        const t = w.elapsed;
        const env = Math.sin(t * ARENA_LIFE_CFG.HIT_WOBBLE_FREQ) * Math.exp(-t * ARENA_LIFE_CFG.HIT_WOBBLE_DECAY);
        const pAmp = ARENA_LIFE_CFG.HIT_WOBBLE_POS_AMP * w.posScale * env * (reducedMotion ? 0.45 : 1.0);
        const rAmp = ARENA_LIFE_CFG.HIT_WOBBLE_ROT_AMP * w.rotScale * env * (reducedMotion ? 0.45 : 1.0);
        for (let k = 0; k < w.targets.length; k++) {
          const bp = w.basePositions[k];
          const br = w.baseRotations[k];
          w.targets[k].position.set(
            bp.x + w.dirX * pAmp,
            bp.y + w.dirY * pAmp * 0.65,
            bp.z + w.dirZ * pAmp
          );
          w.targets[k].rotation.set(
            br.x + w.dirZ * rAmp,
            br.y,
            br.z - w.dirX * rAmp
          );
        }
      }
    }

    // 4. 鏡のキラッと発光減衰
    for (let i = activeMirrors.length - 1; i >= 0; i--) {
      const m = activeMirrors[i];
      m.timer -= dt;
      if (m.timer <= 0) {
        m.mat.emissive.setHex(0x000000);
        m.mat.emissiveIntensity = 0;
        m.active = false;
        activeMirrors.splice(i, 1);
      } else {
        const ratio = m.timer / m.duration;
        m.mat.emissiveIntensity = ARENA_LIFE_CFG.MIRROR_GLINT_EMISSIVE * ratio * ratio;
      }
    }

    // 鏡の光学クロス閃光スプライト更新
    for (let i = 0; i < glintPool.length; i++) {
      const sp = glintPool[i];
      if (!sp.active) continue;
      sp.life -= dt;
      if (sp.life <= 0) {
        sp.active = false;
        sp.sprite.visible = false;
      } else {
        const prog = 1 - sp.life / sp.maxLife;
        const pop = prog < 0.25 ? (0.35 + (prog / 0.25) * 0.85) : (1.2 - ((prog - 0.25) / 0.75) * 0.72);
        const sc = sp.baseScale * Math.max(0.1, pop);
        sp.sprite.scale.set(sc, sc, 1);
        sp.mat.rotation += sp.spin * dt;
        sp.mat.opacity = Math.pow(1 - prog, 1.45);
      }
    }

    // 5. 動く時計の針（現在時刻ベース＋振り子）
    if (clocks.length > 0) {
      const now = new Date();
      const sec = now.getSeconds() + now.getMilliseconds() * 0.001;
      const min = now.getMinutes() + sec / 60;
      const hr = (now.getHours() % 12) + min / 60;
      // 秒針は少しおもちゃ時計っぽく滑らかに進む
      const secAngle = -(sec / 60) * Math.PI * 2;
      const minAngle = -(min / 60) * Math.PI * 2;
      const hrAngle = -(hr / 12) * Math.PI * 2;
      for (let i = 0; i < clocks.length; i++) {
        const ck = clocks[i];
        ck.hourPivot.rotation.z = hrAngle;
        ck.minPivot.rotation.z = minAngle;
        ck.secPivot.rotation.z = secAngle;
        if (ck.pendulumPivot) {
          ck.pendulumPivot.rotation.z = Math.sin(elapsedSec * 2.4 * motionScale) * 0.26 * motionScale;
        }
      }
    }

    // 6. カーテンのそよ風揺れ
    for (let i = 0; i < curtains.length; i++) {
      const cu = curtains[i];
      const sway = Math.sin(elapsedSec * ARENA_LIFE_CFG.CURTAIN_SWAY_SPEED * motionScale + cu.phase) *
        ARENA_LIFE_CFG.CURTAIN_SWAY_AMP * motionScale;
      cu.pivot.rotation.z = cu.baseRotZ + sway;
      cu.pivot.rotation.y = cu.baseRotY + sway * 0.45;
    }

    // 7. お城ペナント旗＆ガーランドのたなびき
    for (let i = 0; i < flags.length; i++) {
      const fl = flags[i];
      fl.mesh.rotation.y = fl.baseRotY + Math.sin(elapsedSec * ARENA_LIFE_CFG.FLAG_WAVE_SPEED * motionScale + fl.phase) * fl.amp * motionScale;
      fl.mesh.rotation.z = fl.baseRotZ + Math.cos(elapsedSec * ARENA_LIFE_CFG.FLAG_WAVE_SPEED * 0.8 * motionScale + fl.phase) * fl.amp * 0.35 * motionScale;
    }

    // 8. 風車（ピンホイール）のくるくる回転
    for (let i = 0; i < windmills.length; i++) {
      const wm = windmills[i];
      wm.rotor.rotation.z -= ARENA_LIFE_CFG.WINDMILL_SPIN_SPEED * wm.speedMult * motionScale * dt;
    }

    // 9. 天井モビールのゆったり自転＆傾き
    for (let i = 0; i < mobiles.length; i++) {
      const mb = mobiles[i];
      mb.root.rotation.y += ARENA_LIFE_CFG.MOBILE_SPIN_SPEED * motionScale * dt;
      mb.root.rotation.z = Math.sin(elapsedSec * 0.65 * motionScale) * 0.045 * motionScale;
    }

    // 10. 紐付き風船のぷかぷか浮遊
    for (let i = 0; i < balloons.length; i++) {
      const bl = balloons[i];
      const t = elapsedSec * 1.15 * motionScale + bl.phase;
      bl.group.position.y = bl.baseY + Math.sin(t) * ARENA_LIFE_CFG.BALLOON_BOB_AMP * motionScale;
      bl.group.rotation.z = Math.sin(t * 0.78) * 0.075 * motionScale;
      bl.group.rotation.x = Math.cos(t * 0.64) * 0.055 * motionScale;
    }

    // 11. めくれたポスターのかすかな微風揺れ
    for (let i = 0; i < curledPosters.length; i++) {
      const cp = curledPosters[i];
      cp.mesh.rotation.y = Math.sin(elapsedSec * 1.1 * motionScale + cp.phase) * 0.012 * motionScale;
    }

    // 12. 天井お星さまシャンデリアのゆっくり回転
    for (let i = 0; i < chandeliers.length; i++) {
      chandeliers[i].rotation.y += ARENA_LIFE_CFG.CHANDELIER_SPIN_SPEED * motionScale * dt;
    }
  }

  /**
   * リマッチ・タイトル復帰時に一時的な揺れや鏡フラッシュを完全リセット
   */
  function resetLife() {
    for (let i = 0; i < activeWobbles.length; i++) {
      const w = activeWobbles[i];
      for (let k = 0; k < w.targets.length; k++) {
        w.targets[k].position.copy(w.basePositions[k]);
        w.targets[k].rotation.copy(w.baseRotations[k]);
      }
      w.active = false;
      w.elapsed = 0;
    }
    activeWobbles.length = 0;

    for (let i = 0; i < activeMirrors.length; i++) {
      const m = activeMirrors[i];
      m.mat.emissive.setHex(0x000000);
      m.mat.emissiveIntensity = 0;
      m.active = false;
      m.timer = 0;
    }
    activeMirrors.length = 0;

    for (let i = 0; i < glintPool.length; i++) {
      glintPool[i].active = false;
      glintPool[i].sprite.visible = false;
    }
  }

  return {
    movingPlatforms,
    trains,
    clocks,
    curtains,
    flags,
    windmills,
    mobiles,
    balloons,
    curledPosters,
    chandeliers,
    registerWobble,
    registerMirror,
    onImpact,
    updateLife,
    resetLife,
  };
}

function isWobbleEligibleName(name) {
  const s = String(name || '').toUpperCase();
  if (!s) return false;
  if (
    s === 'FLOOR' ||
    s === 'CEILING' ||
    s.endsWith('WALL') ||
    s.includes('SHELF') ||
    s.includes('TERRACE') ||
    s.includes('TOWER') ||
    s.includes('BRIDGE') ||
    s.includes('GATE') ||
    s.includes('PILLAR') ||
    s.includes('HIGH BEAM') ||
    s.includes('CLOUD') ||
    s.includes('MIRROR')
  ) {
    return false;
  }
  return true;
}

function createArenaBuilderHelpers(arenaGroup, colliders, raycastMeshes, bounceSurfaces, life) {
  function addBoxObstacle(w, h, d, x, y, z, material, opts = {}) {
    const geo = new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = opts.castShadow ?? true;
    mesh.receiveShadow = opts.receiveShadow ?? true;
    const surfName = opts.surfaceName || 'TOY BLOCK';
    mesh.userData = {
      isArena: true,
      gravityAllowed: opts.gravityAllowed ?? true,
      surfaceName: surfName,
      isMirror: false,
    };
    const parentTarget = opts.parent || arenaGroup;
    parentTarget.add(mesh);

    let colliderObj = null;
    if (opts.collide !== false) {
      const box = new THREE.Box3().setFromCenterAndSize(
        new THREE.Vector3(x, y, z),
        new THREE.Vector3(w, h, d)
      );
      colliderObj = { box, label: surfName };
      colliders.push(colliderObj);
    }
    if (opts.raycast !== false) {
      raycastMeshes.push(mesh);
    }
    if (opts.registerBounce !== false && Math.max(w, h, d) >= 3.2) {
      const faces = [
        [new THREE.Vector3(x + w / 2, y, z), new THREE.Vector3(1, 0, 0)],
        [new THREE.Vector3(x - w / 2, y, z), new THREE.Vector3(-1, 0, 0)],
        [new THREE.Vector3(x, y + h / 2, z), new THREE.Vector3(0, 1, 0)],
        [new THREE.Vector3(x, y - h / 2, z), new THREE.Vector3(0, -1, 0)],
        [new THREE.Vector3(x, y, z + d / 2), new THREE.Vector3(0, 0, 1)],
        [new THREE.Vector3(x, y, z - d / 2), new THREE.Vector3(0, 0, -1)],
      ];
      for (const [pt, n] of faces) {
        bounceSurfaces.push({ point: pt, normal: n, name: surfName || 'BLOCK' });
      }
    }

    const wantsWobble = opts.wobble ?? (opts.collide !== false && isWobbleEligibleName(surfName));
    if (wantsWobble && life && !opts.deferWobble) {
      const maxDim = Math.max(w, h, d);
      const sizeFactor = THREE.MathUtils.clamp(6.0 / Math.max(2.2, maxDim), 0.55, 1.35);
      life.registerWobble(mesh, {
        posScale: opts.wobblePosScale ?? sizeFactor,
        rotScale: opts.wobbleRotScale ?? sizeFactor,
        linkedObjs: opts.linkedObjs || [],
      });
    }

    mesh.userData._collider = colliderObj;
    return mesh;
  }

  function addPlasticBrick(w, h, d, x, y, z, colorHex, name = 'PLASTIC BLOCK') {
    const mat = makePlasticMat(colorHex, 0.22);
    const wantsWobble = isWobbleEligibleName(name);
    const bodyMesh = addBoxObstacle(w, h, d, x, y, z, mat, {
      surfaceName: name,
      wobble: wantsWobble,
      deferWobble: wantsWobble,
    });

    const studR = 0.44;
    const studH = 0.3;
    const cols = Math.max(1, Math.min(6, Math.floor(w / 1.65)));
    const rows = Math.max(1, Math.min(6, Math.floor(d / 1.65)));
    const studGeo = new THREE.CylinderGeometry(studR, studR, studH, 14);
    const stepX = Math.min(1.6, w / Math.max(1, cols));
    const stepZ = Math.min(1.6, d / Math.max(1, rows));

    const studs = [];
    for (let cx = 0; cx < cols; cx++) {
      for (let cz = 0; cz < rows; cz++) {
        const sx = x - ((cols - 1) * stepX) / 2 + cx * stepX;
        const sz = z - ((rows - 1) * stepZ) / 2 + cz * stepZ;
        const stud = new THREE.Mesh(studGeo, mat);
        stud.position.set(sx, y + h / 2 + studH / 2, sz);
        stud.castShadow = true;
        stud.receiveShadow = true;
        arenaGroup.add(stud);
        studs.push(stud);
      }
    }

    if (wantsWobble && life) {
      const maxDim = Math.max(w, h, d);
      const sizeFactor = THREE.MathUtils.clamp(6.0 / Math.max(2.2, maxDim), 0.55, 1.25);
      life.registerWobble(bodyMesh, {
        posScale: sizeFactor,
        rotScale: sizeFactor * 0.85,
        linkedObjs: studs,
      });
    }
    return bodyMesh;
  }

  function addRubiksCube(size, x, y, z) {
    const faceColors = ['#ff8fa3', '#ffb978', '#fffaf0', '#ffe66d', '#7ae5a8', '#80ccff'];
    const mats = faceColors.map((col) => new THREE.MeshPhysicalMaterial({
      map: createRubiksFaceTexture(col),
      roughness: 0.2,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
    }));
    addBoxObstacle(size, size, size, x, y, z, mats, { surfaceName: 'PUZZLE CUBE' });
  }

  function addMirror(m, mirrorFrameMat, mirrorMat) {
    const group = new THREE.Group();
    group.position.set(m.x, m.y, m.z);
    group.rotation.order = 'YXZ';
    group.rotation.y = m.rotY || 0;
    group.rotation.x = m.rotX || 0;

    // 鏡ごとに独立マテリアルを持たせ、当たった鏡だけがキラッと光るようにする
    const ownGlassMat = mirrorMat.clone();

    const frame = new THREE.Mesh(new THREE.BoxGeometry(m.w + 0.55, m.h + 0.55, 0.45), mirrorFrameMat);
    frame.castShadow = true;
    frame.receiveShadow = true;
    frame.userData = {
      isArena: true,
      gravityAllowed: false,
      surfaceName: '45° MIRROR',
      isMirror: true,
    };

    const glass = new THREE.Mesh(new THREE.BoxGeometry(m.w, m.h, 0.52), ownGlassMat);
    glass.castShadow = true;
    glass.receiveShadow = true;
    glass.userData = {
      isArena: true,
      gravityAllowed: false,
      surfaceName: '45° MIRROR',
      isMirror: true,
    };

    if (life) {
      life.registerMirror(glass, frame, ownGlassMat);
    }

    group.add(frame, glass);
    arenaGroup.add(group);
    group.updateMatrixWorld(true);
    raycastMeshes.push(glass, frame);

    const box = new THREE.Box3().setFromObject(frame);
    box.expandByScalar(-0.25);
    colliders.push({ box, label: '45° MIRROR' });

    const nFront = new THREE.Vector3(0, 0, 1).applyEuler(group.rotation).normalize();
    bounceSurfaces.push({
      point: new THREE.Vector3(m.x, m.y, m.z),
      normal: nFront,
      name: '45° MIRROR',
    });
  }

  return { addBoxObstacle, addPlasticBrick, addRubiksCube, addMirror };
}

/**
 * =========================================================================
 * 新ステージ：DREAM TOYLAND（夢のおもちゃ王国・84 x 34 x 84 超広大フィールド）
 * ナワバリバトルに最適な約3.6倍の面積＋おもちゃのお城・7色レインボーブリッジ・
 * ブロック機関車・巨大サイコロ・絵本タワー・空中雲プラットフォーム・45度ドリームミラー
 * =========================================================================
 */
export function buildDreamToylandArena(scene, renderer) {
  const st = setActiveArenaBounds('dreamland');
  const W = st.width;   // 84
  const H = st.height;  // 34
  const D = st.depth;   // 84
  const hw = W / 2;     // 42
  const hd = D / 2;     // 42

  const arenaGroup = new THREE.Group();
  arenaGroup.name = 'DreamToylandArena';
  scene.add(arenaGroup);

  ensureEnvironment(scene, renderer, 0xd8f0ff, 0.72);

  const colliders = [];
  const raycastMeshes = [];
  const bounceSurfaces = [];
  const life = createArenaLifeController(arenaGroup);
  const { addBoxObstacle, addPlasticBrick, addRubiksCube, addMirror } =
    createArenaBuilderHelpers(arenaGroup, colliders, raycastMeshes, bounceSurfaces, life);

  // ===== 夢の柔らかな太陽光＆ドリーミーライティング =====
  const hemi = new THREE.HemisphereLight(0xfff8f0, 0xd8c3b0, 0.95);
  hemi.position.set(0, H, 0);
  arenaGroup.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff2d6, 2.05);
  sun.position.set(-40, 36, -28);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 6;
  sun.shadow.camera.far = 140;
  sun.shadow.camera.left = -52;
  sun.shadow.camera.right = 52;
  sun.shadow.camera.top = 52;
  sun.shadow.camera.bottom = -52;
  sun.shadow.bias = ARENA_LOOK_CFG.SHADOW.DREAMLAND_BIAS;
  sun.shadow.normalBias = ARENA_LOOK_CFG.SHADOW.DREAMLAND_NORMAL_BIAS;
  sun.shadow.radius = ARENA_LOOK_CFG.SHADOW.DEFAULT_RADIUS;
  arenaGroup.add(sun);
  arenaGroup.add(sun.target);

  const pastelBounce = new THREE.DirectionalLight(0xffe1f0, 0.55);
  pastelBounce.position.set(38, 16, 32);
  arenaGroup.add(pastelBounce);

  const skyGlow = new THREE.PointLight(0xfff7dc, 85, 95, 1.2);
  skyGlow.position.set(0, H - 3.0, 0);
  arenaGroup.add(skyGlow);

  // ===== マテリアル =====
  const floorTex = createDreamFloorTextures();
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex.map,
    roughnessMap: floorTex.roughnessMap,
    roughness: 0.38,
    metalness: 0.02,
  });

  const skyWallMat = new THREE.MeshStandardMaterial({
    map: createDreamSkyWallTexture(),
    roughness: 0.84,
  });

  const ceilingMat = new THREE.MeshStandardMaterial({
    map: createDreamCeilingTexture(),
    roughness: 0.86,
  });

  const woodMapleMat = new THREE.MeshStandardMaterial({
    map: createWoodBlockTexture('#eed5aa'),
    roughness: 0.48,
    metalness: 0.02,
  });

  const woodWarmMat = new THREE.MeshStandardMaterial({
    map: createWoodBlockTexture('#e3bd8a'),
    roughness: 0.5,
    metalness: 0.02,
  });

  const cloudMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.42,
    clearcoat: 0.25,
    sheen: 0.4,
    sheenColor: new THREE.Color(0xfff4f8),
  });

  const goldMat = new THREE.MeshPhysicalMaterial({
    color: 0xffe066,
    roughness: 0.2,
    metalness: 0.35,
    clearcoat: 0.9,
  });

  const mirrorMat = new THREE.MeshPhysicalMaterial({
    color: 0xf0f9ff,
    roughness: 0.04,
    metalness: 0.92,
    clearcoat: 1.0,
    reflectivity: 1.0,
  });

  const pagesMat = new THREE.MeshStandardMaterial({
    map: createBookPagesTexture(),
    roughness: 0.78,
  });

  // ===== 1. 広大フィールド外殻（床・空の壁・雲の天井） =====
  const wallT = 1.2;
  addBoxObstacle(W + 2, wallT, D + 2, 0, -wallT / 2, 0, floorMat, { castShadow: false, surfaceName: 'FLOOR', registerBounce: false });
  addBoxObstacle(W + 2, wallT, D + 2, 0, H + wallT / 2, 0, ceilingMat, { castShadow: false, surfaceName: 'CEILING', registerBounce: false });
  addBoxObstacle(W + 2, H + 2, wallT, 0, H / 2, -hd - wallT / 2, skyWallMat, { castShadow: false, surfaceName: 'NORTH WALL', registerBounce: false });
  addBoxObstacle(W + 2, H + 2, wallT, 0, H / 2, hd + wallT / 2, skyWallMat, { castShadow: false, surfaceName: 'SOUTH WALL', registerBounce: false });
  addBoxObstacle(wallT, H + 2, D + 2, -hw - wallT / 2, H / 2, 0, skyWallMat, { castShadow: false, surfaceName: 'WEST WALL', registerBounce: false });
  addBoxObstacle(wallT, H + 2, D + 2, hw + wallT / 2, H / 2, 0, skyWallMat, { castShadow: false, surfaceName: 'EAST WALL', registerBounce: false });

  bounceSurfaces.push(
    { point: new THREE.Vector3(0, 0, 0), normal: new THREE.Vector3(0, 1, 0), name: 'FLOOR' },
    { point: new THREE.Vector3(0, H, 0), normal: new THREE.Vector3(0, -1, 0), name: 'CEILING' },
    { point: new THREE.Vector3(0, H / 2, -hd), normal: new THREE.Vector3(0, 0, 1), name: 'NORTH WALL' },
    { point: new THREE.Vector3(0, H / 2, hd), normal: new THREE.Vector3(0, 0, -1), name: 'SOUTH WALL' },
    { point: new THREE.Vector3(-hw, H / 2, 0), normal: new THREE.Vector3(1, 0, 0), name: 'WEST WALL' },
    { point: new THREE.Vector3(hw, H / 2, 0), normal: new THREE.Vector3(-1, 0, 0), name: 'EAST WALL' }
  );

  // 天井中央：輝くおもちゃの三日月＆お星さまシャンデリア（装飾）
  const chandelier = new THREE.Group();
  chandelier.position.set(0, H - 2.6, 0);
  const starCore = new THREE.Mesh(
    new THREE.OctahedronGeometry(2.8, 0),
    new THREE.MeshStandardMaterial({
      color: 0xfff3a1,
      emissive: 0xffe066,
      emissiveIntensity: 2.5,
      roughness: 0.2,
    })
  );
  const starRing = new THREE.Mesh(
    new THREE.TorusGeometry(4.8, 0.32, 12, 36),
    makePlasticMat(0xffb5d0, 0.2)
  );
  starRing.rotation.x = Math.PI / 2;
  chandelier.add(starCore, starRing);
  arenaGroup.add(chandelier);
  life.chandeliers.push(chandelier);

  // 周囲の白い木製トイフェンス風巾木（装飾）
  const trimMat = makePlasticMat(0xfff9ef, 0.35);
  addBoxObstacle(W, 1.2, 0.3, 0, 0.6, -hd + 0.15, trimMat, { collide: false, raycast: false, registerBounce: false });
  addBoxObstacle(W, 1.2, 0.3, 0, 0.6, hd - 0.15, trimMat, { collide: false, raycast: false, registerBounce: false });
  addBoxObstacle(0.3, 1.2, D, -hw + 0.15, 0.6, 0, trimMat, { collide: false, raycast: false, registerBounce: false });
  addBoxObstacle(0.3, 1.2, D, hw - 0.15, 0.6, 0, trimMat, { collide: false, raycast: false, registerBounce: false });

  // ===== 2. 中央ランドマーク：ドリーム・トイキャッスル＆7色レインボーアーチ =====
  // 中央テラス台座（4方向から登れる階段付き）
  addPlasticBrick(13.0, 2.2, 13.0, 0, 1.1, 0, 0xfff3c4, 'CASTLE TERRACE');
  addBoxObstacle(5.2, 1.1, 2.4, 0, 0.55, -7.7, makePlasticMat(0xffc2d4), { surfaceName: 'CASTLE STEP' });
  addBoxObstacle(5.2, 1.1, 2.4, 0, 0.55, 7.7, makePlasticMat(0xa8e6cf), { surfaceName: 'CASTLE STEP' });
  addBoxObstacle(2.4, 1.1, 5.2, -7.7, 0.55, 0, makePlasticMat(0xa8d8ff), { surfaceName: 'CASTLE STEP' });
  addBoxObstacle(2.4, 1.1, 5.2, 7.7, 0.55, 0, makePlasticMat(0xd7c0ff), { surfaceName: 'CASTLE STEP' });

  // お城の4隅のパステル角塔（本体は全面塗装＆重力登り可能＋上部に可愛いとんがり円錐屋根）
  const towerSpecs = [
    { x: -8.8, z: -8.8, stripe: '#ffc4d6', roof: 0xff8fab },
    { x: 8.8,  z: -8.8, stripe: '#b8e8fc', roof: 0x6cc4ff },
    { x: -8.8, z: 8.8,  stripe: '#b8f2d4', roof: 0x5cd69a },
    { x: 8.8,  z: 8.8,  stripe: '#dcc6ff', roof: 0xb185ff },
  ];
  for (const t of towerSpecs) {
    const towerMat = new THREE.MeshPhysicalMaterial({
      map: createStripedToyTexture(t.stripe, '#fffaf2'),
      roughness: 0.28,
      clearcoat: 0.65,
    });
    addBoxObstacle(3.8, 11.4, 3.8, t.x, 5.7, t.z, towerMat, { surfaceName: 'CASTLE TOWER' });
    // とんがり屋根＋頂上の丸玉（装飾）
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(2.9, 4.4, 20),
      makePlasticMat(t.roof, 0.22)
    );
    cone.position.set(t.x, 13.6, t.z);
    cone.castShadow = true;
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 12), goldMat);
    finial.position.set(t.x, 16.0, t.z);
    arenaGroup.add(cone, finial);

    // 小物①：お城の尖塔でたなびくパステル三角ペナント旗
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2.3, 8), goldMat);
    pole.position.set(t.x, 17.2, t.z);
    arenaGroup.add(pole);

    const flagGeo = new THREE.BufferGeometry();
    flagGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([
      0, 0.45, 0,   2.1, 0.0, 0,   0, -0.45, 0,
    ]), 3));
    flagGeo.computeVertexNormals();
    const flagMat = new THREE.MeshStandardMaterial({
      color: t.roof,
      roughness: 0.48,
      side: THREE.DoubleSide,
    });
    const flagMesh = new THREE.Mesh(flagGeo, flagMat);
    flagMesh.position.set(t.x, 17.85, t.z);
    const baseFlagY = Math.atan2(t.z, t.x) + 0.4;
    flagMesh.rotation.y = baseFlagY;
    arenaGroup.add(flagMesh);
    life.flags.push({
      mesh: flagMesh,
      baseRotY: baseFlagY,
      baseRotZ: 0,
      phase: t.x * 0.25 + t.z * 0.17,
      amp: 0.24,
    });
  }

  // お城の4辺を繋ぐ空中キャッスル回廊（y = 8.4）
  addBoxObstacle(13.8, 1.4, 2.8, 0, 8.4, -8.8, woodMapleMat, { surfaceName: 'CASTLE BRIDGE' });
  addBoxObstacle(13.8, 1.4, 2.8, 0, 8.4, 8.8, woodMapleMat, { surfaceName: 'CASTLE BRIDGE' });
  addBoxObstacle(2.8, 1.4, 13.8, -8.8, 8.4, 0, woodMapleMat, { surfaceName: 'CASTLE BRIDGE' });
  addBoxObstacle(2.8, 1.4, 13.8, 8.8, 8.4, 0, woodMapleMat, { surfaceName: 'CASTLE BRIDGE' });

  // 大空を跨ぐ「7色パステル・レインボーアーチ橋」（X = -24 .. +24、アーチ状）
  const rainbowCols = [0xff9eb5, 0xffbe88, 0xffe878, 0x8be8bc, 0x8ad8ff, 0xb8b5ff, 0xf7a8e8];
  const archXs = [-21, -14, -7, 0, 7, 14, 21];
  const archYs = [11.2, 14.0, 16.0, 17.0, 16.0, 14.0, 11.2];
  for (let i = 0; i < 7; i++) {
    addPlasticBrick(6.8, 1.5, 4.2, archXs[i], archYs[i], 0, rainbowCols[i], 'RAINBOW BRIDGE');
  }

  // ===== 3. 北西 ＆ 南東：木製線路の上を走るおもちゃのドリームトレイン ＆ 巨大サイコロ =====
  const railWoodMat = new THREE.MeshStandardMaterial({
    map: createWoodBlockTexture('#d8b07b'),
    roughness: 0.56,
  });
  const railSteelMat = makePlasticMat(0xeef4ff, 0.24);
  const wheelMatShared = makePlasticMat(0xff7a90, 0.25);
  const wheelHubMatShared = makePlasticMat(0xffe066, 0.22);

  function addRunningToyTrain(cx, cz, dirSign, initialDist = 0) {
    // 既存オブジェクトや練習スポーンと完全に干渉しない安全なオーバル線路
    const track = { cx, cz, halfStraight: 6.2, radius: 3.4, dirSign };
    const straightLen = track.halfStraight * 2;
    const totalLen = straightLen * 2 + Math.PI * track.radius * 2;

    // 木製枕木＆2本レールをオーバルに沿って敷設（見た目のみ・薄型で歩行を一切阻害しない）
    const tieGeo = new THREE.BoxGeometry(0.42, 0.08, 2.95);
    const railSegGeo = new THREE.BoxGeometry(0.95, 0.11, 0.18);
    const tieCount = Math.floor(totalLen / 1.15);
    const tmpP = new THREE.Vector3();
    const tmpD = new THREE.Vector3();
    for (let i = 0; i < tieCount; i++) {
      const s = (i / tieCount) * totalLen;
      sampleOvalTrack(s, track, tmpP, tmpD);
      const yaw = Math.atan2(-tmpD.z, tmpD.x);
      const tie = new THREE.Mesh(tieGeo, railWoodMat);
      tie.position.set(tmpP.x, 0.04, tmpP.z);
      tie.rotation.y = yaw;
      tie.receiveShadow = true;
      arenaGroup.add(tie);

      const nx = -tmpD.z;
      const nz = tmpD.x;
      for (const offset of [-0.95, 0.95]) {
        const rail = new THREE.Mesh(railSegGeo, railSteelMat);
        rail.position.set(tmpP.x + nx * offset, 0.11, tmpP.z + nz * offset);
        rail.rotation.y = yaw;
        rail.receiveShadow = true;
        arenaGroup.add(rail);
      }
    }

    const wheels = [];
    const wheelRadius = 0.62;
    const wheelGeo = new THREE.CylinderGeometry(wheelRadius, wheelRadius, 0.34, 16);
    wheelGeo.rotateX(Math.PI * 0.5);
    const hubGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.38, 12);
    hubGeo.rotateX(Math.PI * 0.5);

    const addCarWheels = (carGroup, xs) => {
      for (const wx of xs) {
        for (const side of [-1.22, 1.22]) {
          const whPivot = new THREE.Group();
          whPivot.position.set(wx, wheelRadius + 0.12, side);
          const wh = new THREE.Mesh(wheelGeo, wheelMatShared);
          wh.castShadow = true;
          const hub = new THREE.Mesh(hubGeo, wheelHubMatShared);
          whPivot.add(wh, hub);
          carGroup.add(whPivot);
          wheels.push(whPivot);
        }
      }
    };

    const makeCarCollider = (w, h, d, cy) => {
      if (!ARENA_LIFE_CFG.TRAIN_COLLIDE) return null;
      const col = {
        box: new THREE.Box3(),
        label: 'TOY TRAIN',
      };
      colliders.push(col);
      return { collider: col, colSize: new THREE.Vector3(Math.max(w, d), h, Math.max(w, d)), colCenterY: cy };
    };

    // 1両目：機関車ボイラー＋煙突＋もくもく雲パフ
    const locoGroup = new THREE.Group();
    const locoBody = new THREE.Mesh(new THREE.BoxGeometry(3.8, 1.9, 2.2), makePlasticMat(0x7fd4ff, 0.22));
    locoBody.position.set(0, 1.65, 0);
    locoBody.castShadow = true;
    locoBody.receiveShadow = true;
    const locoNose = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.95, 2.2, 16), makePlasticMat(0x5bc0ff, 0.22));
    locoNose.rotation.z = Math.PI * 0.5;
    locoNose.position.set(0.95, 1.85, 0);
    locoNose.castShadow = true;
    const headLight = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.36, 0.2, 14),
      new THREE.MeshStandardMaterial({ color: 0xfff7c2, emissive: 0xffe066, emissiveIntensity: 1.6, roughness: 0.2 })
    );
    headLight.rotation.z = Math.PI * 0.5;
    headLight.position.set(2.08, 1.95, 0);
    const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.34, 1.35, 14), makePlasticMat(0xffba82, 0.22));
    chimney.position.set(1.15, 3.25, 0);
    chimney.castShadow = true;
    locoGroup.add(locoBody, locoNose, headLight, chimney);
    addCarWheels(locoGroup, [-1.1, 1.1]);

    const puffs = [];
    for (let p = 0; p < 3; p++) {
      const puffMesh = new THREE.Mesh(new THREE.SphereGeometry(0.68, 12, 10), cloudMat);
      puffMesh.position.set(1.15, 4.15, 0);
      locoGroup.add(puffMesh);
      puffs.push({ mesh: puffMesh, baseX: 1.15, baseY: 4.15, baseZ: 0, offset: p / 3, maxScale: 0.85 + p * 0.22 });
    }
    arenaGroup.add(locoGroup);

    // 2両目：ピンク運転室キャブ
    const cabGroup = new THREE.Group();
    const cabBody = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.8, 2.3), makePlasticMat(0xff9eb5, 0.22));
    cabBody.position.set(0, 2.1, 0);
    cabBody.castShadow = true;
    cabBody.receiveShadow = true;
    const cabRoof = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.35, 2.55), makePlasticMat(0xffe873, 0.22));
    cabRoof.position.set(0, 3.65, 0);
    cabRoof.castShadow = true;
    cabGroup.add(cabBody, cabRoof);
    addCarWheels(cabGroup, [-0.75, 0.75]);
    arenaGroup.add(cabGroup);

    // 3両目：レモン客車＋カラフル積み木荷物
    const carGroup = new THREE.Group();
    const carBody = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.65, 2.15), makePlasticMat(0xffe873, 0.22));
    carBody.position.set(0, 1.52, 0);
    carBody.castShadow = true;
    carBody.receiveShadow = true;
    const cargo1 = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.0, 1.1), makePlasticMat(0x8be8bc, 0.22));
    cargo1.position.set(-0.65, 2.8, 0);
    cargo1.castShadow = true;
    const cargo2 = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.25, 0.95), makePlasticMat(0xc7a6ff, 0.22));
    cargo2.position.set(0.65, 2.92, 0);
    cargo2.castShadow = true;
    carGroup.add(carBody, cargo1, cargo2);
    addCarWheels(carGroup, [-1.0, 1.0]);
    arenaGroup.add(carGroup);

    const col1 = makeCarCollider(3.8, 3.0, 2.2, 1.6);
    const col2 = makeCarCollider(2.6, 3.4, 2.3, 1.8);
    const col3 = makeCarCollider(3.4, 2.4, 2.15, 1.4);

    const cars = [
      { group: locoGroup, baseY: 0, trailOffset: 0, ...(col1 || {}) },
      { group: cabGroup,  baseY: 0, trailOffset: 3.7, ...(col2 || {}) },
      { group: carGroup,  baseY: 0, trailOffset: 7.2, ...(col3 || {}) },
    ];

    const trainRec = {
      track,
      dist: initialDist,
      speed: ARENA_LIFE_CFG.TRAIN_SPEED,
      wheelRadius,
      cars,
      wheels,
      puffs,
    };
    life.trains.push(trainRec);
  }

  addRunningToyTrain(-25.5, -21.5, 1, 4.0);
  addRunningToyTrain(25.5, 21.5, -1, 12.0);

  // 巨大おもちゃサイコロ（1〜6面ドット付き）
  function addToyDice(size, x, y, z, dotColor) {
    const mats = [1, 6, 2, 5, 3, 4].map((n) => new THREE.MeshPhysicalMaterial({
      map: createDiceFaceTexture(n, dotColor),
      roughness: 0.22,
      clearcoat: 0.75,
    }));
    addBoxObstacle(size, size, size, x, y, z, mats, { surfaceName: 'GIANT DICE' });
  }

  addToyDice(5.4, -14, 2.7, -31, '#ff7a90');
  addToyDice(3.2, -14, 7.0, -31, '#6cc4ff');
  addToyDice(5.4, 14, 2.7, 31, '#5cd69a');
  addToyDice(3.2, 14, 7.0, 31, '#b185ff');

  // ===== 4. 北東 ＆ 南西：パステルレゴ要塞＆巨大絵本タワー＆ルービックキューブ =====
  // パステルレゴ要塞（階段＆遮蔽＆高台）
  addPlasticBrick(9.0, 3.4, 4.4, 23, 1.7, -21, 0x8be8bc, 'MINT FORT');
  addPlasticBrick(4.4, 5.2, 9.0, 28, 2.6, -15, 0xc7a6ff, 'LAVENDER FORT');
  addPlasticBrick(6.0, 2.4, 4.4, 16, 1.2, -16, 0xffe878, 'LEMON STEP');

  addPlasticBrick(9.0, 3.4, 4.4, -23, 1.7, 21, 0xff9eb5, 'PEACH FORT');
  addPlasticBrick(4.4, 5.2, 9.0, -28, 2.6, 15, 0x8ad8ff, 'SKY FORT');
  addPlasticBrick(6.0, 2.4, 4.4, -16, 1.2, 16, 0xffbe88, 'APRICOT STEP');

  // 夢の絵本タワー（3段階段）
  function addDreamBook(w, h, d, x, y, z, coverHex, stripeHex, label) {
    const coverMat = new THREE.MeshStandardMaterial({
      map: createBookCoverTexture(coverHex, stripeHex, label),
      roughness: 0.58,
    });
    addBoxObstacle(w, h, d, x, y, z, [pagesMat, coverMat, coverMat, coverMat, pagesMat, pagesMat], {
      surfaceName: 'STORY BOOK',
    });
  }

  addDreamBook(8.6, 1.8, 6.4, -33, 0.9, -31, '#5c7cfa', '#ffe066', 'DREAM LAND');
  addDreamBook(7.2, 1.7, 5.4, -33.5, 2.65, -31.5, '#f06595', '#fff3bf', 'STAR CASTLE');
  addDreamBook(5.8, 1.6, 4.4, -34, 4.3, -32, '#20c997', '#ffd43b', 'CLOUD GARDEN');

  addDreamBook(8.6, 1.8, 6.4, 33, 0.9, 31, '#845ef7', '#ffe066', 'TOY KINGDOM');
  addDreamBook(7.2, 1.7, 5.4, 33.5, 2.65, 31.5, '#ff922b', '#fff3bf', 'RAINBOW SKY');
  addDreamBook(5.8, 1.6, 4.4, 34, 4.3, 32, '#339af0', '#ffd43b', 'MAGIC BOX');

  // 巨大ルービックキューブ＆ボードゲーム箱
  addRubiksCube(5.0, -15, 2.5, 31);
  addRubiksCube(5.0, 15, 2.5, -31);

  function addBoardGame(w, h, d, x, y, z, title, c1, c2, acc) {
    const topMat = new THREE.MeshStandardMaterial({
      map: createBoardGameTexture(title, c1, c2, acc),
      roughness: 0.34,
    });
    const sideMat = new THREE.MeshStandardMaterial({ color: c2, roughness: 0.4 });
    addBoxObstacle(w, h, d, x, y, z, [sideMat, sideMat, topMat, sideMat, sideMat, sideMat], {
      surfaceName: 'GAME STAGE',
    });
  }
  addBoardGame(7.6, 2.6, 6.2, -31, 1.3, 0, 'DREAM QUEST', '#ff758f', '#c9184a', '#ffe66d');
  addBoardGame(7.6, 2.6, 6.2, 31, 1.3, 0, 'STAR PARADE', '#4895ef', '#3f37c9', '#72efdd');

  // ===== 5. 中盤のナチュラルウッド積み木＆低カバー（跳弾・遮蔽・塗りポイント） =====
  addBoxObstacle(5.4, 1.8, 1.8, -14, 0.9, -4, woodMapleMat, { surfaceName: 'WOOD BLOCK' });
  addBoxObstacle(5.4, 1.8, 1.8, 14, 0.9, 4, woodMapleMat, { surfaceName: 'WOOD BLOCK' });
  addBoxObstacle(1.8, 1.8, 5.4, 4, 0.9, -15, woodWarmMat, { surfaceName: 'WOOD BLOCK' });
  addBoxObstacle(1.8, 1.8, 5.4, -4, 0.9, 15, woodWarmMat, { surfaceName: 'WOOD BLOCK' });

  // 積み木アーチ門（南北の広い通路）
  for (const zSign of [-1, 1]) {
    const z = zSign * 24;
    addBoxObstacle(2.6, 9.6, 2.6, -5.5, 4.8, z, woodMapleMat, { surfaceName: 'WOOD PILLAR' });
    addBoxObstacle(2.6, 9.6, 2.6, 5.5, 4.8, z, woodMapleMat, { surfaceName: 'WOOD PILLAR' });
    addBoxObstacle(14.5, 2.0, 3.0, 0, 10.6, z, woodWarmMat, { surfaceName: 'WOOD GATE' });
  }

  // ===== 6. 空中に浮かぶ「ふわふわ雲のおもちゃ足場」（上下浮遊＋衝突同期）＆ 4方壁の巨大シェルフ =====
  function addCloudPlatform(w, d, x, y, z, phase = 0) {
    const cloudGroup = new THREE.Group();
    cloudGroup.position.set(x, y, z);
    arenaGroup.add(cloudGroup);

    // AI の静的鏡像法からは除外（registerBounce: false）しつつ、衝突＆跳弾レイキャスト＆重力着地＆ペイント追従は完全対応
    const bodyMesh = addBoxObstacle(w, 1.6, d, 0, 0, 0, cloudMat, {
      surfaceName: 'CLOUD ISLAND',
      parent: cloudGroup,
      collide: false,
      registerBounce: false,
      wobble: false,
    });
    bodyMesh.userData.isDynamicPlatform = true;
    bodyMesh.userData.dynamicParent = cloudGroup;

    const colBox = new THREE.Box3().setFromCenterAndSize(
      new THREE.Vector3(x, y, z),
      new THREE.Vector3(w, 1.6, d)
    );
    const colliderObj = { box: colBox, label: 'CLOUD ISLAND', isDynamic: true };
    colliders.push(colliderObj);

    // 縁にふわふわの雲ボール装飾（親グループにぶら下げて一緒に上下浮遊）
    const puffGeo = new THREE.SphereGeometry(1.5, 14, 12);
    const offsets = [
      [-w * 0.45, -0.2, -d * 0.35],
      [w * 0.45, -0.2, -d * 0.35],
      [-w * 0.45, -0.2, d * 0.35],
      [w * 0.45, -0.2, d * 0.35],
      [0, -0.45, 0],
    ];
    for (const [ox, oy, oz] of offsets) {
      const p = new THREE.Mesh(puffGeo, cloudMat);
      p.position.set(ox, oy, oz);
      p.scale.set(1.25, 0.85, 1.25);
      cloudGroup.add(p);
    }

    life.movingPlatforms.push({
      group: cloudGroup,
      mesh: bodyMesh,
      collider: colliderObj,
      baseY: y,
      prevY: y,
      deltaY: 0,
      phase,
      amp: ARENA_LIFE_CFG.CLOUD_BOB_AMP,
      speed: ARENA_LIFE_CFG.CLOUD_BOB_SPEED,
      halfH: 0.8,
    });
  }

  addCloudPlatform(9.5, 6.5, -24, 15.5, -10, 0.0);
  addCloudPlatform(9.5, 6.5, 24, 15.5, 10, 1.55);
  addCloudPlatform(9.5, 6.5, 22, 16.5, -14, 3.1);
  addCloudPlatform(9.5, 6.5, -22, 16.5, 14, 4.65);
  addCloudPlatform(10.0, 10.0, 0, 22.5, 0, 2.2);

  // 4方壁の高所おもちゃシェルフ（壁走り＆重力移動ルート）
  addBoxObstacle(24, 1.2, 4.8, 0, 15.5, -hd + 2.4, makePlasticMat(0xfff4d6), { surfaceName: 'NORTH SHELF' });
  addBoxObstacle(24, 1.2, 4.8, 0, 15.5, hd - 2.4, makePlasticMat(0xfff4d6), { surfaceName: 'SOUTH SHELF' });
  addBoxObstacle(4.8, 1.2, 24, -hw + 2.4, 15.5, 0, makePlasticMat(0xe8f6ff), { surfaceName: 'WEST SHELF' });
  addBoxObstacle(4.8, 1.2, 24, hw - 2.4, 15.5, 0, makePlasticMat(0xe8f6ff), { surfaceName: 'EAST SHELF' });

  // ===== 7. パステル枠の45度ドリームミラー（8基） =====
  const mirrorFramePink = makePlasticMat(0xff9eb5, 0.24);
  const mirrorFrameMint = makePlasticMat(0x7ae5a8, 0.24);
  const dreamMirrors = [
    { x: -37.2, y: 4.5, z: -37.2, rotY: Math.PI / 4, w: 6.8, h: 7.6, frame: mirrorFramePink },
    { x: 37.2,  y: 4.5, z: 37.2,  rotY: -3 * Math.PI / 4, w: 6.8, h: 7.6, frame: mirrorFramePink },
    { x: 37.2,  y: 4.5, z: -37.2, rotY: -Math.PI / 4, w: 6.8, h: 7.6, frame: mirrorFrameMint },
    { x: -37.2, y: 4.5, z: 37.2,  rotY: 3 * Math.PI / 4, w: 6.8, h: 7.6, frame: mirrorFrameMint },
    // 上空バンクミラー（虹のアーチ横）
    { x: -24, y: 21.5, z: 0, rotY: Math.PI / 2, rotX: Math.PI / 4, w: 7.5, h: 5.2, frame: mirrorFramePink },
    { x: 24,  y: 21.5, z: 0, rotY: -Math.PI / 2, rotX: Math.PI / 4, w: 7.5, h: 5.2, frame: mirrorFrameMint },
  ];
  for (const m of dreamMirrors) {
    addMirror(m, m.frame, mirrorMat);
  }
  mirrorMat.dispose();

  // ===== 7.5. DREAM TOYLAND の「生きている部屋」環境小物（小物②〜⑥） =====
  // 小物②：北壁の動くパステル壁掛け時計（時針・分針・秒針＋左右に揺れる振り子）
  const dreamClock = createWallClock({ radius: 3.1, frameColor: 0xffb3c8, accentHex: '#ff8fab', withPendulum: true });
  dreamClock.group.position.set(0, 23.8, -hd + 0.25);
  arenaGroup.add(dreamClock.group);
  life.clocks.push(dreamClock);

  // 小物③：虹の橋のたもとでくるくる回るパステルおもちゃ風車（ピンホイール）×2基
  const pinwheelColors = [0xff8fab, 0xffe066, 0x72e8b7, 0x7fd4ff];
  for (const [wx, wz, rotY, spd] of [[-24.2, -2.6, 0.35, 1.0], [24.2, 2.6, Math.PI + 0.35, 1.18]]) {
    const wmGroup = new THREE.Group();
    wmGroup.position.set(wx, 12.1, wz);
    wmGroup.rotation.y = rotY;
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 4.4, 10), woodMapleMat);
    stick.position.y = 2.0;
    const rotor = new THREE.Group();
    rotor.position.set(0, 4.2, 0.24);
    for (let b = 0; b < 4; b++) {
      const blade = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 2.0, 0.08),
        makePlasticMat(pinwheelColors[b], 0.24)
      );
      const ang = (b * Math.PI) / 2;
      blade.position.set(Math.cos(ang) * 0.95, Math.sin(ang) * 0.95, 0);
      blade.rotation.z = ang + 0.28;
      blade.castShadow = true;
      rotor.add(blade);
    }
    const centerPin = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), goldMat);
    centerPin.position.z = 0.08;
    rotor.add(centerPin);
    wmGroup.add(stick, rotor);
    arenaGroup.add(wmGroup);
    life.windmills.push({ rotor, speedMult: spd });
  }

  // 小物④：東西壁の「端がわずかにめくれた夢ポスター」×2枚（マスキングテープ付き＋微風揺れ）
  const dPoster1 = createCurledPoster(7.8, 10.2, createPosterTexture('space'), 'br');
  dPoster1.group.position.set(-hw + 0.14, 23.6, -16);
  dPoster1.group.rotation.y = Math.PI * 0.5;
  arenaGroup.add(dPoster1.group);
  life.curledPosters.push({ mesh: dPoster1.mesh, phase: 0.4 });

  const dPoster2 = createCurledPoster(7.8, 10.2, createPosterTexture('mech'), 'bl');
  dPoster2.group.position.set(hw - 0.14, 23.6, 16);
  dPoster2.group.rotation.y = -Math.PI * 0.5;
  arenaGroup.add(dPoster2.group);
  life.curledPosters.push({ mesh: dPoster2.mesh, phase: 2.1 });

  // 小物⑤：南北の積み木アーチ門の下で揺れるカラフル三角ガーランド（フラッグバナー）
  const garlandCols = [0xff9eb5, 0xffe878, 0x8be8bc, 0x8ad8ff, 0xc7a6ff];
  const triGeo = new THREE.ConeGeometry(0.55, 1.05, 3);
  triGeo.rotateX(Math.PI);
  for (const zSign of [-1, 1]) {
    const gz = zSign * 24;
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 10.2, 8), trimMat);
    cord.rotation.z = Math.PI * 0.5;
    cord.position.set(0, 9.5, gz);
    arenaGroup.add(cord);
    for (let k = 0; k < 7; k++) {
      const gx = -4.2 + k * 1.4;
      const sag = Math.sin((k / 6) * Math.PI) * 0.55;
      const pennant = new THREE.Mesh(triGeo, makePlasticMat(garlandCols[k % garlandCols.length], 0.35));
      pennant.position.set(gx, 9.05 - sag, gz);
      pennant.scale.set(1.0, 1.0, 0.18);
      arenaGroup.add(pennant);
      life.flags.push({
        mesh: pennant,
        baseRotY: 0,
        baseRotZ: 0,
        phase: k * 0.65 + (zSign > 0 ? 1.4 : 0),
        amp: 0.16,
      });
    }
  }

  // 小物⑥：4方壁シェルフの端に結ばれたぷかぷかカラフル風船（紐付き）×4組
  const balloonSpecs = [
    { x: -10.4, y: 16.2, z: -hd + 2.4, col: 0xff8fab, phase: 0.2 },
    { x:  10.4, y: 16.2, z:  hd - 2.4, col: 0x7fd4ff, phase: 1.7 },
    { x: -hw + 2.4, y: 16.2, z:  10.4, col: 0xffe066, phase: 3.1 },
    { x:  hw - 2.4, y: 16.2, z: -10.4, col: 0x72e8b7, phase: 4.5 },
  ];
  const balloonStringMat = new THREE.MeshStandardMaterial({ color: 0xf4eee6, roughness: 0.7 });
  for (const bs of balloonSpecs) {
    const bGroup = new THREE.Group();
    bGroup.position.set(bs.x, bs.y, bs.z);
    const string = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 3.1, 6), balloonStringMat);
    string.position.y = 1.55;
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.95, 16, 14), makePlasticMat(bs.col, 0.14));
    bulb.scale.set(0.92, 1.15, 0.92);
    bulb.position.y = 3.95;
    bulb.castShadow = true;
    const knot = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.24, 8), makePlasticMat(bs.col, 0.22));
    knot.position.y = 2.95;
    bGroup.add(string, bulb, knot);
    arenaGroup.add(bGroup);
    life.balloons.push({ group: bGroup, baseY: bs.y, phase: bs.phase });
  }

  // ===== 8. 天窓ゴッドレイ＆空気中に舞う光の埃パーティクル =====
  const godRayMaterials = [];
  const dreamRaySpecs = [
    { origin: new THREE.Vector3(-34, H - 0.8, -24), target: new THREE.Vector3(-12, 0.5, -10), wt: 3.8, wb: 7.4, op: ARENA_LOOK_CFG.GODRAY.DREAMLAND_OPACITY, phase: 0.0 },
    { origin: new THREE.Vector3(-22, H - 0.8, -14), target: new THREE.Vector3(2, 0.5, 4),     wt: 4.0, wb: 7.8, op: ARENA_LOOK_CFG.GODRAY.DREAMLAND_OPACITY * 1.05, phase: 1.9 },
    { origin: new THREE.Vector3(-28, H - 0.8, 4),   target: new THREE.Vector3(-6, 0.5, 20),   wt: 3.6, wb: 7.0, op: ARENA_LOOK_CFG.GODRAY.DREAMLAND_OPACITY * 0.92, phase: 3.7 },
  ];
  for (const rs of dreamRaySpecs) {
    const shaft = createGodRayShaft({
      origin: rs.origin,
      target: rs.target,
      widthTop: rs.wt,
      widthBottom: rs.wb,
      opacity: rs.op,
      phase: rs.phase,
    });
    arenaGroup.add(shaft.mesh);
    godRayMaterials.push(shaft.mat);
  }

  const dust = createDustMotes({
    width: W,
    height: H,
    depth: D,
    count: ARENA_LOOK_CFG.DUST.MAX_COUNT_DREAMLAND,
    sunFocusCenter: new THREE.Vector3(-6, H * 0.45, -4),
    sunFocusRadius: 24,
  });
  arenaGroup.add(dust.points);

  const updateAtmosphere = (elapsedSec, reducedMotion = false) => {
    const motionScale = reducedMotion ? 0.2 : 1.0;
    const t = elapsedSec * motionScale;
    for (let i = 0; i < godRayMaterials.length; i++) {
      godRayMaterials[i].uniforms.uTime.value = t;
    }
    dust.mat.uniforms.uTime.value = elapsedSec;
    dust.mat.uniforms.uMotionScale.value = motionScale;
  };

  // 初期位置を1回同期して機関車・時計を正しい配置へ
  life.updateLife(0, 0, false);
  arenaGroup.updateMatrixWorld(true);

  const spawnPoints = [
    { position: new THREE.Vector3(-28, 0.05, -28), yaw: -Math.PI * 0.75, up: new THREE.Vector3(0, 1, 0) },
    { position: new THREE.Vector3(28, 0.05, 28),   yaw: Math.PI * 0.25,  up: new THREE.Vector3(0, 1, 0) },
    { position: new THREE.Vector3(-28, 0.05, 28),  yaw: -Math.PI * 0.25, up: new THREE.Vector3(0, 1, 0) },
    { position: new THREE.Vector3(28, 0.05, -28),  yaw: Math.PI * 0.75,  up: new THREE.Vector3(0, 1, 0) },
  ];

  // 練習モードでの絶景スタート位置＆ダミー位置（中央のお城と虹のアーチが目の前に見える！）
  const practiceSetup = {
    playerSpawn: {
      position: new THREE.Vector3(-19.5, 0.05, -14.5),
      yaw: -Math.PI * 0.68,
      up: new THREE.Vector3(0, 1, 0),
    },
    dummyPos: new THREE.Vector3(-14.2, 0.0, -10.8),
    dummyYaw: Math.PI * 0.32,
  };

  // 試合開始2秒フライスルー軌道（機関車→虹のアーチ＆雲足場→お城全景を優雅になめる）
  const flythrough = {
    p0: new THREE.Vector3(-33, 16.5, -27),
    p1: new THREE.Vector3(-12, 18.5, 22),
    p2: new THREE.Vector3(24, 14.5, 19),
    l0: new THREE.Vector3(-12, 5.5, -12),
    l1: new THREE.Vector3(0, 11.5, 0),
    l2: new THREE.Vector3(2, 7.5, -4),
  };

  return {
    stageId: 'dreamland',
    stageCfg: st,
    arenaGroup,
    colliders,
    raycastMeshes,
    bounceSurfaces,
    movingPlatforms: life.movingPlatforms,
    spawnPoints,
    practiceSetup,
    flythrough,
    sunLight: sun,
    godRayMaterials,
    dustPoints: dust.points,
    dustMaterial: dust.mat,
    dustMaxCount: dust.maxCount,
    updateAtmosphere,
    updateLife: life.updateLife,
    onImpact: life.onImpact,
    resetLife: life.resetLife,
  };
}

/**
 * =========================================================================
 * クラシックステージ：TOYBOX ROOM（巨大子供部屋アリーナ・44 x 24 x 44）
 * =========================================================================
 */
export function buildToyboxArena(scene, renderer) {
  const st = setActiveArenaBounds('toybox');
  const W = st.width;
  const H = st.height;
  const D = st.depth;
  const hw = W / 2;
  const hd = D / 2;

  const arenaGroup = new THREE.Group();
  arenaGroup.name = 'ToyboxArena';
  scene.add(arenaGroup);

  ensureEnvironment(scene, renderer, 0xcce2f4, 0.65);

  const colliders = [];
  const raycastMeshes = [];
  const bounceSurfaces = [];
  const life = createArenaLifeController(arenaGroup);
  const { addBoxObstacle, addPlasticBrick, addRubiksCube, addMirror } =
    createArenaBuilderHelpers(arenaGroup, colliders, raycastMeshes, bounceSurfaces, life);

  // ライティング
  const hemi = new THREE.HemisphereLight(0xfffaf0, 0xb08b64, 0.85);
  hemi.position.set(0, H, 0);
  arenaGroup.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff1d6, 2.1);
  sun.position.set(-28, 22, -16);
  sun.target.position.set(4, 0, 4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 4;
  sun.shadow.camera.far = 80;
  sun.shadow.camera.left = -30;
  sun.shadow.camera.right = 30;
  sun.shadow.camera.top = 28;
  sun.shadow.camera.bottom = -28;
  sun.shadow.bias = ARENA_LOOK_CFG.SHADOW.TOYBOX_BIAS;
  sun.shadow.normalBias = ARENA_LOOK_CFG.SHADOW.TOYBOX_NORMAL_BIAS;
  sun.shadow.radius = ARENA_LOOK_CFG.SHADOW.DEFAULT_RADIUS;
  arenaGroup.add(sun);
  arenaGroup.add(sun.target);

  const ceilingLight = new THREE.PointLight(0xfff5e4, 48, 55, 1.35);
  ceilingLight.position.set(0, H - 2.2, 0);
  arenaGroup.add(ceilingLight);

  const windowBounce = new THREE.DirectionalLight(0xd9efff, 0.55);
  windowBounce.position.set(22, 10, 18);
  arenaGroup.add(windowBounce);

  const floorTex = createFloorTextures();
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex.map,
    roughnessMap: floorTex.roughnessMap,
    roughness: 0.42,
    metalness: 0.04,
  });
  const wallMat = new THREE.MeshStandardMaterial({ map: createWallpaperTexture(), roughness: 0.82 });
  const ceilingMat = new THREE.MeshStandardMaterial({ color: 0xf7f5ef, roughness: 0.88 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.45, metalness: 0.02 });
  const woodLightMat = new THREE.MeshStandardMaterial({ map: createWoodBlockTexture('#e7c794'), roughness: 0.52 });
  const woodWarmMat = new THREE.MeshStandardMaterial({ map: createWoodBlockTexture('#d9ab73'), roughness: 0.55 });
  const pagesMat = new THREE.MeshStandardMaterial({ map: createBookPagesTexture(), roughness: 0.78 });
  const mirrorMat = new THREE.MeshPhysicalMaterial({
    color: 0xeaf7ff,
    roughness: 0.04,
    metalness: 0.92,
    clearcoat: 1.0,
    reflectivity: 1.0,
  });

  const wallT = 1.0;
  addBoxObstacle(W + 2, wallT, D + 2, 0, -wallT / 2, 0, floorMat, { castShadow: false, surfaceName: 'FLOOR', registerBounce: false });
  addBoxObstacle(W + 2, wallT, D + 2, 0, H + wallT / 2, 0, ceilingMat, { castShadow: false, surfaceName: 'CEILING', registerBounce: false });
  addBoxObstacle(W + 2, H + 2, wallT, 0, H / 2, -hd - wallT / 2, wallMat, { castShadow: false, surfaceName: 'NORTH WALL', registerBounce: false });
  addBoxObstacle(W + 2, H + 2, wallT, 0, H / 2, hd + wallT / 2, wallMat, { castShadow: false, surfaceName: 'SOUTH WALL', registerBounce: false });
  addBoxObstacle(wallT, H + 2, D + 2, -hw - wallT / 2, H / 2, 0, wallMat, { castShadow: false, surfaceName: 'WEST WALL', registerBounce: false });
  addBoxObstacle(wallT, H + 2, D + 2, hw + wallT / 2, H / 2, 0, wallMat, { castShadow: false, surfaceName: 'EAST WALL', registerBounce: false });

  bounceSurfaces.push(
    { point: new THREE.Vector3(0, 0, 0), normal: new THREE.Vector3(0, 1, 0), name: 'FLOOR' },
    { point: new THREE.Vector3(0, H, 0), normal: new THREE.Vector3(0, -1, 0), name: 'CEILING' },
    { point: new THREE.Vector3(0, H / 2, -hd), normal: new THREE.Vector3(0, 0, 1), name: 'NORTH WALL' },
    { point: new THREE.Vector3(0, H / 2, hd), normal: new THREE.Vector3(0, 0, -1), name: 'SOUTH WALL' },
    { point: new THREE.Vector3(-hw, H / 2, 0), normal: new THREE.Vector3(1, 0, 0), name: 'WEST WALL' },
    { point: new THREE.Vector3(hw, H / 2, 0), normal: new THREE.Vector3(-1, 0, 0), name: 'EAST WALL' }
  );

  const baseH = 1.1;
  const baseD = 0.25;
  addBoxObstacle(W, baseH, baseD, 0, baseH / 2, -hd + baseD / 2, trimMat, { collide: false, raycast: false, registerBounce: false });
  addBoxObstacle(W, baseH, baseD, 0, baseH / 2, hd - baseD / 2, trimMat, { collide: false, raycast: false, registerBounce: false });
  addBoxObstacle(baseD, baseH, D, -hw + baseD / 2, baseH / 2, 0, trimMat, { collide: false, raycast: false, registerBounce: false });
  addBoxObstacle(baseD, baseH, D, hw - baseD / 2, baseH / 2, 0, trimMat, { collide: false, raycast: false, registerBounce: false });

  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 14),
    new THREE.MeshStandardMaterial({ map: createRugTexture(), roughness: 0.92 })
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(0, 0.02, 0);
  rug.receiveShadow = true;
  arenaGroup.add(rug);

  const lightFixtureGroup = new THREE.Group();
  lightFixtureGroup.position.set(0, H - 0.35, 0);
  const fixtureRim = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.4, 0.45, 32), trimMat);
  const fixtureDome = new THREE.Mesh(
    new THREE.CylinderGeometry(2.8, 2.8, 0.38, 32),
    new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3d1, emissiveIntensity: 2.5, roughness: 0.3 })
  );
  fixtureDome.position.y = -0.15;
  lightFixtureGroup.add(fixtureRim, fixtureDome);
  arenaGroup.add(lightFixtureGroup);

  const winGroup = new THREE.Group();
  winGroup.position.set(-hw + 0.08, 14.5, -5);
  const winGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(13, 9.5),
    new THREE.MeshStandardMaterial({ color: 0xdff5ff, emissive: 0xfff5db, emissiveIntensity: 2.45, roughness: 0.1 })
  );
  winGlass.rotation.y = Math.PI / 2;
  winGroup.add(winGlass);
  const frameBars = [
    [0.45, 10.4, 0.65, 0, 0, -6.7],
    [0.45, 10.4, 0.65, 0, 0, 6.7],
    [0.45, 0.65, 14.0, 0, 5.0, 0],
    [0.45, 0.85, 14.4, 0.15, -5.0, 0],
    [0.35, 9.8, 0.35, 0.05, 0, 0],
    [0.35, 0.35, 13.4, 0.05, 0.2, 0],
  ];
  for (const [fw, fh, fd, fx, fy, fz] of frameBars) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(fw, fh, fd), trimMat);
    bar.position.set(fx, fy, fz);
    winGroup.add(bar);
  }
  // 小物①：西壁の窓にカーテンレール＆そよ風でゆるく揺れる左右布カーテン
  const curtainRod = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 16.6, 12), trimMat);
  curtainRod.rotation.x = Math.PI * 0.5;
  curtainRod.position.set(0.62, 5.55, 0);
  winGroup.add(curtainRod);
  for (const endZ of [-8.4, 8.4]) {
    const finialBall = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), makePlasticMat(0xffd43b, 0.25));
    finialBall.position.set(0.62, 5.55, endZ);
    winGroup.add(finialBall);
  }
  const curtainTex = createCurtainTexture('#fff9f0', '#ffc9da');
  const curtainMat = new THREE.MeshStandardMaterial({
    map: curtainTex,
    roughness: 0.78,
    side: THREE.DoubleSide,
  });
  // ひだ（波打ち）を持たせた布カーテンパネル
  const makeCurtainGeo = () => {
    const g = new THREE.PlaneGeometry(3.2, 11.4, 8, 8);
    const pos = g.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const pleat = Math.sin((x + 1.6) * 4.2) * 0.22;
      // 下に向かってわずかにドレープが広がる
      const drape = ((5.7 - y) / 11.4) * 0.14;
      pos.setXYZ(i, x, y - 5.7, pleat + drape);
    }
    g.computeVertexNormals();
    return g;
  };
  const curtainGeo = makeCurtainGeo();
  for (const [sideZ, phase] of [[-6.9, 0.0], [6.9, 1.85]]) {
    const cPivot = new THREE.Group();
    cPivot.position.set(0.68, 5.45, sideZ);
    cPivot.rotation.y = Math.PI * 0.5;
    const cMesh = new THREE.Mesh(curtainGeo, curtainMat);
    cMesh.castShadow = true;
    cMesh.receiveShadow = true;
    cPivot.add(cMesh);
    winGroup.add(cPivot);
    life.curtains.push({ pivot: cPivot, baseRotY: Math.PI * 0.5, baseRotZ: 0, phase });
  }
  arenaGroup.add(winGroup);

  // 小物②：端がわずかにめくれた壁ポスター×2枚（マスキングテープ付き＋微風揺れ）
  const poster1 = createCurledPoster(6.5, 8.8, createPosterTexture('space'), 'br');
  poster1.group.position.set(-9, 14.5, -hd + 0.12);
  arenaGroup.add(poster1.group);
  life.curledPosters.push({ mesh: poster1.mesh, phase: 0.3 });

  const poster2 = createCurledPoster(6.5, 8.8, createPosterTexture('mech'), 'bl');
  poster2.group.position.set(hw - 0.12, 14.5, 7);
  poster2.group.rotation.y = -Math.PI / 2;
  arenaGroup.add(poster2.group);
  life.curledPosters.push({ mesh: poster2.mesh, phase: 2.2 });

  // 小物③：北壁の動くおもちゃ掛け時計（実際に動く時針・分針・秒針）
  const roomClock = createWallClock({ radius: 2.15, frameColor: 0x7fd4ff, accentHex: '#4dabf7', withPendulum: false });
  roomClock.group.position.set(-0.5, 16.8, -hd + 0.22);
  arenaGroup.add(roomClock.group);
  life.clocks.push(roomClock);

  // 小物④：天井から吊るされたゆらゆらベビーモビール（星・月・雲）
  const mobileRoot = new THREE.Group();
  mobileRoot.position.set(7.6, H - 0.2, -6.2);
  const mobileCordMat = new THREE.MeshStandardMaterial({ color: 0xefe9de, roughness: 0.7 });
  const mainString = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 3.0, 6), mobileCordMat);
  mainString.position.y = -1.5;
  const bar1 = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 5.0, 8), woodLightMat);
  bar1.rotation.z = Math.PI * 0.5;
  bar1.position.y = -3.0;
  const bar2 = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 5.0, 8), woodLightMat);
  bar2.rotation.x = Math.PI * 0.5;
  bar2.position.y = -3.0;
  mobileRoot.add(mainString, bar1, bar2);
  const charms = [
    { x:  2.2, z:  0,   len: 1.5, geo: new THREE.OctahedronGeometry(0.55, 0), col: 0xffe066 },
    { x: -2.2, z:  0,   len: 1.9, geo: new THREE.SphereGeometry(0.52, 12, 10), col: 0xff9eb5 },
    { x:  0,   z:  2.2, len: 1.7, geo: new THREE.TorusGeometry(0.42, 0.16, 10, 18), col: 0x7fd4ff },
    { x:  0,   z: -2.2, len: 1.4, geo: new THREE.OctahedronGeometry(0.48, 0), col: 0x72e8b7 },
  ];
  for (const ch of charms) {
    const str = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, ch.len, 6), mobileCordMat);
    str.position.set(ch.x, -3.0 - ch.len * 0.5, ch.z);
    const orb = new THREE.Mesh(ch.geo, makePlasticMat(ch.col, 0.2));
    orb.position.set(ch.x, -3.0 - ch.len, ch.z);
    orb.castShadow = true;
    mobileRoot.add(str, orb);
  }
  arenaGroup.add(mobileRoot);
  life.mobiles.push({ root: mobileRoot });

  // 小物⑤：壁棚（WALL SHELF）の上の子供部屋小物セット（ペン立て＋色鉛筆、ミニ目覚まし時計、積み木小物）
  // 撃たれるとブルンッと揺れる演出付き（衝突・跳弾計算には影響させない）
  const cupGroup = new THREE.Group();
  cupGroup.position.set(4.2, 14.35, -hd + 1.85);
  const pencilCup = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.48, 1.45, 16), makePlasticMat(0xff9eb5, 0.24));
  pencilCup.castShadow = true;
  pencilCup.userData = { isArena: true, gravityAllowed: false, surfaceName: 'DESK PROP', isMirror: false };
  cupGroup.add(pencilCup);
  const pencilCols = [0xffe066, 0x72e8b7, 0x7fd4ff];
  for (let p = 0; p < 3; p++) {
    const pen = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.9, 8), makePlasticMat(pencilCols[p], 0.25));
    pen.position.set((p - 1) * 0.22, 0.42, (p % 2 === 0 ? 0.14 : -0.14));
    pen.rotation.z = (p - 1) * 0.18;
    cupGroup.add(pen);
  }
  arenaGroup.add(cupGroup);
  raycastMeshes.push(pencilCup);
  life.registerWobble(cupGroup, { posScale: 1.1, rotScale: 1.5 });
  pencilCup.userData.wobbleEntry = cupGroup.userData.wobbleEntry;

  // 東の壁棚の上：可愛いツインベル目覚まし時計小物
  const alarmGroup = new THREE.Group();
  alarmGroup.position.set(hw - 1.8, 12.9, -4.5);
  alarmGroup.rotation.y = -Math.PI * 0.5;
  const alarmBody = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.68, 0.48, 18), makePlasticMat(0xffe066, 0.2));
  alarmBody.rotation.x = Math.PI * 0.5;
  alarmBody.castShadow = true;
  alarmBody.userData = { isArena: true, gravityAllowed: false, surfaceName: 'DESK PROP', isMirror: false };
  const bellL = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), makePlasticMat(0xff7a90, 0.2));
  bellL.position.set(-0.48, 0.65, 0);
  const bellR = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), makePlasticMat(0xff7a90, 0.2));
  bellR.position.set(0.48, 0.65, 0);
  alarmGroup.add(alarmBody, bellL, bellR);
  arenaGroup.add(alarmGroup);
  raycastMeshes.push(alarmBody);
  life.registerWobble(alarmGroup, { posScale: 1.0, rotScale: 1.5 });
  alarmBody.userData.wobbleEntry = alarmGroup.userData.wobbleEntry;

  // 小物⑥：壁のコンセントプレート＆照明スイッチプレート（誰も指示しないけど部屋らしいディテール）
  const plateMat = makePlasticMat(0xfdfaf4, 0.35);
  const slotMat = new THREE.MeshStandardMaterial({ color: 0x3b4252, roughness: 0.7 });
  const outletGroup = new THREE.Group();
  outletGroup.position.set(hw - 0.06, 2.25, -12.5);
  outletGroup.rotation.y = -Math.PI * 0.5;
  const outletPlate = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.25, 0.1), plateMat);
  outletGroup.add(outletPlate);
  for (const sy of [-0.26, 0.26]) {
    for (const sx of [-0.14, 0.14]) {
      const slot = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.22, 0.12), slotMat);
      slot.position.set(sx, sy, 0.01);
      outletGroup.add(slot);
    }
  }
  arenaGroup.add(outletGroup);

  const switchGroup = new THREE.Group();
  switchGroup.position.set(-14.8, 6.2, hd - 0.06);
  switchGroup.rotation.y = Math.PI;
  const switchPlate = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.35, 0.1), plateMat);
  const switchToggle = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.48, 0.18), trimMat);
  switchToggle.rotation.x = 0.22;
  switchToggle.position.z = 0.05;
  switchGroup.add(switchPlate, switchToggle);
  arenaGroup.add(switchGroup);

  addBoxObstacle(13, 0.75, 3.8, 8, 13.2, -hd + 1.9, trimMat, { surfaceName: 'WALL SHELF' });
  addBoxObstacle(3.8, 0.75, 12, hw - 1.9, 11.8, -8, trimMat, { surfaceName: 'WALL SHELF' });
  addBoxObstacle(12, 0.75, 3.8, -7, 12.6, hd - 1.9, trimMat, { surfaceName: 'WALL SHELF' });

  addPlasticBrick(6.0, 3.2, 3.0, 0, 1.6, 0, 0xe63946, 'RED BLOCK');
  addPlasticBrick(3.0, 2.4, 3.0, 0, 4.4, 0, 0xffca3a, 'YELLOW BLOCK');
  addPlasticBrick(3.2, 4.6, 6.2, -9.5, 2.3, -4.5, 0x2563eb, 'BLUE BLOCK');
  addPlasticBrick(3.2, 4.6, 6.2, 9.5, 2.3, 4.5, 0x16a34a, 'GREEN BLOCK');
  addPlasticBrick(5.8, 2.6, 2.8, -5.5, 1.3, 10.5, 0xf97316, 'ORANGE BLOCK');
  addPlasticBrick(5.8, 2.6, 2.8, 5.5, 1.3, -10.5, 0x0ea5e9, 'CYAN BLOCK');

  addBoxObstacle(2.2, 8.8, 2.2, -5.2, 4.4, -7.2, woodLightMat, { surfaceName: 'WOOD PILLAR' });
  addBoxObstacle(2.2, 8.8, 2.2, 5.2, 4.4, 7.2, woodLightMat, { surfaceName: 'WOOD PILLAR' });
  addBoxObstacle(2.4, 8.8, 2.4, -13.5, 4.4, 8.5, woodWarmMat, { surfaceName: 'WOOD PILLAR' });
  addBoxObstacle(2.4, 8.8, 2.4, 13.5, 4.4, -8.5, woodWarmMat, { surfaceName: 'WOOD PILLAR' });
  addBoxObstacle(12.5, 1.4, 2.8, -9.5, 9.5, -4.5, woodWarmMat, { surfaceName: 'WOOD BRIDGE' });
  addBoxObstacle(12.5, 1.4, 2.8, 9.5, 9.5, 4.5, woodWarmMat, { surfaceName: 'WOOD BRIDGE' });
  addBoxObstacle(2.8, 1.4, 12.0, 0, 11.4, 0, woodLightMat, { surfaceName: 'HIGH BEAM' });

  addBoxObstacle(3.6, 1.55, 1.4, -4.5, 0.775, 3.8, woodLightMat, { surfaceName: 'WOOD BLOCK' });
  addBoxObstacle(3.6, 1.55, 1.4, 4.5, 0.775, -3.8, woodLightMat, { surfaceName: 'WOOD BLOCK' });
  addBoxObstacle(1.5, 1.6, 4.2, -14.0, 0.8, -1.5, woodWarmMat, { surfaceName: 'WOOD BLOCK' });
  addBoxObstacle(1.5, 1.6, 4.2, 14.0, 0.8, 1.5, woodWarmMat, { surfaceName: 'WOOD BLOCK' });

  function addHardcoverBook(w, h, d, x, y, z, coverHex, stripeHex, label) {
    const coverMat = new THREE.MeshStandardMaterial({
      map: createBookCoverTexture(coverHex, stripeHex, label),
      roughness: 0.62,
    });
    addBoxObstacle(w, h, d, x, y, z, [pagesMat, coverMat, coverMat, coverMat, pagesMat, pagesMat], { surfaceName: 'HARDCOVER BOOK' });
  }
  addHardcoverBook(6.8, 1.6, 5.2, -15.5, 0.8, -13.5, '#1d4e89', '#f4d35e', 'ATLAS');
  addHardcoverBook(5.8, 1.5, 4.6, -15.9, 2.35, -13.8, '#8d2b2b', '#ffd166', 'FAIRY TALES');
  addHardcoverBook(4.8, 1.4, 4.0, -16.3, 3.8, -14.1, '#2a6f4e', '#e9c46a', 'DINOSAURS');
  addHardcoverBook(6.8, 1.6, 5.2, 15.5, 0.8, 13.5, '#5a3d8a', '#ffd166', 'SPACE');
  addHardcoverBook(5.8, 1.5, 4.6, 15.9, 2.35, 13.8, '#c8553d', '#fff3b0', 'ROBOTS');
  addHardcoverBook(4.8, 1.4, 4.0, 16.3, 3.8, 14.1, '#264653', '#2a9d8f', 'ORIGAMI');

  function addBoardGameBox(w, h, d, x, y, z, title, bg1, bg2, accent) {
    const topMat = new THREE.MeshStandardMaterial({ map: createBoardGameTexture(title, bg1, bg2, accent), roughness: 0.36 });
    const sideMat = new THREE.MeshStandardMaterial({ color: bg2, roughness: 0.42 });
    addBoxObstacle(w, h, d, x, y, z, [sideMat, sideMat, topMat, sideMat, sideMat, sideMat], { surfaceName: 'GAME BOX' });
  }
  addBoardGameBox(6.2, 2.2, 5.0, -13.5, 1.1, 14.5, 'TOY QUEST', '#e63946', '#9b2226', '#ffd166');
  addBoardGameBox(6.2, 2.2, 5.0, 13.5, 1.1, -14.5, 'ASTRO RACE', '#1d3557', '#457b9d', '#ffbe0b');
  addBoardGameBox(1.5, 6.4, 6.4, -17.5, 3.2, 2.5, 'BLOCK PARTY', '#f77f00', '#d62828', '#fcbf49');
  addBoardGameBox(1.5, 6.4, 6.4, 17.5, 3.2, -2.5, 'GALAXY LAB', '#3a0ca3', '#4361ee', '#4cc9f0');

  addRubiksCube(3.6, -7.2, 1.8, -15.0);
  addRubiksCube(3.6, 7.2, 1.8, 15.0);
  addRubiksCube(2.6, 11.0, 14.88, -hd + 1.9);

  const toyChestMat = makePlasticMat(0xf59e0b, 0.32);
  const toyChestLidMat = makePlasticMat(0x2563eb, 0.28);
  addBoxObstacle(8.2, 4.2, 4.6, -2.5, 2.1, hd - 2.6, toyChestMat, { surfaceName: 'TOY CHEST' });
  addBoxObstacle(8.6, 0.65, 5.0, -2.5, 4.5, hd - 2.6, toyChestLidMat, { surfaceName: 'TOY CHEST LID' });
  addBoxObstacle(8.2, 4.2, 4.6, 2.5, 2.1, -hd + 2.6, toyChestMat, { surfaceName: 'TOY CHEST' });
  addBoxObstacle(8.6, 0.65, 5.0, 2.5, 4.5, -hd + 2.6, toyChestLidMat, { surfaceName: 'TOY CHEST LID' });

  const mirrorFrameMat = makePlasticMat(0xff5ca8, 0.26);
  const mirrorSpecs = [
    { x: -18.2, y: 3.4, z: -18.2, rotY: Math.PI / 4, w: 5.4, h: 6.2 },
    { x: 18.2,  y: 3.4, z: 18.2,  rotY: -3 * Math.PI / 4, w: 5.4, h: 6.2 },
    { x: 18.2,  y: 3.4, z: -18.2, rotY: -Math.PI / 4, w: 5.4, h: 6.2 },
    { x: -18.2, y: 3.4, z: 18.2,  rotY: 3 * Math.PI / 4, w: 5.4, h: 6.2 },
    { x: -11.5, y: 15.2, z: 0, rotY: Math.PI / 2, rotX: Math.PI / 4, w: 6.5, h: 4.5 },
    { x: 11.5,  y: 15.2, z: 0, rotY: -Math.PI / 2, rotX: Math.PI / 4, w: 6.5, h: 4.5 },
  ];
  for (const m of mirrorSpecs) addMirror(m, mirrorFrameMat, mirrorMat);
  mirrorMat.dispose();

  // ===== 西壁の窓（-hw, 14.5, -5）から差し込む柔らかなゴッドレイ＆空気中の埃 =====
  const godRayMaterials = [];
  const winRaySpecs = [
    { origin: new THREE.Vector3(-hw + 0.35, 16.8, -8.2), target: new THREE.Vector3(3.2, 0.3, 4.6),  wt: 4.8, wb: 8.6, op: ARENA_LOOK_CFG.GODRAY.TOYBOX_OPACITY, phase: 0.0 },
    { origin: new THREE.Vector3(-hw + 0.35, 16.8, -1.8), target: new THREE.Vector3(3.2, 0.3, 11.0), wt: 4.8, wb: 8.6, op: ARENA_LOOK_CFG.GODRAY.TOYBOX_OPACITY, phase: 1.5 },
    { origin: new THREE.Vector3(-hw + 0.35, 12.2, -8.2), target: new THREE.Vector3(-3.8, 0.3, 0.5), wt: 4.5, wb: 7.8, op: ARENA_LOOK_CFG.GODRAY.TOYBOX_OPACITY * 0.9, phase: 2.9 },
    { origin: new THREE.Vector3(-hw + 0.35, 12.2, -1.8), target: new THREE.Vector3(-3.8, 0.3, 6.8), wt: 4.5, wb: 7.8, op: ARENA_LOOK_CFG.GODRAY.TOYBOX_OPACITY * 0.9, phase: 4.3 },
  ];
  for (const rs of winRaySpecs) {
    const shaft = createGodRayShaft({
      origin: rs.origin,
      target: rs.target,
      widthTop: rs.wt,
      widthBottom: rs.wb,
      opacity: rs.op,
      phase: rs.phase,
    });
    arenaGroup.add(shaft.mesh);
    godRayMaterials.push(shaft.mat);
  }

  const dust = createDustMotes({
    width: W,
    height: H,
    depth: D,
    count: ARENA_LOOK_CFG.DUST.MAX_COUNT_TOYBOX,
    sunFocusCenter: new THREE.Vector3(-7.5, 9.5, 0.5),
    sunFocusRadius: 13.5,
  });
  arenaGroup.add(dust.points);

  const updateAtmosphere = (elapsedSec, reducedMotion = false) => {
    const motionScale = reducedMotion ? 0.2 : 1.0;
    const t = elapsedSec * motionScale;
    for (let i = 0; i < godRayMaterials.length; i++) {
      godRayMaterials[i].uniforms.uTime.value = t;
    }
    dust.mat.uniforms.uTime.value = elapsedSec;
    dust.mat.uniforms.uMotionScale.value = motionScale;
  };

  life.updateLife(0, 0, false);
  arenaGroup.updateMatrixWorld(true);

  const spawnPoints = [
    { position: new THREE.Vector3(-12, 0.05, -16), yaw: Math.PI * 0.85, up: new THREE.Vector3(0, 1, 0) },
    { position: new THREE.Vector3(12, 0.05, 16),   yaw: -Math.PI * 0.15, up: new THREE.Vector3(0, 1, 0) },
    { position: new THREE.Vector3(-16, 0.05, 11),  yaw: Math.PI * 0.35, up: new THREE.Vector3(0, 1, 0) },
    { position: new THREE.Vector3(16, 0.05, -11),  yaw: -Math.PI * 0.65, up: new THREE.Vector3(0, 1, 0) },
  ];

  const practiceSetup = {
    playerSpawn: {
      position: new THREE.Vector3(-10.5, 0.05, -13.5),
      yaw: -Math.PI * 0.8,
      up: new THREE.Vector3(0, 1, 0),
    },
    dummyPos: new THREE.Vector3(-7.2, 0, -9.2),
    dummyYaw: Math.PI * 0.18,
  };

  // 試合開始2秒フライスルー軌道（窓のカーテン＆光筋→積み木橋＆時計→子供部屋全景を優雅になめる）
  const flythrough = {
    p0: new THREE.Vector3(-15.5, 13.8, -14.5),
    p1: new THREE.Vector3(-2.5, 12.8, 14.5),
    p2: new THREE.Vector3(15.5, 11.2, 10.5),
    l0: new THREE.Vector3(-5, 7.5, -2),
    l1: new THREE.Vector3(0, 6.2, -4),
    l2: new THREE.Vector3(-2, 5.2, -3),
  };

  return {
    stageId: 'toybox',
    stageCfg: st,
    arenaGroup,
    colliders,
    raycastMeshes,
    bounceSurfaces,
    movingPlatforms: life.movingPlatforms,
    spawnPoints,
    practiceSetup,
    flythrough,
    sunLight: sun,
    godRayMaterials,
    dustPoints: dust.points,
    dustMaterial: dust.mat,
    dustMaxCount: dust.maxCount,
    updateAtmosphere,
    updateLife: life.updateLife,
    onImpact: life.onImpact,
    resetLife: life.resetLife,
  };
}

/**
 * ステージIDに応じてアリーナを構築（既存グループがある場合は安全に差し替え）
 */
export function buildArena(scene, renderer, stageId = 'dreamland') {
  if (stageId === 'toybox') {
    return buildToyboxArena(scene, renderer);
  }
  return buildDreamToylandArena(scene, renderer);
}
