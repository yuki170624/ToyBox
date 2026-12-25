// Web Audio API を使ったおもちゃFPSサウンドシンセサイザー（外部音声ファイル不要）
// - 3バスミキサー（music / sfx / ui）＋ マスターコンプレッサー（音割れ防止）
// - HRTF 立体音響 PannerNode プール（カメラ重力回転後の向き・up に毎フレーム同期）
// - 5種床材質（wood / rug / plastic / book / mirror）× 3スタンス足音（自キャラ＆相手キャラ）
// - 連続再生ピッチ±4%・音量±10%バリエーション、キル時 0.4s ダッキング
// - 動的おもちゃ箱シンセ BGM（オルゴール＋木琴＋ベース＋終盤レイヤー、ポーズ中ローパス）

import * as THREE from 'three';

export const AUDIO_VFX_CFG = {
  // マスター＆3バス基準ゲイン
  MASTER_GAIN: 0.56,
  BUS_MUSIC_BASE: 0.36,
  BUS_SFX_BASE: 0.94,
  BUS_UI_BASE: 0.86,

  // マスター・コンプレッサー（大量同時再生でも音割れゼロ）
  COMP_THRESHOLD_DB: -14,
  COMP_KNEE_DB: 18,
  COMP_RATIO: 6,
  COMP_ATTACK_S: 0.004,
  COMP_RELEASE_S: 0.14,

  // HRTF 立体音響パンナー設定
  PANNER_POOL_SIZE: 16,
  PANNER_REF_DIST: 2.8,
  PANNER_MAX_DIST: 68,
  PANNER_ROLLOFF: 1.05,

  // 連続再生バリエーション（機械的にならない自然な揺らぎ）
  PITCH_VARIATION: 0.04, // ±4%
  GAIN_VARIATION: 0.10,  // ±10%

  // キル・撃破時ダッキング（0.4秒だけ BGM と SFX を下げてキル音を際立たせる）
  DUCK_DURATION_S: 0.40,
  DUCK_ATTACK_S: 0.02,
  DUCK_MUSIC_LEVEL: 0.22,
  DUCK_SFX_LEVEL: 0.34,

  // ローパス＆低HP心音
  LOWPASS_NORMAL_HZ: 20000,
  LOWPASS_PAUSE_HZ: 560,
  LOWPASS_LOW_HP_MIN_HZ: 1050,
  LOWPASS_LOW_HP_MAX_HZ: 1650,
  HEARTBEAT_INTERVAL_MAX: 0.92,
  HEARTBEAT_INTERVAL_MIN: 0.56,
  HEARTBEAT_VOL: 0.34,

  // 足音間隔＆音量（歩き / 走り / しゃがみ）
  FOOTSTEP_INTERVAL_WALK: 0.40,
  FOOTSTEP_INTERVAL_SPRINT: 0.27,
  FOOTSTEP_INTERVAL_CROUCH: 0.56,
  FOOTSTEP_GAIN_WALK: 0.68,
  FOOTSTEP_GAIN_SPRINT: 1.0,
  FOOTSTEP_GAIN_CROUCH: 0.28,
  FOOTSTEP_SELF_SCALE: 0.28,
  FOOTSTEP_ENEMY_SCALE: 0.54,

  // 動的おもちゃ箱 BGM シンセ
  BGM_LOOKAHEAD_S: 0.14,
  BGM_TITLE_BPM: 102,
  BGM_BATTLE_BPM_MIN: 120,
  BGM_BATTLE_BPM_MAX: 140,
  BGM_RESULT_BPM: 96,
  BGM_MUSICBOX_VOL: 0.16,
  BGM_MARIMBA_VOL: 0.15,
  BGM_BASS_VOL: 0.19,
  BGM_PERC_VOL: 0.085,
  BGM_SPARKLE_VOL: 0.085,

  // UI 効果音
  UI_HOVER_DEBOUNCE_MS: 55,
  UI_HOVER_VOL: 0.085,
  UI_CLICK_VOL: 0.16,
  UI_SNAP_VOL: 0.22,
  UI_READY_VOL: 0.19,
  UI_COUNTDOWN_VOL: 0.26,
  UI_GO_VOL: 0.32,
};

// 毎フレーム new 禁止：AudioListener 同期用スクラッチ変数
const _lisPos = new THREE.Vector3();
const _lisFwd = new THREE.Vector3();
const _lisUp = new THREE.Vector3();
const _lisQuat = new THREE.Quaternion();

// MIDI ノート番号 → 周波数 (Hz)
function midiToHz(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// ===== おもちゃ箱風 64ステップ（4小節 × 16分音符）パターン定義 =====
// Cmaj7 -> G6 -> Am7 -> Fmaj7/G7 の明るく弾むおもちゃ箱ループ
const BGM_TITLE_MUSICBOX = [
  // Bar 1 (Cmaj7)
  72, 0, 76, 0, 79, 0, 84, 0, 83, 0, 79, 0, 76, 0, 0, 0,
  // Bar 2 (G6)
  74, 0, 79, 0, 83, 0, 81, 0, 79, 0, 74, 0, 76, 0, 0, 0,
  // Bar 3 (Am7)
  72, 0, 76, 0, 81, 0, 84, 0, 81, 0, 79, 0, 76, 0, 0, 0,
  // Bar 4 (F -> G)
  77, 0, 81, 0, 79, 0, 74, 0, 76, 0, 74, 0, 72, 0, 0, 0,
];

const BGM_BATTLE_MUSICBOX = [
  // Bar 1 (Cmaj7)
  76, 0, 79, 84, 0, 83, 79, 0, 76, 0, 79, 0, 84, 0, 86, 0,
  // Bar 2 (G6)
  83, 0, 79, 74, 0, 79, 83, 0, 81, 0, 79, 0, 76, 0, 74, 0,
  // Bar 3 (Am7)
  72, 0, 76, 81, 0, 79, 76, 0, 81, 0, 84, 0, 83, 0, 79, 0,
  // Bar 4 (F -> G)
  77, 0, 81, 84, 0, 81, 79, 0, 74, 79, 83, 0, 86, 0, 83, 0,
];

const BGM_MARIMBA_COUNTER = [
  // Bar 1
  64, 0, 0, 67, 0, 0, 64, 0, 67, 0, 72, 0, 0, 67, 64, 0,
  // Bar 2
  62, 0, 0, 67, 0, 0, 62, 0, 67, 0, 71, 0, 0, 67, 62, 0,
  // Bar 3
  60, 0, 0, 64, 0, 0, 69, 0, 64, 0, 69, 0, 0, 67, 64, 0,
  // Bar 4
  65, 0, 0, 69, 0, 0, 65, 0, 67, 0, 71, 0, 74, 0, 71, 0,
];

const BGM_BASS_PATTERN = [
  // Bar 1 (C)
  48, 0, 0, 0, 55, 0, 48, 0, 48, 0, 52, 0, 55, 0, 52, 0,
  // Bar 2 (G)
  43, 0, 0, 0, 50, 0, 43, 0, 43, 0, 47, 0, 50, 0, 47, 0,
  // Bar 3 (Am)
  45, 0, 0, 0, 52, 0, 45, 0, 45, 0, 48, 0, 52, 0, 48, 0,
  // Bar 4 (F -> G)
  41, 0, 0, 0, 48, 0, 41, 0, 43, 0, 47, 0, 50, 0, 55, 0,
];

const BGM_SPARKLE_ARP = [
  // Bar 1
  84, 88, 91, 88, 84, 88, 91, 95, 84, 88, 91, 88, 96, 91, 88, 84,
  // Bar 2
  83, 86, 91, 86, 83, 86, 91, 93, 83, 86, 91, 86, 95, 91, 86, 83,
  // Bar 3
  81, 84, 88, 84, 81, 84, 88, 91, 81, 84, 88, 84, 93, 88, 84, 81,
  // Bar 4
  81, 84, 89, 84, 81, 84, 89, 93, 83, 86, 91, 86, 95, 91, 86, 83,
];

const BGM_RESULT_MUSICBOX = [
  // 穏やかなおもちゃ箱エンディング（ゆったり4小節）
  72, 0, 0, 0, 76, 0, 0, 0, 79, 0, 0, 0, 84, 0, 0, 0,
  83, 0, 0, 0, 79, 0, 0, 0, 74, 0, 0, 0, 79, 0, 0, 0,
  76, 0, 0, 0, 81, 0, 0, 0, 79, 0, 0, 0, 72, 0, 0, 0,
  74, 0, 0, 0, 76, 0, 0, 0, 72, 0, 0, 0, 0, 0, 0, 0,
];

class SoundEngine {
  constructor() {
    this.ctx = null;

    // 3バスミキサー＆マスターコンプレッサー
    this.master = null;
    this.compressor = null;
    this.lowpass = null;
    this.musicBus = null;
    this.musicDuckGain = null;
    this.musicPauseLowpass = null;
    this.musicModeGain = null;
    this.sfxBus = null;
    this.sfxDuckGain = null;
    this.sfxPriorityBus = null;
    this.uiBus = null;

    // ユーザー設定音量（0.0〜1.0）
    this._volBgm = 0.65;
    this._volSfx = 0.85;
    this._volUi = 0.80;

    // HRTF PannerNode プール（毎再生で新規生成しない）
    this._pannerPool = [];
    this._pannerCursor = 0;

    this.noiseBuffer = null;
    this._lowHpActive = false;
    this._lowHpIntensity = 0;
    this._heartbeatTimer = 0;
    this._lastHoverMs = 0;
    this._stepParity = 1;

    // 動的 BGM シンセ状態
    this._bgmMode = 'title';       // 'title' | 'intro' | 'battle' | 'result' | 'silent'
    this._bgmIntensity = 0.25;     // 0.0〜1.0
    this._bgmPaused = false;
    this._bgmStep = 0;
    this._bgmNextNoteTime = 0;
    this._bgmResultDelay = 0;
    this._tabHidden = false;

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        this._tabHidden = Boolean(document.hidden);
        if (!this._tabHidden && this.ctx && this.ctx.state === 'running') {
          this._bgmNextNoteTime = this.ctx.currentTime + 0.08;
        }
      });
    }
  }

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();

      // マスターゲイン＆コンプレッサー（大量同時再生の音割れ防止）
      this.master = this.ctx.createGain();
      this.master.gain.value = AUDIO_VFX_CFG.MASTER_GAIN;

      this.compressor = this.ctx.createDynamicsCompressor();
      this.compressor.threshold.value = AUDIO_VFX_CFG.COMP_THRESHOLD_DB;
      this.compressor.knee.value = AUDIO_VFX_CFG.COMP_KNEE_DB;
      this.compressor.ratio.value = AUDIO_VFX_CFG.COMP_RATIO;
      this.compressor.attack.value = AUDIO_VFX_CFG.COMP_ATTACK_S;
      this.compressor.release.value = AUDIO_VFX_CFG.COMP_RELEASE_S;

      // 低HP時ローパス（SFX と BGM に適用、UI音・キル優先音はクリア維持）
      this.lowpass = this.ctx.createBiquadFilter();
      this.lowpass.type = 'lowpass';
      this.lowpass.frequency.value = AUDIO_VFX_CFG.LOWPASS_NORMAL_HZ;
      this.lowpass.Q.value = 0.85;

      // === Music バス ===
      this.musicBus = this.ctx.createGain();
      this.musicModeGain = this.ctx.createGain();
      this.musicModeGain.gain.value = 1.0;
      this.musicDuckGain = this.ctx.createGain();
      this.musicDuckGain.gain.value = 1.0;
      this.musicPauseLowpass = this.ctx.createBiquadFilter();
      this.musicPauseLowpass.type = 'lowpass';
      this.musicPauseLowpass.frequency.value = AUDIO_VFX_CFG.LOWPASS_NORMAL_HZ;
      this.musicPauseLowpass.Q.value = 0.7;

      // === SFX バス（通常＆優先） ===
      this.sfxBus = this.ctx.createGain();
      this.sfxDuckGain = this.ctx.createGain();
      this.sfxDuckGain.gain.value = 1.0;
      this.sfxPriorityBus = this.ctx.createGain();

      // === UI バス ===
      this.uiBus = this.ctx.createGain();

      // 結線
      this.musicBus.connect(this.musicModeGain);
      this.musicModeGain.connect(this.musicDuckGain);
      this.musicDuckGain.connect(this.musicPauseLowpass);
      this.musicPauseLowpass.connect(this.lowpass);

      this.sfxBus.connect(this.sfxDuckGain);
      this.sfxDuckGain.connect(this.lowpass);

      this.lowpass.connect(this.compressor);
      this.sfxPriorityBus.connect(this.compressor);
      this.uiBus.connect(this.compressor);

      this.compressor.connect(this.master);
      this.master.connect(this.ctx.destination);

      this._applyBusGains(true);
      this._initPannerPool();
      this.noiseBuffer = this._createNoiseBuffer();
      this._bgmNextNoteTime = this.ctx.currentTime + 0.08;
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return true;
  }

  _initPannerPool() {
    this._pannerPool = [];
    this._pannerCursor = 0;
    for (let i = 0; i < AUDIO_VFX_CFG.PANNER_POOL_SIZE; i++) {
      const panner = this.ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = AUDIO_VFX_CFG.PANNER_REF_DIST;
      panner.maxDistance = AUDIO_VFX_CFG.PANNER_MAX_DIST;
      panner.rolloffFactor = AUDIO_VFX_CFG.PANNER_ROLLOFF;
      panner.coneInnerAngle = 360;
      panner.coneOuterAngle = 360;
      panner.coneOuterGain = 1;
      panner.connect(this.sfxBus);
      this._pannerPool.push({ panner, busyUntil: 0 });
    }
  }

  _createNoiseBuffer() {
    const len = Math.floor(this.ctx.sampleRate * 0.5);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  /**
   * 設定画面の音量スライダー3本（BGM / SFX / UI、各 0.0〜1.0）を即時反映
   */
  setVolumes({ bgm, sfx, ui } = {}) {
    if (typeof bgm === 'number' && Number.isFinite(bgm)) {
      this._volBgm = Math.min(1, Math.max(0, bgm));
    }
    if (typeof sfx === 'number' && Number.isFinite(sfx)) {
      this._volSfx = Math.min(1, Math.max(0, sfx));
    }
    if (typeof ui === 'number' && Number.isFinite(ui)) {
      this._volUi = Math.min(1, Math.max(0, ui));
    }
    this._applyBusGains(false);
  }

  _applyBusGains(immediate = false) {
    if (!this.ctx || !this.musicBus || !this.sfxBus || !this.uiBus) return;
    const now = this.ctx.currentTime;
    const bgmGain = this._volBgm * AUDIO_VFX_CFG.BUS_MUSIC_BASE;
    const sfxGain = this._volSfx * AUDIO_VFX_CFG.BUS_SFX_BASE;
    const uiGain = this._volUi * AUDIO_VFX_CFG.BUS_UI_BASE;

    if (immediate) {
      this.musicBus.gain.setValueAtTime(bgmGain, now);
      this.sfxBus.gain.setValueAtTime(sfxGain, now);
      this.sfxPriorityBus.gain.setValueAtTime(sfxGain, now);
      this.uiBus.gain.setValueAtTime(uiGain, now);
    } else {
      this.musicBus.gain.setTargetAtTime(bgmGain, now, 0.025);
      this.sfxBus.gain.setTargetAtTime(sfxGain, now, 0.025);
      this.sfxPriorityBus.gain.setTargetAtTime(sfxGain, now, 0.025);
      this.uiBus.gain.setTargetAtTime(uiGain, now, 0.025);
    }
  }

  // ピッチ ±4% バリエーション
  _varyPitch(freq, pct = AUDIO_VFX_CFG.PITCH_VARIATION) {
    return freq * (1 + (Math.random() * 2 - 1) * pct);
  }

  // 音量 ±10% バリエーション
  _varyGain(vol, pct = AUDIO_VFX_CFG.GAIN_VARIATION) {
    return Math.max(0.001, vol * (1 + (Math.random() * 2 - 1) * pct));
  }

  /**
   * 3D座標がある場合はプールから HRTF PannerNode を割り当て、無い場合は通常 sfxBus を返す
   */
  _acquireSfxDest(position, durationSec = 0.25) {
    if (!position || !this._pannerPool.length) return this.sfxBus;
    const x = position.x;
    const y = position.y;
    const z = position.z;
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return this.sfxBus;

    const now = this.ctx.currentTime;
    const len = this._pannerPool.length;
    let chosen = null;
    let earliest = this._pannerPool[0];

    for (let i = 0; i < len; i++) {
      const idx = (this._pannerCursor + i) % len;
      const slot = this._pannerPool[idx];
      if (slot.busyUntil <= now) {
        chosen = slot;
        this._pannerCursor = (idx + 1) % len;
        break;
      }
      if (slot.busyUntil < earliest.busyUntil) {
        earliest = slot;
      }
    }
    if (!chosen) chosen = earliest;

    const p = chosen.panner;
    if (p.positionX) {
      p.positionX.setValueAtTime(x, now);
      p.positionY.setValueAtTime(y, now);
      p.positionZ.setValueAtTime(z, now);
    } else if (typeof p.setPosition === 'function') {
      p.setPosition(x, y, z);
    }
    chosen.busyUntil = now + Math.max(0.08, durationSec);
    return p;
  }

  /**
   * 毎フレーム：AudioListener をカメラの位置・前方向・上方向（重力回転後）へ同期（new ゼロ）
   */
  updateListener(camera) {
    if (!this.ctx || this.ctx.state !== 'running' || !camera) return;
    const listener = this.ctx.listener;
    if (!listener) return;

    camera.getWorldPosition(_lisPos);
    camera.getWorldQuaternion(_lisQuat);
    _lisFwd.set(0, 0, -1).applyQuaternion(_lisQuat).normalize();
    _lisUp.set(0, 1, 0).applyQuaternion(_lisQuat).normalize();

    const now = this.ctx.currentTime;
    if (listener.positionX && listener.forwardX && listener.upX) {
      listener.positionX.setValueAtTime(_lisPos.x, now);
      listener.positionY.setValueAtTime(_lisPos.y, now);
      listener.positionZ.setValueAtTime(_lisPos.z, now);
      listener.forwardX.setValueAtTime(_lisFwd.x, now);
      listener.forwardY.setValueAtTime(_lisFwd.y, now);
      listener.forwardZ.setValueAtTime(_lisFwd.z, now);
      listener.upX.setValueAtTime(_lisUp.x, now);
      listener.upY.setValueAtTime(_lisUp.y, now);
      listener.upZ.setValueAtTime(_lisUp.z, now);
    } else {
      if (typeof listener.setPosition === 'function') {
        listener.setPosition(_lisPos.x, _lisPos.y, _lisPos.z);
      }
      if (typeof listener.setOrientation === 'function') {
        listener.setOrientation(_lisFwd.x, _lisFwd.y, _lisFwd.z, _lisUp.x, _lisUp.y, _lisUp.z);
      }
    }
  }

  /**
   * キル・撃破時のダッキング：BGM と SFX を 0.4 秒だけ下げてキル音を際立たせる
   */
  triggerKillDuck() {
    if (!this.ctx || !this.musicDuckGain || !this.sfxDuckGain) return;
    const now = this.ctx.currentTime;
    const atk = AUDIO_VFX_CFG.DUCK_ATTACK_S;
    const dur = AUDIO_VFX_CFG.DUCK_DURATION_S;

    this.musicDuckGain.gain.cancelScheduledValues(now);
    this.musicDuckGain.gain.setValueAtTime(Math.max(0.001, this.musicDuckGain.gain.value), now);
    this.musicDuckGain.gain.linearRampToValueAtTime(AUDIO_VFX_CFG.DUCK_MUSIC_LEVEL, now + atk);
    this.musicDuckGain.gain.exponentialRampToValueAtTime(1.0, now + dur);

    this.sfxDuckGain.gain.cancelScheduledValues(now);
    this.sfxDuckGain.gain.setValueAtTime(Math.max(0.001, this.sfxDuckGain.gain.value), now);
    this.sfxDuckGain.gain.linearRampToValueAtTime(AUDIO_VFX_CFG.DUCK_SFX_LEVEL, now + atk);
    this.sfxDuckGain.gain.exponentialRampToValueAtTime(1.0, now + dur);
  }

  /**
   * BGM モード・テンション・ポーズ状態を更新
   * @param {{ mode?: 'title'|'intro'|'battle'|'result'|'silent', intensity?: number, paused?: boolean, restartBeat?: boolean }} opts
   */
  setBgmState({ mode, intensity, paused, restartBeat = false } = {}) {
    const prevMode = this._bgmMode;
    if (typeof mode === 'string') {
      this._bgmMode = mode;
      if (mode !== prevMode) {
        if (mode === 'battle' || restartBeat) {
          this._bgmStep = 0;
          if (this.ctx) this._bgmNextNoteTime = this.ctx.currentTime + 0.04;
        } else if (mode === 'result') {
          this._bgmResultDelay = 1.15;
          this._bgmStep = 0;
        }
      }
    }
    if (typeof intensity === 'number' && Number.isFinite(intensity)) {
      this._bgmIntensity = Math.min(1, Math.max(0, intensity));
    }
    if (typeof paused === 'boolean') {
      this._bgmPaused = paused;
    }

    if (!this.ctx || !this.musicPauseLowpass || !this.musicModeGain) return;
    const now = this.ctx.currentTime;

    // ポーズ中はローパスでこもらせる（おもちゃ箱のフタを閉めた感覚）
    const pauseHz = this._bgmPaused ? AUDIO_VFX_CFG.LOWPASS_PAUSE_HZ : AUDIO_VFX_CFG.LOWPASS_NORMAL_HZ;
    this.musicPauseLowpass.frequency.setTargetAtTime(pauseHz, now, 0.08);

    // モード別の滑らかな音量バランス
    let modeGain = 1.0;
    if (this._bgmMode === 'silent') modeGain = 0.0001;
    else if (this._bgmMode === 'intro') modeGain = 0.24;
    else if (this._bgmMode === 'title') modeGain = 0.78;
    else if (this._bgmMode === 'result') modeGain = this._bgmResultDelay > 0 ? 0.16 : 0.72;
    else if (this._bgmMode === 'battle') modeGain = this._bgmPaused ? 0.62 : 1.0;

    this.musicModeGain.gain.setTargetAtTime(modeGain, now, 0.12);
  }

  /**
   * 毎フレーム更新：動的 BGM 先読みスケジューリング（AudioContext 稼働中のみ）
   */
  updateBgm(dt) {
    if (this._bgmResultDelay > 0) {
      this._bgmResultDelay = Math.max(0, this._bgmResultDelay - dt);
      if (this._bgmResultDelay === 0 && this._bgmMode === 'result' && this.ctx && this.musicModeGain) {
        this.musicModeGain.gain.setTargetAtTime(0.72, this.ctx.currentTime, 0.25);
      }
    }

    if (!this.ctx || this.ctx.state !== 'running' || this._tabHidden) return;
    if (this._bgmMode === 'silent' || this._volBgm <= 0.001) {
      this._bgmNextNoteTime = this.ctx.currentTime + 0.1;
      return;
    }

    const now = this.ctx.currentTime;
    // 長時間停止やタブ切替後のキャッチアップ暴走（音爆弾）を完全防止
    if (this._bgmNextNoteTime < now - 0.18 || this._bgmNextNoteTime > now + 1.0) {
      this._bgmNextNoteTime = now + 0.05;
    }

    let bpm = AUDIO_VFX_CFG.BGM_TITLE_BPM;
    if (this._bgmMode === 'battle') {
      bpm =
        AUDIO_VFX_CFG.BGM_BATTLE_BPM_MIN +
        (AUDIO_VFX_CFG.BGM_BATTLE_BPM_MAX - AUDIO_VFX_CFG.BGM_BATTLE_BPM_MIN) * this._bgmIntensity;
    } else if (this._bgmMode === 'intro') {
      bpm = AUDIO_VFX_CFG.BGM_BATTLE_BPM_MIN;
    } else if (this._bgmMode === 'result') {
      bpm = AUDIO_VFX_CFG.BGM_RESULT_BPM;
    }

    const stepDur = 60 / bpm / 4; // 16分音符
    let guard = 0;
    while (this._bgmNextNoteTime < now + AUDIO_VFX_CFG.BGM_LOOKAHEAD_S && guard < 8) {
      this._scheduleBgmStep(this._bgmStep, this._bgmNextNoteTime, stepDur);
      this._bgmStep = (this._bgmStep + 1) % 64;
      this._bgmNextNoteTime += stepDur;
      guard++;
    }
  }

  _scheduleBgmStep(step, t, stepDur) {
    const mode = this._bgmMode;
    const inten = this._bgmIntensity;

    // 1. オルゴール（Music Box）
    if (mode === 'title') {
      const note = BGM_TITLE_MUSICBOX[step];
      if (note > 0) this._triggerMusicBox(midiToHz(note), t, stepDur * 3.4, AUDIO_VFX_CFG.BGM_MUSICBOX_VOL * 0.95);
    } else if (mode === 'result') {
      if (this._bgmResultDelay <= 0) {
        const note = BGM_RESULT_MUSICBOX[step];
        if (note > 0) this._triggerMusicBox(midiToHz(note), t, stepDur * 4.2, AUDIO_VFX_CFG.BGM_MUSICBOX_VOL * 0.85);
      }
    } else if (mode === 'battle') {
      const note = BGM_BATTLE_MUSICBOX[step];
      if (note > 0) this._triggerMusicBox(midiToHz(note), t, stepDur * 2.5, AUDIO_VFX_CFG.BGM_MUSICBOX_VOL);
    }

    // 2. トイ・ベース（タイトルは控えめ4分寄り、バトルは弾む8分/16分）
    const bassNote = BGM_BASS_PATTERN[step];
    if (bassNote > 0) {
      if (mode === 'title' || mode === 'result') {
        if (step % 4 === 0 && (mode === 'title' || this._bgmResultDelay <= 0)) {
          this._triggerToyBass(midiToHz(bassNote), t, stepDur * 3.0, AUDIO_VFX_CFG.BGM_BASS_VOL * 0.65);
        }
      } else if (mode === 'intro') {
        if (step % 8 === 0) {
          this._triggerToyBass(midiToHz(bassNote), t, stepDur * 2.0, AUDIO_VFX_CFG.BGM_BASS_VOL * 0.55);
        }
      } else if (mode === 'battle') {
        // 終盤はオクターブ上の跳ねベースも少し強める
        const bassVol = AUDIO_VFX_CFG.BGM_BASS_VOL * (0.85 + inten * 0.25);
        this._triggerToyBass(midiToHz(bassNote), t, stepDur * 1.9, bassVol);
      }
    }

    // 3. 木琴（Marimba / Xylophone）：バトル中＆タイトルの後半小節でほんのり彩り
    if (mode === 'battle' && inten >= 0.2) {
      const mNote = BGM_MARIMBA_COUNTER[step];
      if (mNote > 0) {
        const layerBlend = Math.min(1, (inten - 0.15) / 0.35);
        this._triggerMarimba(midiToHz(mNote), t, stepDur * 1.6, AUDIO_VFX_CFG.BGM_MARIMBA_VOL * (0.55 + 0.45 * layerBlend));
      }
    } else if (mode === 'title' && step >= 32) {
      const mNote = BGM_MARIMBA_COUNTER[step];
      if (mNote > 0 && step % 2 === 0) {
        this._triggerMarimba(midiToHz(mNote), t, stepDur * 1.8, AUDIO_VFX_CFG.BGM_MARIMBA_VOL * 0.38);
      }
    }

    // 4. 軽快トイ・パーカッション（ウッドブロック＆ソフトシェイカー）：バトル中盤以降
    if (mode === 'battle' && inten >= 0.42) {
      const pBlend = Math.min(1, (inten - 0.42) / 0.3);
      const pVol = AUDIO_VFX_CFG.BGM_PERC_VOL * (0.45 + 0.55 * pBlend);
      // 拍の頭＆裏に軽いウッドブロック＋シェイカー
      if (step % 4 === 2) {
        this._triggerToyShaker(t, pVol * 0.7);
      } else if (inten >= 0.72 && step % 2 === 1) {
        this._triggerToyShaker(t, pVol * 0.42);
      }
      if (step % 8 === 4) {
        this._triggerWoodblock(t, 820, pVol);
      } else if (inten >= 0.65 && step % 16 === 14) {
        this._triggerWoodblock(t, 1040, pVol * 0.85);
      }
    }

    // 5. クライマックス・キラキラ16分アルペジオ（残り時間少 / マッチポイント）
    if (mode === 'battle' && inten >= 0.76) {
      const sBlend = Math.min(1, (inten - 0.76) / 0.24);
      const sNote = BGM_SPARKLE_ARP[step];
      if (sNote > 0 && (sBlend > 0.5 || step % 2 === 0)) {
        this._triggerMusicBox(midiToHz(sNote), t, stepDur * 1.35, AUDIO_VFX_CFG.BGM_SPARKLE_VOL * (0.5 + 0.5 * sBlend));
      }
    }
  }

  _triggerMusicBox(freq, t, dur, vol) {
    // 澄んだオルゴール音（基音サイン＋繊細な3倍音メタルピン）
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    osc.connect(gain);
    gain.connect(this.musicBus);
    osc.start(t);
    osc.stop(t + dur + 0.02);

    const tine = this.ctx.createOscillator();
    const tGain = this.ctx.createGain();
    tine.type = 'triangle';
    tine.frequency.setValueAtTime(freq * 3.0, t);
    tGain.gain.setValueAtTime(0.0001, t);
    tGain.gain.linearRampToValueAtTime(vol * 0.14, t + 0.003);
    tGain.gain.exponentialRampToValueAtTime(0.0005, t + Math.min(0.07, dur * 0.28));
    tine.connect(tGain);
    tGain.connect(this.musicBus);
    tine.start(t);
    tine.stop(t + Math.min(0.08, dur * 0.3) + 0.01);
  }

  _triggerMarimba(freq, t, dur, vol) {
    // 温かみのある木琴（三角波＋ソフトローパス＋短い共鳴）
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(freq * 3.2, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(400, freq * 1.4), t + dur);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicBus);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  _triggerToyBass(freq, t, dur, vol) {
    // 弾むトイ・ベース（丸いサイン＋控えめなアタック三角波）
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, t);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(620, t);
    filter.frequency.exponentialRampToValueAtTime(220, t + dur);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicBus);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  _triggerWoodblock(t, freq, vol) {
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.86, t + 0.04);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.055);
    osc.connect(gain);
    gain.connect(this.musicBus);
    osc.start(t);
    osc.stop(t + 0.065);
  }

  _triggerToyShaker(t, vol) {
    if (!this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(5200, t);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(vol, t + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.038);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.musicBus);
    src.start(t);
    src.stop(t + 0.045);
  }

  /**
   * 足音シンセ：床材質（wood / rug / plastic / book / mirror）× スタンス（walk / sprint / crouch）× 立体音響
   */
  playFootstep({ material = 'wood', stance = 'walk', position = null, isEnemy = false } = {}) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const stanceGain =
      stance === 'sprint'
        ? AUDIO_VFX_CFG.FOOTSTEP_GAIN_SPRINT
        : stance === 'crouch'
          ? AUDIO_VFX_CFG.FOOTSTEP_GAIN_CROUCH
          : AUDIO_VFX_CFG.FOOTSTEP_GAIN_WALK;
    const baseScale = isEnemy ? AUDIO_VFX_CFG.FOOTSTEP_ENEMY_SCALE : AUDIO_VFX_CFG.FOOTSTEP_SELF_SCALE;
    const vol = this._varyGain(stanceGain * baseScale);

    // 左右足の微細なピッチ交互変化＋±4%ランダム化
    this._stepParity *= -1;
    const parityMult = this._stepParity > 0 ? 1.022 : 0.978;
    const pMult = this._varyPitch(parityMult);

    const dest = this._acquireSfxDest(position, 0.14);

    if (material === 'rug') {
      // ラグ・雲：柔らかい布の「フスッ・ボフッ」（高域カット）
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(480 * pMult, now);
      lp.Q.value = 0.7;
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.001, now);
      nGain.gain.linearRampToValueAtTime(vol * 0.72, now + 0.012);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      noise.connect(lp);
      lp.connect(nGain);
      nGain.connect(dest);
      noise.start(now);
      noise.stop(now + 0.085);

      const thump = this.ctx.createOscillator();
      const tGain = this.ctx.createGain();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(92 * pMult, now);
      thump.frequency.exponentialRampToValueAtTime(52 * pMult, now + 0.055);
      tGain.gain.setValueAtTime(vol * 0.42, now);
      tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      thump.connect(tGain);
      tGain.connect(dest);
      thump.start(now);
      thump.stop(now + 0.068);
    } else if (material === 'plastic') {
      // プラスチックブロック：中空ABSの硬質「コツッ・カッ」
      const body = this.ctx.createOscillator();
      const bGain = this.ctx.createGain();
      body.type = 'triangle';
      body.frequency.setValueAtTime(410 * pMult, now);
      body.frequency.exponentialRampToValueAtTime(195 * pMult, now + 0.042);
      bGain.gain.setValueAtTime(vol * 0.56, now);
      bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.048);
      body.connect(bGain);
      bGain.connect(dest);
      body.start(now);
      body.stop(now + 0.055);

      const click = this.ctx.createBufferSource();
      click.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2450 * pMult, now);
      bp.Q.value = 3.2;
      const cGain = this.ctx.createGain();
      cGain.gain.setValueAtTime(vol * 0.62, now);
      cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.028);
      click.connect(bp);
      bp.connect(cGain);
      cGain.connect(dest);
      click.start(now);
      click.stop(now + 0.036);
    } else if (material === 'book') {
      // 本・ボードゲーム箱・壁：厚紙＆布装丁の乾いた「パタッ・トスッ」
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(840 * pMult, now);
      bp.Q.value = 1.1;
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(vol * 0.66, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.052);
      noise.connect(bp);
      bp.connect(nGain);
      nGain.connect(dest);
      noise.start(now);
      noise.stop(now + 0.06);

      const box = this.ctx.createOscillator();
      const bxGain = this.ctx.createGain();
      box.type = 'sine';
      box.frequency.setValueAtTime(145 * pMult, now);
      box.frequency.exponentialRampToValueAtTime(82 * pMult, now + 0.045);
      bxGain.gain.setValueAtTime(vol * 0.45, now);
      bxGain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
      box.connect(bxGain);
      bxGain.connect(dest);
      box.start(now);
      box.stop(now + 0.058);
    } else if (material === 'mirror') {
      // 鏡：ガラスの澄んだ硬質「チッ・コツッ」
      const ping = this.ctx.createOscillator();
      const pGain = this.ctx.createGain();
      ping.type = 'sine';
      ping.frequency.setValueAtTime(2850 * pMult, now);
      ping.frequency.exponentialRampToValueAtTime(1950 * pMult, now + 0.035);
      pGain.gain.setValueAtTime(vol * 0.38, now);
      pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.042);
      ping.connect(pGain);
      pGain.connect(dest);
      ping.start(now);
      ping.stop(now + 0.048);

      const tap = this.ctx.createBufferSource();
      tap.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.setValueAtTime(3400 * pMult, now);
      hp.Q.value = 3.5;
      const tGain = this.ctx.createGain();
      tGain.gain.setValueAtTime(vol * 0.48, now);
      tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.022);
      tap.connect(hp);
      hp.connect(tGain);
      tGain.connect(dest);
      tap.start(now);
      tap.stop(now + 0.028);
    } else {
      // フローリング・木製積み木（'wood'）：温かみのある木の「コツコツ」
      const wood = this.ctx.createOscillator();
      const wGain = this.ctx.createGain();
      wood.type = 'triangle';
      wood.frequency.setValueAtTime(195 * pMult, now);
      wood.frequency.exponentialRampToValueAtTime(98 * pMult, now + 0.052);
      wGain.gain.setValueAtTime(vol * 0.58, now);
      wGain.gain.exponentialRampToValueAtTime(0.001, now + 0.058);
      wood.connect(wGain);
      wGain.connect(dest);
      wood.start(now);
      wood.stop(now + 0.066);

      const tap = this.ctx.createBufferSource();
      tap.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1080 * pMult, now);
      bp.Q.value = 2.0;
      const tGain = this.ctx.createGain();
      tGain.gain.setValueAtTime(vol * 0.48, now);
      tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
      tap.connect(bp);
      bp.connect(tGain);
      tGain.connect(dest);
      tap.start(now);
      tap.stop(now + 0.04);
    }
  }

  // 8種トイガンの発砲音（3D位置指定時は HRTF 立体音響、ピッチ±4%・音量±10%バリエーション付き）
  playShoot(weaponId, distance = 0, position = null) {
    if (!this.ensure()) return;
    // 3D位置が渡された場合は PannerNode が距離減衰を担当するため二重減衰しない
    const baseVol = position ? 1.0 : Math.max(0.08, 1.0 / (1.0 + distance * 0.08));
    const vol = this._varyGain(baseVol);
    const pMult = this._varyPitch(1.0);
    const now = this.ctx.currentTime;
    const dest = this._acquireSfxDest(position, 0.26);

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();

    if (weaponId === 'sniper') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(520 * pMult, now);
      osc.frequency.exponentialRampToValueAtTime(75 * pMult, now + 0.19);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2800, now);
      filter.frequency.exponentialRampToValueAtTime(340, now + 0.2);
      gain.gain.setValueAtTime(0.45 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    } else if (weaponId === 'smg') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(480 * pMult, now);
      osc.frequency.exponentialRampToValueAtTime(150 * pMult, now + 0.065);
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1400 * pMult, now);
      gain.gain.setValueAtTime(0.28 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    } else if (weaponId === 'pistol') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(620 * pMult, now);
      osc.frequency.exponentialRampToValueAtTime(135 * pMult, now + 0.095);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2600, now);
      gain.gain.setValueAtTime(0.35 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    } else if (weaponId === 'shotgun') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(240 * pMult, now);
      osc.frequency.exponentialRampToValueAtTime(52 * pMult, now + 0.16);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1900, now);
      filter.frequency.exponentialRampToValueAtTime(260, now + 0.17);
      gain.gain.setValueAtTime(0.48 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    } else if (weaponId === 'launcher') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(160 * pMult, now);
      osc.frequency.exponentialRampToValueAtTime(420 * pMult, now + 0.06);
      osc.frequency.exponentialRampToValueAtTime(95 * pMult, now + 0.2);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1500, now);
      gain.gain.setValueAtTime(0.44 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    } else if (weaponId === 'disc') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(880 * pMult, now);
      osc.frequency.exponentialRampToValueAtTime(360 * pMult, now + 0.13);
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(2200 * pMult, now);
      gain.gain.setValueAtTime(0.36 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    } else if (weaponId === 'wave') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(380 * pMult, now);
      osc.frequency.exponentialRampToValueAtTime(190 * pMult, now + 0.11);
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1200 * pMult, now);
      gain.gain.setValueAtTime(0.36 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    } else {
      // AR
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(420 * pMult, now);
      osc.frequency.exponentialRampToValueAtTime(115 * pMult, now + 0.09);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2100, now);
      gain.gain.setValueAtTime(0.32 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    }

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.24);

    // プラスチックの軽い空気ポップ（ノイズバースト）
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const nFilter = this.ctx.createBiquadFilter();
    nFilter.type = 'bandpass';
    nFilter.frequency.setValueAtTime((weaponId === 'sniper' ? 1600 : 2400) * pMult, now);
    nFilter.Q.value = 1.4;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.22 * vol, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + (weaponId === 'sniper' ? 0.12 : 0.045));
    noise.connect(nFilter);
    nFilter.connect(nGain);
    nGain.connect(dest);
    noise.start(now);
    noise.stop(now + 0.14);
  }

  // 跳弾音：反射回数ごとにピッチ上昇＆倍音レイヤー増加（3D位置指定時は HRTF 立体音響）
  playBounce(bounceCount, distance = 0, position = null) {
    if (!this.ensure()) return;
    const level = Math.max(1, Math.min(bounceCount, 5));
    const baseVol = position
      ? 0.85 + level * 0.06
      : Math.max(0.05, (0.72 + level * 0.06) / (1.0 + distance * 0.09));
    const vol = this._varyGain(baseVol);
    const now = this.ctx.currentTime;
    const baseFreq = this._varyPitch(540 * Math.pow(1.24, level));
    const dest = this._acquireSfxDest(position, 0.2);

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.44, now + 0.045);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.88, now + 0.115);

    gain.gain.setValueAtTime(0.26 * vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.125);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.135);

    if (level >= 2) {
      const harm = this.ctx.createOscillator();
      const hGain = this.ctx.createGain();
      harm.type = 'triangle';
      const hFreq = baseFreq * 1.5;
      harm.frequency.setValueAtTime(hFreq, now);
      harm.frequency.exponentialRampToValueAtTime(hFreq * 1.25, now + 0.065);
      hGain.gain.setValueAtTime((level >= 3 ? 0.18 : 0.12) * vol, now);
      hGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      harm.connect(hGain);
      hGain.connect(dest);
      harm.start(now);
      harm.stop(now + 0.14);
    }

    if (level >= 3) {
      const spark = this.ctx.createOscillator();
      const sGain = this.ctx.createGain();
      spark.type = 'sine';
      const sFreq = Math.min(3600, baseFreq * 2.0);
      spark.frequency.setValueAtTime(sFreq, now + 0.015);
      spark.frequency.exponentialRampToValueAtTime(sFreq * 1.18, now + 0.11);
      sGain.gain.setValueAtTime(0.14 * vol, now + 0.015);
      sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      spark.connect(sGain);
      sGain.connect(dest);
      spark.start(now + 0.015);
      spark.stop(now + 0.17);
    }
  }

  // 0反射（直撃）：硬質プラスチックに弾かれる「カチンッ」音（3D対応＆バリエーション）
  playPlasticDeflect(distance = 0, position = null) {
    if (!this.ensure()) return;
    const baseVol = position ? 0.92 : Math.max(0.12, 0.9 / (1.0 + distance * 0.06));
    const vol = this._varyGain(baseVol);
    const pMult = this._varyPitch(1.0);
    const now = this.ctx.currentTime;
    const dest = this._acquireSfxDest(position, 0.09);

    [1850, 3120].forEach((freq, idx) => {
      const f = freq * pMult;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.72, now + 0.045);

      gain.gain.setValueAtTime((idx === 0 ? 0.34 : 0.22) * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.052);

      osc.connect(gain);
      gain.connect(dest);
      osc.start(now);
      osc.stop(now + 0.06);
    });
  }

  // 反射ヒット音（通常 / 2反射以上 / ヘッドショット、バリエーション付き）
  playHit(isHeadshot = false, bounces = 1) {
    if (!this.ensure()) return;
    const now = this.ctx.currentTime;
    const clampedB = Math.max(1, Math.min(bounces, 5));
    const pitch = this._varyPitch(isHeadshot ? 1320 : 680 + clampedB * 115);
    const volScale = this._varyGain(1.0);

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = isHeadshot ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * (isHeadshot ? 1.38 : 0.78), now + 0.095);

    gain.gain.setValueAtTime((isHeadshot ? 0.42 : 0.36) * volScale, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.13);

    if (clampedB >= 2) {
      const over = this.ctx.createOscillator();
      const oGain = this.ctx.createGain();
      over.type = 'sine';
      const f2 = Math.min(3200, pitch * 1.5);
      over.frequency.setValueAtTime(f2, now + 0.012);
      over.frequency.exponentialRampToValueAtTime(f2 * 1.16, now + 0.12);
      oGain.gain.setValueAtTime(0.22 * volScale, now + 0.012);
      oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      over.connect(oGain);
      oGain.connect(this.sfxBus);
      over.start(now + 0.012);
      over.stop(now + 0.16);
    }

    if (isHeadshot) {
      const bell = this.ctx.createOscillator();
      const bGain = this.ctx.createGain();
      bell.type = 'sine';
      bell.frequency.setValueAtTime(this._varyPitch(1980, 0.02), now + 0.025);
      bell.frequency.exponentialRampToValueAtTime(2480, now + 0.13);
      bGain.gain.setValueAtTime(0.26 * volScale, now + 0.025);
      bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      bell.connect(bGain);
      bGain.connect(this.sfxBus);
      bell.start(now + 0.025);
      bell.stop(now + 0.19);
    }
  }

  // キル確定音：ダッキングされない sfxPriorityBus へ出力し、BGM・SFXを0.4s下げて際立たせる
  playKillConfirm(bounces = 1, isHeadshot = false) {
    if (!this.ensure()) return;
    this.triggerKillDuck();
    const now = this.ctx.currentTime;
    const notes = isHeadshot
      ? [784, 1175, 1568, 2093]
      : bounces >= 2
        ? [659, 988, 1319, 1760]
        : [587, 880, 1175];

    notes.forEach((freq, idx) => {
      const t = now + idx * 0.042;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = idx === notes.length - 1 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.03, t + 0.14);

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(idx === notes.length - 1 ? 0.30 : 0.25, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, t + (idx === notes.length - 1 ? 0.30 : 0.15));

      osc.connect(gain);
      gain.connect(this.sfxPriorityBus);
      osc.start(t);
      osc.stop(t + 0.32);
    });
  }

  // 低HP時のローパス＆心音更新（毎フレーム呼び出し、回復/死亡/ポーズ時は自動で通常復帰）
  updateLowHpAudio(dt, active, intensity = 0) {
    this._lowHpActive = Boolean(active);
    this._lowHpIntensity = Math.max(0, Math.min(1, intensity));

    if (!this.ctx || !this.lowpass) return;
    const now = this.ctx.currentTime;
    const targetHz = this._lowHpActive
      ? AUDIO_VFX_CFG.LOWPASS_LOW_HP_MAX_HZ -
        (AUDIO_VFX_CFG.LOWPASS_LOW_HP_MAX_HZ - AUDIO_VFX_CFG.LOWPASS_LOW_HP_MIN_HZ) * this._lowHpIntensity
      : AUDIO_VFX_CFG.LOWPASS_NORMAL_HZ;
    this.lowpass.frequency.setTargetAtTime(targetHz, now, 0.12);

    if (!this._lowHpActive) {
      this._heartbeatTimer = 0;
      return;
    }

    this._heartbeatTimer -= dt;
    if (this._heartbeatTimer <= 0) {
      this._playHeartbeatPulse(this._lowHpIntensity);
      this._heartbeatTimer =
        AUDIO_VFX_CFG.HEARTBEAT_INTERVAL_MAX -
        (AUDIO_VFX_CFG.HEARTBEAT_INTERVAL_MAX - AUDIO_VFX_CFG.HEARTBEAT_INTERVAL_MIN) * this._lowHpIntensity;
    }
  }

  resetLowHpAudio() {
    this._lowHpActive = false;
    this._lowHpIntensity = 0;
    this._heartbeatTimer = 0;
    if (this.ctx && this.lowpass) {
      this.lowpass.frequency.setTargetAtTime(AUDIO_VFX_CFG.LOWPASS_NORMAL_HZ, this.ctx.currentTime, 0.05);
    }
  }

  _playHeartbeatPulse(intensity = 0.5) {
    if (!this.ctx || !this.sfxPriorityBus || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const vol = AUDIO_VFX_CFG.HEARTBEAT_VOL * (0.55 + intensity * 0.45);

    const beats = [
      { offset: 0, startHz: 78, endHz: 42, amp: vol, dur: 0.13 },
      { offset: 0.16, startHz: 64, endHz: 36, amp: vol * 0.72, dur: 0.14 },
    ];
    for (const b of beats) {
      const t = now + b.offset;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(b.startHz, t);
      osc.frequency.exponentialRampToValueAtTime(b.endHz, t + b.dur);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(b.amp, t + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.001, t + b.dur);
      osc.connect(gain);
      gain.connect(this.sfxPriorityBus);
      osc.start(t);
      osc.stop(t + b.dur + 0.02);
    }
  }

  // 撃破時：プラスチックフィギュアが弾け飛ぶカランコロン音（ダッキング連動＆3D対応）
  playShatter(position = null, triggerDuck = false) {
    if (!this.ensure()) return;
    if (triggerDuck) this.triggerKillDuck();
    const now = this.ctx.currentTime;
    const pMult = this._varyPitch(1.0);
    const volScale = this._varyGain(1.0);
    const dest = position ? this._acquireSfxDest(position, 0.3) : this.sfxPriorityBus;

    const freqs = [980, 1420, 760, 1780, 620];
    freqs.forEach((f, i) => {
      const t = now + i * 0.032;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f * pMult, t);
      osc.frequency.exponentialRampToValueAtTime(f * pMult * 0.65, t + 0.07);
      gain.gain.setValueAtTime(0.24 * volScale, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
      osc.connect(gain);
      gain.connect(dest);
      osc.start(t);
      osc.stop(t + 0.09);
    });
  }

  // マグネットブーツ重力反転音（3D対応＆バリエーション）
  playGravityShift(position = null) {
    if (!this.ensure()) return;
    const now = this.ctx.currentTime;
    const pMult = this._varyPitch(1.0);
    const vol = this._varyGain(0.32);
    const dest = this._acquireSfxDest(position, 0.34);

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190 * pMult, now);
    osc.frequency.exponentialRampToValueAtTime(680 * pMult, now + 0.16);
    osc.frequency.exponentialRampToValueAtTime(340 * pMult, now + 0.28);

    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.32);
  }

  // マグネット着地音（3D対応＆バリエーション）
  playMagnetLand(position = null) {
    if (!this.ensure()) return;
    const now = this.ctx.currentTime;
    const pMult = this._varyPitch(1.0);
    const vol = this._varyGain(0.28);
    const dest = this._acquireSfxDest(position, 0.14);

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(260 * pMult, now);
    osc.frequency.exponentialRampToValueAtTime(95 * pMult, now + 0.08);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  // ペイントボールが割れてペンキがベチャッと付着するスプラッシュ音（3D対応＆バリエーション）
  playPaintSplat(distance = 0, position = null) {
    if (!this.ensure()) return;
    const baseVol = position ? 0.92 : Math.max(0.14, 0.92 / (1.0 + distance * 0.07));
    const vol = this._varyGain(baseVol);
    const pMult = this._varyPitch(1.0);
    const now = this.ctx.currentTime;
    const dest = this._acquireSfxDest(position, 0.18);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1650 * pMult, now);
    filter.frequency.exponentialRampToValueAtTime(420 * pMult, now + 0.13);
    filter.Q.value = 1.8;

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.42 * vol, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(dest);
    noise.start(now);
    noise.stop(now + 0.15);

    const osc = this.ctx.createOscillator();
    const oGain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(320 * pMult, now);
    osc.frequency.exponentialRampToValueAtTime(740 * pMult, now + 0.045);
    osc.frequency.exponentialRampToValueAtTime(210 * pMult, now + 0.11);
    oGain.gain.setValueAtTime(0.26 * vol, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    osc.connect(oGain);
    oGain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  // 弾よけ高速ステップ／ドッジの風切りスライド音（3D対応＆バリエーション）
  playDodge(distance = 0, position = null) {
    if (!this.ensure()) return;
    const baseVol = position ? 0.88 : Math.max(0.1, 0.85 / (1.0 + distance * 0.08));
    const vol = this._varyGain(baseVol);
    const pMult = this._varyPitch(1.0);
    const now = this.ctx.currentTime;
    const dest = this._acquireSfxDest(position, 0.26);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(650 * pMult, now);
    filter.frequency.exponentialRampToValueAtTime(2400 * pMult, now + 0.09);
    filter.frequency.exponentialRampToValueAtTime(520 * pMult, now + 0.22);
    filter.Q.value = 1.6;

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.32 * vol, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.23);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(dest);
    noise.start(now);
    noise.stop(now + 0.24);

    const osc = this.ctx.createOscillator();
    const oGain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280 * pMult, now);
    osc.frequency.exponentialRampToValueAtTime(620 * pMult, now + 0.11);
    osc.frequency.exponentialRampToValueAtTime(220 * pMult, now + 0.2);
    oGain.gain.setValueAtTime(0.18 * vol, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);

    osc.connect(oGain);
    oGain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  // リスポーン登場時のソフビ「ポンッ♪」ポップ音（3D対応＆バリエーション）
  playSpawnPop(distance = 0, position = null) {
    if (!this.ensure()) return;
    const baseVol = position ? 0.88 : Math.max(0.12, 0.88 / (1.0 + distance * 0.06));
    const vol = this._varyGain(baseVol);
    const pMult = this._varyPitch(1.0);
    const now = this.ctx.currentTime;
    const dest = this._acquireSfxDest(position, 0.28);

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(210 * pMult, now);
    osc.frequency.exponentialRampToValueAtTime(640 * pMult, now + 0.075);
    osc.frequency.exponentialRampToValueAtTime(520 * pMult, now + 0.14);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.32 * vol, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(now);
    osc.stop(now + 0.19);

    const chime = this.ctx.createOscillator();
    const cGain = this.ctx.createGain();
    chime.type = 'triangle';
    chime.frequency.setValueAtTime(880 * pMult, now + 0.055);
    chime.frequency.exponentialRampToValueAtTime(1180 * pMult, now + 0.14);

    cGain.gain.setValueAtTime(0.001, now + 0.055);
    cGain.gain.linearRampToValueAtTime(0.18 * vol, now + 0.07);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    chime.connect(cGain);
    cGain.connect(dest);
    chime.start(now + 0.055);
    chime.stop(now + 0.26);
  }

  // ==================== UI バス音群（低HPローパス・ダッキング影響なし） ====================

  playUiHover() {
    if (!this.ctx || !this.uiBus || this.ctx.state !== 'running') return;
    const nowMs = performance.now();
    if (nowMs - this._lastHoverMs < AUDIO_VFX_CFG.UI_HOVER_DEBOUNCE_MS) return;
    this._lastHoverMs = nowMs;

    const now = this.ctx.currentTime;
    const pMult = this._varyPitch(1.0);
    const vol = this._varyGain(AUDIO_VFX_CFG.UI_HOVER_VOL);

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(980 * pMult, now);
    osc.frequency.exponentialRampToValueAtTime(1280 * pMult, now + 0.022);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.028);

    osc.connect(gain);
    gain.connect(this.uiBus);
    osc.start(now);
    osc.stop(now + 0.032);
  }

  // UIクリック音（'confirm' | 'back' | 'toggle'）
  playUiClick(kind = 'confirm') {
    if (!this.ensure()) return;
    const now = this.ctx.currentTime;
    const pMult = this._varyPitch(1.0, 0.025);
    const vol = this._varyGain(AUDIO_VFX_CFG.UI_CLICK_VOL, 0.06);

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    if (kind === 'back') {
      osc.frequency.setValueAtTime(520 * pMult, now);
      osc.frequency.exponentialRampToValueAtTime(340 * pMult, now + 0.065);
    } else if (kind === 'toggle') {
      osc.frequency.setValueAtTime(640 * pMult, now);
      osc.frequency.exponentialRampToValueAtTime(920 * pMult, now + 0.048);
    } else {
      osc.frequency.setValueAtTime(600 * pMult, now);
      osc.frequency.exponentialRampToValueAtTime(1040 * pMult, now + 0.055);
    }

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

    osc.connect(gain);
    gain.connect(this.uiBus);
    osc.start(now);
    osc.stop(now + 0.082);

    if (kind === 'confirm') {
      const sub = this.ctx.createOscillator();
      const sGain = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(1320 * pMult, now + 0.03);
      sub.frequency.exponentialRampToValueAtTime(1560 * pMult, now + 0.08);
      sGain.gain.setValueAtTime(0.001, now + 0.03);
      sGain.gain.linearRampToValueAtTime(vol * 0.65, now + 0.038);
      sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      sub.connect(sGain);
      sGain.connect(this.uiBus);
      sub.start(now + 0.03);
      sub.stop(now + 0.105);
    }
  }

  // ロードアウト：武器カードがトレイに「カチッ」とはまる物理音（3本揃うと完了チャイム）
  playLoadoutSnap(slotIndex = 0, isComplete = false) {
    if (!this.ensure()) return;
    const now = this.ctx.currentTime;
    const vol = AUDIO_VFX_CFG.UI_SNAP_VOL;
    const pitchBase = [660, 784, 988][Math.max(0, Math.min(2, slotIndex))];

    const clickOsc = this.ctx.createOscillator();
    const clickGain = this.ctx.createGain();
    clickOsc.type = 'triangle';
    clickOsc.frequency.setValueAtTime(1520, now);
    clickOsc.frequency.exponentialRampToValueAtTime(420, now + 0.035);
    clickGain.gain.setValueAtTime(vol, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.042);
    clickOsc.connect(clickGain);
    clickGain.connect(this.uiBus);
    clickOsc.start(now);
    clickOsc.stop(now + 0.048);

    const tone = this.ctx.createOscillator();
    const tGain = this.ctx.createGain();
    tone.type = 'sine';
    tone.frequency.setValueAtTime(pitchBase, now + 0.018);
    tone.frequency.exponentialRampToValueAtTime(pitchBase * 1.12, now + 0.095);
    tGain.gain.setValueAtTime(0.001, now + 0.018);
    tGain.gain.linearRampToValueAtTime(vol * 0.72, now + 0.026);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    tone.connect(tGain);
    tGain.connect(this.uiBus);
    tone.start(now + 0.018);
    tone.stop(now + 0.13);

    if (isComplete) {
      const done = this.ctx.createOscillator();
      const dGain = this.ctx.createGain();
      done.type = 'sine';
      done.frequency.setValueAtTime(1319, now + 0.07);
      done.frequency.exponentialRampToValueAtTime(1568, now + 0.19);
      dGain.gain.setValueAtTime(0.001, now + 0.07);
      dGain.gain.linearRampToValueAtTime(vol * 0.78, now + 0.082);
      dGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      done.connect(dGain);
      dGain.connect(this.uiBus);
      done.start(now + 0.07);
      done.stop(now + 0.25);
    }
  }

  // クールダウン完了音（重力ブーツ / 弾よけが使用可能になった瞬間）
  playCooldownReady(kind = 'gravity') {
    if (!this.ensure()) return;
    const now = this.ctx.currentTime;
    const vol = AUDIO_VFX_CFG.UI_READY_VOL;
    const notes = kind === 'gravity' ? [880, 1319] : [740, 1109];

    notes.forEach((freq, idx) => {
      const t = now + idx * 0.045;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(vol * (idx === 0 ? 0.72 : 1.0), t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
      osc.connect(gain);
      gain.connect(this.uiBus);
      osc.start(t);
      osc.stop(t + 0.14);
    });
  }

  // 試合開始カウントダウン音（step: 3 | 2 | 1 | 0[GO!]）
  playCountdownTick(step = 3) {
    if (!this.ensure()) return;
    const now = this.ctx.currentTime;

    if (step === 0) {
      const chord = [523.25, 659.25, 783.99, 1046.5];
      chord.forEach((freq, idx) => {
        const t = now + idx * 0.022;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = idx === chord.length - 1 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.02, t + 0.28);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(AUDIO_VFX_CFG.UI_GO_VOL * 0.55, t + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
        osc.connect(gain);
        gain.connect(this.uiBus);
        osc.start(t);
        osc.stop(t + 0.36);
      });
      return;
    }

    const freqMap = { 3: 523.25, 2: 587.33, 1: 659.25 };
    const base = freqMap[step] || 523.25;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 0.96, now + 0.14);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(AUDIO_VFX_CFG.UI_COUNTDOWN_VOL, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    osc.connect(gain);
    gain.connect(this.uiBus);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  // リザルト画面ジングル（勝利：明るい上昇アルペジオ / 敗北：おもちゃ風下降）
  playResultFanfare(won = true) {
    if (!this.ensure()) return;
    const now = this.ctx.currentTime;
    const notes = won
      ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
      : [493.88, 440.0, 392.0, 329.63];

    notes.forEach((freq, idx) => {
      const t = now + idx * (won ? 0.075 : 0.11);
      const isLast = idx === notes.length - 1;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = isLast ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(won ? 0.22 : 0.18, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, t + (isLast ? 0.45 : 0.18));
      osc.connect(gain);
      gain.connect(this.uiBus);
      osc.start(t);
      osc.stop(t + (isLast ? 0.48 : 0.2));
    });
  }
}

export const sound = new SoundEngine();
