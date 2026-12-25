import * as THREE from 'three';

/**
 * 一人称カメラ・ビューモデル・ヒットストップ用の調整定数
 * ここを調整するだけでゲーム全体の手触り（重さ・弾力・揺れ・停止感）をチューニング可能
 */
export const JUICE_CFG = {
  // トラウマ式カメラシェイク
  SHAKE: {
    DECAY_PER_SEC: 1.6,
    NOISE_FREQ: 19.0,          // ノイズ進行速度（高いほど細かく震える）
    MAX_PITCH_RAD: 0.052,      // 最大ピッチ揺れ（約 3.0°）
    MAX_YAW_RAD: 0.044,        // 最大ヨー揺れ（約 2.5°）
    MAX_ROLL_RAD: 0.068,       // 最大ロール揺れ（約 3.9°）
    SCOPE_MULT: 0.30,          // スコープ中の揺れ倍率（30%）
    REDUCED_MOTION_MULT: 0.35, // prefers-reduced-motion 時の倍率
  },

  // 各イベントのトラウマ加算量（0〜1）
  TRAUMA: {
    DAMAGED: 0.35,             // 自分が被弾
    KILL: 0.25,                // 自分がキル
    NEARBY_IMPACT: 0.08,       // 近くに着弾
    NEARBY_RADIUS: 8.0,        // 近くに着弾とみなす距離
    GRAVITY_LAND: 0.15,        // 重力着地 / 高い落下からの着地
    KILLED: 0.60,              // 自分が撃破された
    SHOOT_HEAVY: 0.045,        // 重武器（SR / SHOTGUN / LAUNCHER）射撃時の極微キック
  },

  // ヒットストップ（時間停止）
  HITSTOP: {
    HIT_MS: 45,                // 1反射命中
    MULTI_BOUNCE_MS: 70,       // 2反射以上の命中
    KILL_MS: 110,              // キル確定
    RECOVER_SEC: 0.15,         // timeScale を 1.0 へ戻す時間
    MIN_SCALE: 0.02,           // 停止中の最小 timeScale
  },

  // カメラ演出
  CAMERA: {
    BASE_FOV: 72,
    SPRINT_FOV_ADD: 4.0,
    DODGE_FOV_ADD: 9.5,
    GRAVITY_FOV_PULL: -6.0,    // 重力切替開始時の一瞬の引き込み
    GRAVITY_FOV_PULL_SEC: 0.14,
    FOV_SPRING_K: 170,
    FOV_SPRING_D: 22,

    STRAFE_ROLL_MAX_RAD: THREE.MathUtils.degToRad(1.2), // ストレイフ最大 1.2°
    DODGE_ROLL_MAX_RAD: 0.19,
    ROLL_SPRING_K: 160,
    ROLL_SPRING_D: 21,

    LAND_DIP_MAX: 0.08,        // 着地時カメラ沈み込み最大（単位 u）
    LAND_DIP_SPRING_K: 195,
    LAND_DIP_SPRING_D: 21,

    GRAVITY_SHIFT_DURATION: 0.46, // 重力回転の総時間
    GRAVITY_OVERSHOOT: 0.036,     // 回転終了前のわずかなオーバーシュート量
  },

  // 一人称ビューモデル（手持ちの銃）演出
  VIEWMODEL: {
    POS_SPRING_K: 210,
    POS_SPRING_D: 23,
    ROT_SPRING_K: 205,
    ROT_SPRING_D: 21,

    SWAY_MAX_RAD: THREE.MathUtils.degToRad(2.5), // マウス遅れ最大 2.5°
    SWAY_POS_MAX: 0.024,
    SWAY_SENS: 1.55,

    WALK_BOB_FREQ: 9.8,
    WALK_BOB_AMP_X: 0.011,
    WALK_BOB_AMP_Y: 0.010,
    SPRINT_BOB_FREQ: 13.8,
    SPRINT_BOB_AMP_X: 0.022,
    SPRINT_BOB_AMP_Y: 0.019,

    SPRINT_POS_OFFSET: [-0.042, -0.054, 0.022],
    SPRINT_ROT_OFFSET: [-0.25, 0.34, 0.15],
    SPRINT_FIRE_SUPPRESS_SEC: 0.24,

    CROUCH_POS_OFFSET: [-0.042, -0.022, 0.012],
    CROUCH_ROT_OFFSET: [0.02, 0.04, 0.095],

    LAND_POS_Y_MULT: -0.068,
    LAND_ROT_X_MULT: -0.18,

    SWITCH_LOWER_SEC: 0.12,    // 武器切替：旧武器を下げる時間
    SWITCH_RAISE_SEC: 0.16,    // 武器切替：新武器を持ち上げる時間（合計 0.28秒）
    SWITCH_DROP_Y: -0.26,
    SWITCH_DROP_ROT_X: -0.68,
    SWITCH_DROP_ROT_Z: 0.18,
    SWITCH_OVERSHOOT_VEL_Y: 0.65,
    SWITCH_OVERSHOOT_ROT_X: 0.95,

    ADS_SPEED: 14.5,           // ADS 中央寄せの速さ
    ADS_SCOPE_THRESHOLD: 0.88, // スコープオーバーレイ切替の閾値
    ADS_CENTER_POS: [0.0, -0.155, -0.34], // SR ズーム時に銃を画面中央へ寄せる目標位置
  },

  // 武器別リコイル特性（バネインパルス係数）
  WEAPON_RECOIL: {
    ar:       { kickZ: 0.95, kickY: 0.16, rotX: 2.35, rotYaw: 0.55, rotRoll: 0.75, camPitch: 0.28, trauma: 0.0 },
    smg:      { kickZ: 0.72, kickY: 0.12, rotX: 1.85, rotYaw: 0.85, rotRoll: 0.95, camPitch: 0.22, trauma: 0.0 },
    sniper:   { kickZ: 2.25, kickY: 0.38, rotX: 5.20, rotYaw: 0.45, rotRoll: 1.15, camPitch: 0.42, trauma: 0.055 },
    pistol:   { kickZ: 1.05, kickY: 0.24, rotX: 3.10, rotYaw: 0.40, rotRoll: 0.65, camPitch: 0.28, trauma: 0.0 },
    shotgun:  { kickZ: 2.35, kickY: 0.36, rotX: 5.40, rotYaw: 0.75, rotRoll: 1.35, camPitch: 0.38, trauma: 0.065 },
    launcher: { kickZ: 1.95, kickY: 0.42, rotX: 4.60, rotYaw: 0.50, rotRoll: 1.05, camPitch: 0.34, trauma: 0.05 },
    disc:     { kickZ: 0.90, kickY: 0.14, rotX: 2.10, rotYaw: 0.65, rotRoll: 1.15, camPitch: 0.24, trauma: 0.0 },
    wave:     { kickZ: 1.10, kickY: 0.18, rotX: 2.50, rotYaw: 0.95, rotRoll: 0.90, camPitch: 0.26, trauma: 0.0 },
  },
};

const SPRING_MAX_SUBSTEP = 1 / 120;

let _reducedMotionMedia = null;
export function prefersReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  if (!_reducedMotionMedia) {
    _reducedMotionMedia = window.matchMedia('(prefers-reduced-motion: reduce)');
  }
  return Boolean(_reducedMotionMedia.matches);
}

/**
 * 臨界減衰に近いバネ（スカラー版）
 * フレームレート非依存かつ低FPSでも発散しないサブステップ半陰的オイラー積分
 */
export class Spring {
  constructor(initial = 0, stiffness = 180, damping = 22) {
    this.value = initial;
    this.target = initial;
    this.velocity = 0;
    this.stiffness = stiffness;
    this.damping = damping;
  }

  setTarget(t) {
    this.target = t;
  }

  impulse(v) {
    this.velocity += v;
  }

  snap(v) {
    this.value = v;
    this.target = v;
    this.velocity = 0;
  }

  reset(v = 0) {
    this.snap(v);
  }

  update(dt) {
    if (dt <= 0) return this.value;
    let remaining = Math.min(dt, 0.1);
    const k = this.stiffness;
    const d = this.damping;
    while (remaining > 1e-6) {
      const step = remaining > SPRING_MAX_SUBSTEP ? SPRING_MAX_SUBSTEP : remaining;
      const force = (this.target - this.value) * k - this.velocity * d;
      this.velocity += force * step;
      this.value += this.velocity * step;
      remaining -= step;
    }
    return this.value;
  }
}

/**
 * 臨界減衰に近いバネ（Vector3版・毎フレーム new しない）
 */
export class Spring3 {
  constructor(stiffness = 200, damping = 22) {
    this.value = new THREE.Vector3();
    this.target = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.stiffness = stiffness;
    this.damping = damping;
  }

  setTarget(x, y, z) {
    this.target.set(x, y, z);
  }

  impulse(vx, vy, vz) {
    this.velocity.x += vx;
    this.velocity.y += vy;
    this.velocity.z += vz;
  }

  snap(x, y, z) {
    this.value.set(x, y, z);
    this.target.set(x, y, z);
    this.velocity.set(0, 0, 0);
  }

  reset() {
    this.snap(0, 0, 0);
  }

  update(dt) {
    if (dt <= 0) return this.value;
    let remaining = Math.min(dt, 0.1);
    const k = this.stiffness;
    const d = this.damping;
    const v = this.value;
    const t = this.target;
    const vel = this.velocity;
    while (remaining > 1e-6) {
      const step = remaining > SPRING_MAX_SUBSTEP ? SPRING_MAX_SUBSTEP : remaining;
      vel.x += ((t.x - v.x) * k - vel.x * d) * step;
      vel.y += ((t.y - v.y) * k - vel.y * d) * step;
      vel.z += ((t.z - v.z) * k - vel.z * d) * step;
      v.x += vel.x * step;
      v.y += vel.y * step;
      v.z += vel.z * step;
      remaining -= step;
    }
    return this.value;
  }
}

// ===== 滑らかな1D値ノイズ（簡易Perlin風・五次エルミート補間） =====
function hash1D(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return (x - Math.floor(x)) * 2.0 - 1.0;
}

function smoothNoise1D(x) {
  const i = Math.floor(x);
  const f = x - i;
  // 五次フェード曲線 6f^5 - 15f^4 + 10f^3（C2連続でガクつきゼロ）
  const u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return hash1D(i) * (1.0 - u) + hash1D(i + 1) * u;
}

function fbm1D(x, seed) {
  const s = x + seed;
  return smoothNoise1D(s) * 0.72 + smoothNoise1D(s * 2.13 + 17.3) * 0.28;
}

/**
 * トラウマ式カメラシェイク（回転のみ・酔い防止）
 */
export class CameraShake {
  constructor() {
    this.trauma = 0;
    this.time = 0;
    this._seedPitch = 13.7;
    this._seedYaw = 71.3;
    this._seedRoll = 149.1;
  }

  addTrauma(amount) {
    if (!Number.isFinite(amount) || amount <= 0) return;
    this.trauma = Math.min(1.0, this.trauma + amount);
  }

  reset() {
    this.trauma = 0;
  }

  update(dt) {
    if (dt <= 0) return;
    this.time += dt * JUICE_CFG.SHAKE.NOISE_FREQ;
    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - JUICE_CFG.SHAKE.DECAY_PER_SEC * dt);
    }
  }

  /**
   * 現在の回転オフセット（pitch, yaw, roll）を out（Vector3）へ書き込む
   */
  getRotationOffset(out, { scoping = false, intensity = 1.0 } = {}) {
    if (this.trauma <= 0.0001 || intensity <= 0.0001) {
      return out.set(0, 0, 0);
    }
    const reducedMult = prefersReducedMotion() ? JUICE_CFG.SHAKE.REDUCED_MOTION_MULT : 1.0;
    const scopeMult = scoping ? JUICE_CFG.SHAKE.SCOPE_MULT : 1.0;
    const shake = this.trauma * this.trauma * Math.max(0, Math.min(1, intensity)) * scopeMult * reducedMult;

    out.set(
      fbm1D(this.time, this._seedPitch) * JUICE_CFG.SHAKE.MAX_PITCH_RAD * shake,
      fbm1D(this.time, this._seedYaw) * JUICE_CFG.SHAKE.MAX_YAW_RAD * shake,
      fbm1D(this.time, this._seedRoll) * JUICE_CFG.SHAKE.MAX_ROLL_RAD * shake
    );
    return out;
  }
}

/**
 * ヒットストップ（時間停止＆滑らか復帰）マネージャ
 */
export class HitStop {
  constructor() {
    this.holdRemaining = 0;
    this.recoverRemaining = 0;
    this.recoverDuration = JUICE_CFG.HITSTOP.RECOVER_SEC;
    this.timeScale = 1.0;
  }

  trigger(holdMs, recoverSec = JUICE_CFG.HITSTOP.RECOVER_SEC) {
    if (prefersReducedMotion()) {
      holdMs *= 0.45;
    }
    const holdSec = Math.max(0, holdMs / 1000);
    // より強い（長い）ヒットストップを優先し、短い連打で上書きされないようにする
    if (holdSec >= this.holdRemaining) {
      this.holdRemaining = holdSec;
      this.recoverDuration = Math.max(0.01, recoverSec);
      this.recoverRemaining = this.recoverDuration;
      this.timeScale = JUICE_CFG.HITSTOP.MIN_SCALE;
    }
  }

  reset() {
    this.holdRemaining = 0;
    this.recoverRemaining = 0;
    this.timeScale = 1.0;
  }

  update(realDt) {
    if (realDt <= 0) return 0;
    if (this.holdRemaining > 0) {
      this.holdRemaining -= realDt;
      if (this.holdRemaining < 0) {
        // 余剰分を復帰フェーズへ持ち越してフレームズレをなくす
        const overflow = -this.holdRemaining;
        this.holdRemaining = 0;
        this.recoverRemaining = Math.max(0, this.recoverRemaining - overflow);
      } else {
        this.timeScale = JUICE_CFG.HITSTOP.MIN_SCALE;
        return realDt * this.timeScale;
      }
    }

    if (this.recoverRemaining > 0) {
      this.recoverRemaining = Math.max(0, this.recoverRemaining - realDt);
      const t = 1 - this.recoverRemaining / this.recoverDuration;
      // easeOutQuad で心地よく通常速度へ復帰
      const eased = 1 - (1 - t) * (1 - t);
      this.timeScale = JUICE_CFG.HITSTOP.MIN_SCALE + (1.0 - JUICE_CFG.HITSTOP.MIN_SCALE) * eased;
      return realDt * this.timeScale;
    }

    this.timeScale = 1.0;
    return realDt;
  }
}

/**
 * 重力切替用のイージング曲線：
 * 最初の軽い「ため」→ easeInOutCubic 風の加速回転 → 終盤のわずかなオーバーシュート → 1.0 収束
 */
export function evalGravityShiftEase(t, overshoot = JUICE_CFG.CAMERA.GRAVITY_OVERSHOOT) {
  const x = Math.max(0, Math.min(1, t));
  if (x <= 0) return 0;
  if (x >= 1) return 1;

  // 0〜0.84: わずかなため（-0.015付近）から加速し 1 + overshoot へ到達
  // 0.84〜1.0: オーバーシュートから滑らかに 1.0 へ着地
  const peakT = 0.82;
  if (x < peakT) {
    const u = x / peakT;
    // easeInOutCubic に微小な初動ためを加える
    const cubic = u < 0.5
      ? 4 * u * u * u
      : 1 - Math.pow(-2 * u + 2, 3) * 0.5;
    const antic = -Math.sin(Math.min(1, u * 4.5) * Math.PI) * 0.014 * (1 - u);
    return cubic * (1 + overshoot) + antic;
  }
  const v = (x - peakT) / (1 - peakT);
  // 余弦補間でオーバーシュートから 1.0 へ柔らかく戻る
  const settle = 0.5 * (1 + Math.cos(Math.PI * v));
  return 1 + overshoot * settle;
}
