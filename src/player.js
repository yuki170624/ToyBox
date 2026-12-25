import * as THREE from 'three';
import { PLAYER_CFG, WEAPONS, DEFAULT_LOADOUT, LOADOUT_SIZE, getWeaponById } from './constants.js';
import {
  moveWithCollisions,
  canStandUp,
  snapToCardinalNormal,
  getWorldNormal,
  detectStandingMaterial,
} from './physics.js';
import { buildToyGunMesh, computeWeaponShotDirections } from './weapons.js';
import { sound, AUDIO_VFX_CFG } from './audio.js';
import { keybinds } from './keybinds.js';
import {
  JUICE_CFG,
  Spring,
  Spring3,
  CameraShake,
  evalGravityShiftEase,
  prefersReducedMotion,
} from './juice.js';

const _ray = new THREE.Raycaster();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _v5 = new THREE.Vector3();
const _v6 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();
const _q4 = new THREE.Quaternion();
const _q5 = new THREE.Quaternion();
const _shakeRot = new THREE.Vector3();
const _axisX = new THREE.Vector3(1, 0, 0);
const _axisY = new THREE.Vector3(0, 1, 0);
const _axisZ = new THREE.Vector3(0, 0, 1);

export const GUIDE_VFX_CFG = {
  DASH_DENSITY: 1.55,      // 1ユニットあたりの点線サイクル数
  FLOW_SPEED: 3.6,         // 点線が流れるスピード
  FADE_START: 0.48,        // 末端フェード開始位置（0〜1）
  LINE_OPACITY: 0.72,
  RING_INNER: 0.085,
  RING_OUTER: 0.14,
  RING_OPACITY: 0.78,
  RING_PULSE_SPEED: 6.5,
  RING_PULSE_AMP: 0.1,
};

/**
 * クォータニオンから最短回転の軸・角度（rad）を抽出する（new なし）
 */
function extractShortestAxisAngle(q, axisOut) {
  _q5.copy(q).normalize();
  if (_q5.w < 0) {
    _q5.set(-_q5.x, -_q5.y, -_q5.z, -_q5.w);
  }
  const w = THREE.MathUtils.clamp(_q5.w, -1, 1);
  const angle = 2 * Math.acos(w);
  const s = Math.sqrt(Math.max(0, 1 - w * w));
  if (s < 1e-5 || angle < 1e-5) {
    axisOut.set(0, 0, 1);
    return 0;
  }
  axisOut.set(_q5.x / s, _q5.y / s, _q5.z / s).normalize();
  return angle;
}

/**
 * 任意重力（床・天井・4方壁）対応の一人称プレイヤーコントローラー
 * - ため→加速回転→わずかなオーバーシュート＆視線連続性保持の重力回転
 * - バネ駆動の一人称ビューモデル（スウェイ・ボブ・スプリント・武器別リコイル・着地沈み・2フェーズ切替・ADS移行）
 * - トラウマ式カメラシェイク・ストレイフロール・着地カメラ沈み込み・FOVバネ
 */
export class PlayerController {
  constructor(camera, scene, domElement) {
    this.camera = camera;
    this.scene = scene;
    this.domElement = domElement;

    this.footPos = new THREE.Vector3(-12, 0.05, -16);
    this.velocity = new THREE.Vector3();
    this.up = new THREE.Vector3(0, 1, 0);          // 現在の物理アップベクトル（6軸）
    this.visualUp = new THREE.Vector3(0, 1, 0);

    // 基準姿勢クォータニオン（ワールド (0,1,0) -> up への滑らか回転）
    this.basisQuat = new THREE.Quaternion();
    this.targetBasisQuat = new THREE.Quaternion();

    // 重力切替トランジション（ため→回転→オーバーシュート＆視線方向保持）
    this._gravActive = false;
    this._gravElapsed = 0;
    this._gravDuration = JUICE_CFG.CAMERA.GRAVITY_SHIFT_DURATION;
    this._gravStartBasis = new THREE.Quaternion();
    this._gravBasisAxis = new THREE.Vector3(0, 0, 1);
    this._gravBasisAngle = 0;
    this._gravCamOffsetAxis = new THREE.Vector3(0, 0, 1);
    this._gravCamOffsetAngle = 0;
    this._gravFovPullTimer = 0;
    this._pendingGravityLand = false;

    this.yaw = 0;
    this.pitch = 0;
    this._lookDeltaYaw = 0;
    this._lookDeltaPitch = 0;

    this.crouching = false;
    this.crouchAmount = 0;
    this.grounded = true;
    this.wasGrounded = true;
    this.airTime = 0;
    this.sprinting = false;

    this.hp = PLAYER_CFG.MAX_HP;
    this.alive = true;

    this.gravityCooldown = 0;
    this.dodgeCooldown = 0;
    this.dodgeTimer = 0;
    this.dodgeDirWorld = new THREE.Vector3();
    this.dodgeDirX = 0;
    this.dodgeDirZ = 0;
    this._dodgeSideToggle = 1;
    this.weaponIndex = 0;
    this.loadoutIds = [...DEFAULT_LOADOUT];
    this.fireCooldown = 0;
    this.adsWanted = false;
    this.adsBlend = 0;
    this.isScoping = false;
    this.mouseDown = false;
    this.semiFired = false;

    this.localVelF = 0;
    this.localVelR = 0;
    this._footstepTimer = 0.08;

    // 入力状態
    this.keys = new Set();
    this.isLocked = false;
    this.enabled = false;

    // カメラ＆ビューモデル用ゲームフィール（バネ・シェイク）
    this.shake = new CameraShake();
    this.camRollSpring = new Spring(0, JUICE_CFG.CAMERA.ROLL_SPRING_K, JUICE_CFG.CAMERA.ROLL_SPRING_D);
    this.camFovSpring = new Spring(
      JUICE_CFG.CAMERA.BASE_FOV,
      JUICE_CFG.CAMERA.FOV_SPRING_K,
      JUICE_CFG.CAMERA.FOV_SPRING_D
    );
    this.camDipSpring = new Spring(0, JUICE_CFG.CAMERA.LAND_DIP_SPRING_K, JUICE_CFG.CAMERA.LAND_DIP_SPRING_D);

    this.vmPosSpring = new Spring3(JUICE_CFG.VIEWMODEL.POS_SPRING_K, JUICE_CFG.VIEWMODEL.POS_SPRING_D);
    this.vmRotSpring = new Spring3(JUICE_CFG.VIEWMODEL.ROT_SPRING_K, JUICE_CFG.VIEWMODEL.ROT_SPRING_D);
    this._vmBobPhase = 0;
    this._sprintFireSuppress = 0;
    this._swayVelYaw = 0;
    this._swayVelPitch = 0;

    // 2フェーズ武器切替アニメーション
    this._switchState = 'idle'; // 'idle' | 'lower' | 'raise'
    this._switchTimer = 0;
    this._displayedWeaponId = this.getWeapon().id;

    // 一人称ビューモデル（全8種をIDマップで保持し、選んだ3本をスロット切替で表示）
    this.vmRoot = new THREE.Group();
    this.camera.add(this.vmRoot);
    this.vmById = new Map();
    this.vmBasePosById = new Map();
    this.vmMeshes = WEAPONS.map((w) => {
      const m = buildToyGunMesh(w.id);
      const basePos = new THREE.Vector3();
      // 武器形状ごとに画面を塞がない自然な構え位置を設定
      if (w.id === 'sniper') {
        basePos.set(0.3, -0.27, -0.62);
        m.scale.setScalar(0.82);
      } else if (w.id === 'launcher') {
        basePos.set(0.31, -0.27, -0.52);
        m.scale.setScalar(0.8);
      } else if (w.id === 'disc' || w.id === 'wave') {
        basePos.set(0.28, -0.25, -0.48);
        m.scale.setScalar(0.85);
      } else {
        basePos.set(0.27, -0.23, -0.46);
        m.scale.setScalar(0.9);
      }
      m.position.copy(basePos);
      m.visible = false;
      this.vmRoot.add(m);
      this.vmById.set(w.id, m);
      this.vmBasePosById.set(w.id, basePos);
      return m;
    });
    this._syncVisibleViewModel();

    // 流れる点線＋末端フェード＋反射点リング付き 1反射予測ガイド
    this._guideTime = 0;
    this._guideGeo = new THREE.BufferGeometry();
    this._guideGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0, 0, -1]), 3));
    this._guideGeo.setAttribute('aDist', new THREE.BufferAttribute(new Float32Array([0, 1]), 1));
    this._guideGeo.setAttribute('aFrac', new THREE.BufferAttribute(new Float32Array([0, 1]), 1));
    this._guideMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color(0x72e8b7) },
        uTime: { value: 0 },
        uDashDensity: { value: GUIDE_VFX_CFG.DASH_DENSITY },
        uFlowSpeed: { value: GUIDE_VFX_CFG.FLOW_SPEED },
        uFadeStart: { value: GUIDE_VFX_CFG.FADE_START },
        uOpacity: { value: GUIDE_VFX_CFG.LINE_OPACITY },
      },
      vertexShader: `
        attribute float aDist;
        attribute float aFrac;
        varying float vDist;
        varying float vFrac;
        void main() {
          vDist = aDist;
          vFrac = aFrac;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uTime;
        uniform float uDashDensity;
        uniform float uFlowSpeed;
        uniform float uFadeStart;
        uniform float uOpacity;
        varying float vDist;
        varying float vFrac;
        void main() {
          float cyc = fract(vDist * uDashDensity - uTime * uFlowSpeed);
          float dash = smoothstep(0.06, 0.18, cyc) * (1.0 - smoothstep(0.58, 0.70, cyc));
          float startFade = smoothstep(0.0, 0.035, vFrac);
          float endFade = 1.0 - smoothstep(uFadeStart, 1.0, vFrac);
          float alpha = dash * startFade * endFade * uOpacity;
          if (alpha < 0.02) discard;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
    });
    this.bounceGuideLine = new THREE.Line(this._guideGeo, this._guideMat);
    this.bounceGuideLine.visible = false;
    this.bounceGuideLine.frustumCulled = false;
    this.scene.add(this.bounceGuideLine);

    this._guideRingGeo = new THREE.RingGeometry(GUIDE_VFX_CFG.RING_INNER, GUIDE_VFX_CFG.RING_OUTER, 28);
    this._guideRingMat = new THREE.MeshBasicMaterial({
      color: 0x72e8b7,
      transparent: true,
      opacity: GUIDE_VFX_CFG.RING_OPACITY,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.bounceGuideRing = new THREE.Mesh(this._guideRingGeo, this._guideRingMat);
    this.bounceGuideRing.visible = false;
    this.bounceGuideRing.frustumCulled = false;
    this.scene.add(this.bounceGuideRing);

    this._onShootCallback = null;
    this._onGravityCallback = null;
    this._onDodgeCallback = null;
    this._onLandCallback = null;
    this._onWeaponChangeCallback = null;
    this._onPointerLockChange = null;

    this._bindEvents();
  }

  setCallbacks({ onShoot, onGravity, onDodge, onLand, onWeaponChange, onPointerLockChange }) {
    this._onShootCallback = onShoot;
    this._onGravityCallback = onGravity;
    this._onDodgeCallback = onDodge;
    this._onLandCallback = onLand;
    this._onWeaponChangeCallback = onWeaponChange;
    this._onPointerLockChange = onPointerLockChange;
  }

  addTrauma(amount) {
    this.shake.addTrauma(amount);
  }

  resetJuice() {
    this.shake.reset();
    this.camRollSpring.reset(0);
    this.camDipSpring.reset(0);
    this.camFovSpring.reset(JUICE_CFG.CAMERA.BASE_FOV);
    this.vmPosSpring.reset();
    this.vmRotSpring.reset();
    this._vmBobPhase = 0;
    this._sprintFireSuppress = 0;
    this._swayVelYaw = 0;
    this._swayVelPitch = 0;
    this._lookDeltaYaw = 0;
    this._lookDeltaPitch = 0;
    this._gravActive = false;
    this._gravElapsed = 0;
    this._gravFovPullTimer = 0;
    this._pendingGravityLand = false;
    this._switchState = 'idle';
    this._switchTimer = 0;
    this._displayedWeaponId = this.getWeapon().id;
    this.adsWanted = false;
    this.adsBlend = 0;
    this.isScoping = false;
    this.vmRoot.visible = true;
    this._syncVisibleViewModel();
    this.vmRoot.position.set(0, 0, 0);
    this.vmRoot.rotation.set(0, 0, 0);
    if (this.bounceGuideLine) this.bounceGuideLine.visible = false;
    if (this.bounceGuideRing) this.bounceGuideRing.visible = false;
    if (Math.abs(this.camera.fov - JUICE_CFG.CAMERA.BASE_FOV) > 0.01) {
      this.camera.fov = JUICE_CFG.CAMERA.BASE_FOV;
      this.camera.updateProjectionMatrix();
    }
  }

  reset(spawn) {
    this.footPos.copy(spawn.position);
    this.velocity.set(0, 0, 0);
    this.up.copy(spawn.up || _axisY);
    this.visualUp.copy(this.up);
    this.targetBasisQuat.setFromUnitVectors(_axisY, this.up);
    this.basisQuat.copy(this.targetBasisQuat);
    this.yaw = spawn.yaw || 0;
    this.pitch = 0;
    this.crouching = false;
    this.crouchAmount = 0;
    this.grounded = true;
    this.wasGrounded = true;
    this.airTime = 0;
    this.sprinting = false;
    this.hp = PLAYER_CFG.MAX_HP;
    this.alive = true;
    this.gravityCooldown = 0;
    this.dodgeCooldown = 0;
    this.dodgeTimer = 0;
    this.dodgeDirX = 0;
    this.dodgeDirZ = 0;
    this.localVelF = 0;
    this.localVelR = 0;
    this._footstepTimer = 0.08;
    this.fireCooldown = 0;
    this._pendingGravityTrigger = false;
    this._pendingDodge = false;
    this._pendingJump = false;
    this._justJumped = false;
    this.setScoping(false);
    this.resetJuice();
    this.syncCamera(1.0, 1.0);
  }

  requestPointerLock() {
    if (this.domElement && this.domElement.requestPointerLock) {
      try {
        const res = this.domElement.requestPointerLock();
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      } catch {
        // ignore in embedded / non-lockable contexts
      }
    }
  }

  exitPointerLock() {
    if (document.pointerLockElement && document.exitPointerLock) {
      document.exitPointerLock();
    }
  }

  _handleBoundPress(code, event) {
    if (code === keybinds.get('weapon1')) { this.selectWeapon(0); return true; }
    if (code === keybinds.get('weapon2')) { this.selectWeapon(1); return true; }
    if (code === keybinds.get('weapon3')) { this.selectWeapon(2); return true; }
    if (code === keybinds.get('gravity')) {
      if (this.isLocked && event) event.preventDefault();
      this._pendingGravityTrigger = true;
      return true;
    }
    if (code === keybinds.get('dodge')) {
      if (this.isLocked && event) event.preventDefault();
      this._pendingDodge = true;
      return true;
    }
    if (code === keybinds.get('jump')) {
      if (this.isLocked && event) event.preventDefault();
      this._pendingJump = true;
      return true;
    }
    if (code === keybinds.get('crouch') || code === keybinds.get('sprint')) {
      if (this.isLocked && event) event.preventDefault();
      return true;
    }
    return false;
  }

  _bindEvents() {
    document.addEventListener('pointerlockchange', () => {
      this.isLocked = document.pointerLockElement === this.domElement;
      if (!this.isLocked) {
        this.mouseDown = false;
        this.setScoping(false);
        this.keys.clear();
      }
      if (this._onPointerLockChange) this._onPointerLockChange(this.isLocked);
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.enabled || !this.isLocked || !this.alive) return;
      const baseSens = 0.0021 * keybinds.getSensitivity();
      const sens = this.isScoping ? baseSens * keybinds.getAdsSensitivity() : baseSens;
      const dyaw = -e.movementX * sens;
      const dpitch = -e.movementY * sens;
      this.yaw += dyaw;
      this.pitch = THREE.MathUtils.clamp(this.pitch + dpitch, -1.48, 1.48);
      this._lookDeltaYaw += dyaw;
      this._lookDeltaPitch += dpitch;
    });

    window.addEventListener('keydown', (e) => {
      if (!this.enabled) return;
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;

      this.keys.add(e.code);
      this._handleBoundPress(e.code, e);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('mousedown', (e) => {
      if (!this.enabled || !this.isLocked || !this.alive) return;
      if (e.button === 0) {
        this.mouseDown = true;
        this.semiFired = false;
        return;
      }
      const mCode = `Mouse${e.button}`;
      this.keys.add(mCode);
      const handled = this._handleBoundPress(mCode, e);
      if (!handled && e.button === 2) {
        if (this.getWeapon().zoomFov) {
          this.setScoping(true);
        }
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this.mouseDown = false;
        this.semiFired = false;
      } else {
        this.keys.delete(`Mouse${e.button}`);
        if (e.button === 2) {
          this.setScoping(false);
        }
      }
    });

    window.addEventListener('contextmenu', (e) => {
      if (this.enabled && this.isLocked) e.preventDefault();
    });

    window.addEventListener('wheel', (e) => {
      if (!this.enabled || !this.isLocked || !this.alive) return;
      const dir = Math.sign(e.deltaY);
      if (dir !== 0 && this.loadoutIds.length > 0) {
        const next = (this.weaponIndex + dir + this.loadoutIds.length) % this.loadoutIds.length;
        this.selectWeapon(next);
      }
    }, { passive: true });
  }

  setLoadout(weaponIds) {
    const valid = Array.isArray(weaponIds)
      ? weaponIds.filter((id) => WEAPONS.some((w) => w.id === id)).slice(0, LOADOUT_SIZE)
      : [];
    this.loadoutIds = valid.length === LOADOUT_SIZE ? valid : [...DEFAULT_LOADOUT];
    this.weaponIndex = 0;
    this.setScoping(false);
    this._switchState = 'idle';
    this._switchTimer = 0;
    this._displayedWeaponId = this.getWeapon().id;
    this.adsWanted = false;
    this.adsBlend = 0;
    this.isScoping = false;
    this.vmRoot.visible = true;
    this._syncVisibleViewModel();
  }

  _syncVisibleViewModel() {
    const activeId = this._displayedWeaponId || this.getWeapon().id;
    this.vmById.forEach((mesh, id) => {
      mesh.visible = id === activeId;
      const basePos = this.vmBasePosById.get(id);
      if (basePos && id !== activeId) {
        mesh.position.copy(basePos);
      }
    });
  }

  getWeapon() {
    const id = this.loadoutIds[this.weaponIndex] || this.loadoutIds[0] || DEFAULT_LOADOUT[0];
    return getWeaponById(id);
  }

  selectWeapon(slotIdx) {
    if (slotIdx < 0 || slotIdx >= this.loadoutIds.length) return;
    if (this.weaponIndex === slotIdx) return;
    this.weaponIndex = slotIdx;
    this.setScoping(false);

    // 2フェーズ切替開始：旧武器を下へ回転しながら下げる → 折返しで新武器を持ち上げる
    if (this._switchState !== 'lower') {
      this._switchState = 'lower';
      this._switchTimer = 0;
    }
    if (this._onWeaponChangeCallback) this._onWeaponChangeCallback(slotIdx);
  }

  /**
   * 一人称トイガンのクリアタンク内のペンキ色を自分のパステルカラーに同期
   */
  setInkColor(colorHex) {
    this.vmMeshes.forEach((m) => {
      const mat = m.userData?.tankLiquidMat;
      if (mat) {
        mat.color.setHex(colorHex);
        mat.emissive.setHex(colorHex);
        mat.needsUpdate = true;
      }
    });
    if (this._guideMat?.uniforms?.uColor) {
      this._guideMat.uniforms.uColor.value.setHex(colorHex);
    }
    if (this._guideRingMat) {
      this._guideRingMat.color.setHex(colorHex);
    }
  }

  /**
   * 一人称ビューモデルの銃口ワールド座標を取得（マズルフラッシュ＆霧用）
   */
  getMuzzleWorldPosition(out = new THREE.Vector3()) {
    if (this.isScoping || !this.vmRoot.visible) {
      // スコープ中は視界を塞がないようカメラ直下前方を返す
      this.camera.getWorldDirection(_v5);
      out.copy(this.camera.position)
        .addScaledVector(_v5, 0.72)
        .addScaledVector(this.visualUp, -0.18);
      return out;
    }
    const mesh = this.vmById.get(this._displayedWeaponId || this.getWeapon().id);
    if (mesh && mesh.userData?.muzzleOffset) {
      this.camera.updateMatrixWorld(true);
      out.copy(mesh.userData.muzzleOffset);
      return mesh.localToWorld(out);
    }
    this.camera.getWorldDirection(_v5);
    return out.copy(this.camera.position).addScaledVector(_v5, 0.65);
  }

  setScoping(active) {
    const canZoom = Boolean(this.getWeapon().zoomFov);
    const want = Boolean(active) && canZoom && this.alive;
    this.adsWanted = want;
    if (!want) {
      this.isScoping = false;
      this.vmRoot.visible = true;
      if (!canZoom || !this.alive) {
        this.adsBlend = 0;
      }
    }
  }

  /**
   * 現在の重力基準平面における前・右ベクトルを返す
   */
  getHorizontalBasis(forwardOut = new THREE.Vector3(), rightOut = new THREE.Vector3()) {
    const yawQ = _q1.setFromAxisAngle(_axisY, this.yaw);
    const rot = _q2.copy(this.targetBasisQuat).multiply(yawQ);
    forwardOut.set(0, 0, -1).applyQuaternion(rot).normalize();
    rightOut.set(1, 0, 0).applyQuaternion(rot).normalize();
    return { forward: forwardOut, right: rightOut };
  }

  /**
   * キャラクターモデルのワールドクォータニオン（重力姿勢＋Yaw）
   */
  getBodyQuaternion(out = new THREE.Quaternion()) {
    const yawQ = _q1.setFromAxisAngle(_axisY, this.yaw);
    return out.copy(this.basisQuat).multiply(yawQ);
  }

  /**
   * 現在のカメラ姿勢（シェイク・弾よけロールを除く純粋な視線姿勢）を計算する
   */
  _computePureCameraQuat(out) {
    const qYaw = _q1.setFromAxisAngle(_axisY, this.yaw);
    const qPitch = _q2.setFromAxisAngle(_axisX, this.pitch);
    out.copy(this.targetBasisQuat).multiply(qYaw).multiply(qPitch);
    if (this._gravActive && this._gravCamOffsetAngle > 1e-5) {
      const overshoot = prefersReducedMotion() ? 0 : JUICE_CFG.CAMERA.GRAVITY_OVERSHOOT;
      const eased = evalGravityShiftEase(this._gravElapsed / this._gravDuration, overshoot);
      const remain = 1.0 - eased;
      _q3.setFromAxisAngle(this._gravCamOffsetAxis, this._gravCamOffsetAngle * remain);
      out.multiply(_q3);
    }
    return out;
  }

  /**
   * Qキーによる重力方向切替（現在の視線先にある重力可能面の法線を新Upにする）
   */
  tryShiftGravity(arenaMeshes) {
    if (this.gravityCooldown > 0 || !this.alive) return false;

    const dir = _v3;
    this.camera.getWorldDirection(dir);
    _ray.set(this.camera.position, dir);
    _ray.near = 0.2;
    _ray.far = PLAYER_CFG.GRAVITY_MAX_RANGE;

    const hits = _ray.intersectObjects(arenaMeshes, false);
    if (hits.length === 0) return false;

    const hit = hits[0];
    if (!hit.object.userData?.gravityAllowed) return false;

    const rawNormal = getWorldNormal(hit, _v4);
    if (rawNormal.dot(dir) > 0) rawNormal.negate();
    const newUp = snapToCardinalNormal(rawNormal, _v5);

    // すでに同じ重力方向なら発動しない
    if (newUp.dot(this.up) > 0.9) return false;

    // 切替前の純粋なカメラ姿勢（視線＋ロール）と視線方向を保存
    const prevPureCamQ = _q4.copy(this._computePureCameraQuat(_q4));
    const prevLook = _v6.set(0, 0, -1).applyQuaternion(prevPureCamQ).normalize();

    const prevHeight = this.crouching ? PLAYER_CFG.CROUCH_HEIGHT : PLAYER_CFG.STAND_HEIGHT;
    const bodyCenter = _v1.copy(this.footPos).addScaledVector(this.up, prevHeight * 0.5);

    // 最短回転クォータニオンで targetBasisQuat を更新
    // 180度真逆反転（床↔天井）の場合は現在の水平前方向を軸にロール反転すると視線が安定する
    const deltaQ = _q1;
    if (this.up.dot(newUp) < -0.99) {
      const horizFwd = _v2.copy(prevLook).addScaledVector(this.up, -prevLook.dot(this.up));
      if (horizFwd.lengthSq() < 1e-4) {
        this.getHorizontalBasis(horizFwd, _v3);
      } else {
        horizFwd.normalize();
      }
      deltaQ.setFromAxisAngle(horizFwd, Math.PI);
    } else {
      deltaQ.setFromUnitVectors(this.up, newUp);
    }
    const nextTargetBasis = _q2.copy(deltaQ).multiply(this.targetBasisQuat).normalize();

    // 開始時の basisQuat を記録
    this._gravStartBasis.copy(this.basisQuat);

    this.up.copy(newUp);
    this.targetBasisQuat.copy(nextTargetBasis);

    // 新しい footPos をボディ中心から再配置（壁にめり込まないよう安全化）
    this.footPos.copy(bodyCenter).addScaledVector(this.up, -prevHeight * 0.5);

    // 新基準におけるローカル視線から yaw / pitch を厳密に引き継ぐ（回転前後で視線方向を完全保持）
    const invBasis = _q3.copy(nextTargetBasis).invert();
    const localLook = _v2.copy(prevLook).applyQuaternion(invBasis).normalize();
    this.yaw = Math.atan2(-localLook.x, -localLook.z);
    this.pitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(localLook.y, -0.985, 0.985)), -1.45, 1.45);

    // 新基準での目標カメラ姿勢 Q_new と旧姿勢 Q_prev の差分（本質的に視線軸まわりのロール回転）を抽出
    const qNewYaw = _q1.setFromAxisAngle(_axisY, this.yaw);
    const qNewPitch = _q3.setFromAxisAngle(_axisX, this.pitch);
    const newPureCamQ = _q5.copy(nextTargetBasis).multiply(qNewYaw).multiply(qNewPitch).normalize();
    const camOffsetQ = _q3.copy(newPureCamQ).invert().multiply(prevPureCamQ).normalize();

    this._gravCamOffsetAngle = extractShortestAxisAngle(camOffsetQ, this._gravCamOffsetAxis);

    // 三人称 basisQuat 用の開始→終了差分も抽出
    const basisDeltaQ = _q1.copy(this._gravStartBasis).invert().multiply(this.targetBasisQuat).normalize();
    this._gravBasisAngle = extractShortestAxisAngle(basisDeltaQ, this._gravBasisAxis);

    this._gravActive = true;
    this._gravElapsed = 0;
    this._gravDuration = prefersReducedMotion()
      ? JUICE_CFG.CAMERA.GRAVITY_SHIFT_DURATION * 0.72
      : JUICE_CFG.CAMERA.GRAVITY_SHIFT_DURATION;
    this._gravFovPullTimer = JUICE_CFG.CAMERA.GRAVITY_FOV_PULL_SEC;
    this._pendingGravityLand = true;

    // 銃にも重力切替時の軽い慣性インパルスを与える
    this.vmPosSpring.impulse(0, 0.22, 0.14);
    this.vmRotSpring.impulse(-0.45, 0, -Math.sign(this._gravCamOffsetAxis.z || 1) * 0.55);

    // 新しい床へ向けてわずかに初速を与え、気持ちよく吸い付く感覚に
    this.velocity.multiplyScalar(0.35);
    this.velocity.addScaledVector(newUp, -4.5);
    this.grounded = false;
    this.gravityCooldown = PLAYER_CFG.GRAVITY_COOLDOWN;

    sound.playGravityShift();
    if (this._onGravityCallback) this._onGravityCallback(newUp, hit.point);
    return true;
  }

  /**
   * カメラ姿勢・シェイク・着地沈み・ロール・FOV を更新する
   * @param {number} dt 演出用デルタタイム（ヒットストップ適用済み）
   * @param {number} realDt 実時間デルタタイム（カメラシェイク振動用）
   */
  syncCamera(dt, realDt = dt) {
    const camDt = Math.max(0, dt);
    const shakeDt = Math.max(0, realDt);

    // 1. 重力切替クォータニオン（ため → 加速回転 → わずかなオーバーシュート → 1.0）
    let gravRemain = 0;
    if (this._gravActive) {
      if (camDt >= 1.0) {
        this._gravActive = false;
        this._gravElapsed = this._gravDuration;
        this.basisQuat.copy(this.targetBasisQuat);
      } else {
        this._gravElapsed += camDt;
        const progress = Math.min(1, this._gravElapsed / this._gravDuration);
        const overshoot = prefersReducedMotion() ? 0 : JUICE_CFG.CAMERA.GRAVITY_OVERSHOOT;
        const eased = evalGravityShiftEase(progress, overshoot);
        gravRemain = 1.0 - eased;

        // 三人称・visualUp 用の basisQuat を軸角補間（オーバーシュート対応）
        _q1.setFromAxisAngle(this._gravBasisAxis, this._gravBasisAngle * eased);
        this.basisQuat.copy(this._gravStartBasis).multiply(_q1).normalize();

        if (progress >= 1) {
          this._gravActive = false;
          this.basisQuat.copy(this.targetBasisQuat);
          gravRemain = 0;
        }
      }
    } else {
      this.basisQuat.copy(this.targetBasisQuat);
    }
    this.visualUp.copy(_axisY).applyQuaternion(this.basisQuat).normalize();

    // 2. カメラ位置（しゃがみ・弾よけ高さ ＋ 重力軸に沿った着地沈み込みバネ）
    const dodgeRatio = Math.min(1, this.dodgeTimer / 0.26);
    const lowBlend = Math.max(this.crouchAmount, dodgeRatio * 0.78);
    const eyeH = THREE.MathUtils.lerp(PLAYER_CFG.STAND_EYE, PLAYER_CFG.CROUCH_EYE, lowBlend);

    this.camDipSpring.setTarget(0);
    const camDip = THREE.MathUtils.clamp(
      this.camDipSpring.update(camDt),
      -JUICE_CFG.CAMERA.LAND_DIP_MAX,
      JUICE_CFG.CAMERA.LAND_DIP_MAX * 0.4
    );
    // 重力方向（this.up）に沿って沈み込むため、壁・天井でも正しい方向へ沈む
    this.camera.position.copy(this.footPos).addScaledVector(this.up, eyeH + camDip);

    // 3. ストレイフ傾き（最大 1.2°）＋ 弾よけロールをバネで合成
    const reducedMult = prefersReducedMotion() ? 0.35 : 1.0;
    const strafeNorm = THREE.MathUtils.clamp(this.localVelR / PLAYER_CFG.SPRINT_SPEED, -1, 1);
    const strafeRoll = (this.isScoping || !this.alive)
      ? 0
      : -strafeNorm * JUICE_CFG.CAMERA.STRAFE_ROLL_MAX_RAD * reducedMult;
    const dodgeRoll = (dodgeRatio > 0 && this.alive)
      ? -this.dodgeDirX * JUICE_CFG.CAMERA.DODGE_ROLL_MAX_RAD * dodgeRatio
      : 0;
    this.camRollSpring.setTarget(strafeRoll + dodgeRoll);
    const camRoll = this.camRollSpring.update(camDt);

    // 4. トラウマ式カメラシェイク（回転のみ・設定スライダー 0〜100% ＆ スコープ30%対応）
    this.shake.update(shakeDt);
    this.shake.getRotationOffset(_shakeRot, {
      scoping: this.isScoping,
      intensity: keybinds.getCameraShake(),
    });

    // 5. 最終カメラ姿勢：
    //    targetBasisQuat * qYaw * qPitch * qGravCamOffset(remain) * qRoll * qShake
    const qYaw = _q1.setFromAxisAngle(_axisY, this.yaw);
    const qPitch = _q2.setFromAxisAngle(_axisX, this.pitch);
    this.camera.quaternion.copy(this.targetBasisQuat).multiply(qYaw).multiply(qPitch);

    if (this._gravActive && this._gravCamOffsetAngle > 1e-5) {
      _q3.setFromAxisAngle(this._gravCamOffsetAxis, this._gravCamOffsetAngle * gravRemain);
      this.camera.quaternion.multiply(_q3);
    }

    if (Math.abs(camRoll) > 1e-5) {
      _q3.setFromAxisAngle(_axisZ, camRoll);
      this.camera.quaternion.multiply(_q3);
    }

    if (_shakeRot.lengthSq() > 1e-10) {
      _q3.setFromAxisAngle(_axisY, _shakeRot.y);
      _q4.setFromAxisAngle(_axisX, _shakeRot.x);
      _q5.setFromAxisAngle(_axisZ, _shakeRot.z);
      this.camera.quaternion.multiply(_q3).multiply(_q4).multiply(_q5);
    }

    // 6. FOV バネ（スコープ・走り +4・弾よけ +9.5・重力切替開始時の一瞬 -6）
    if (this._gravFovPullTimer > 0) {
      this._gravFovPullTimer = Math.max(0, this._gravFovPullTimer - camDt);
    }
    const wCfg = this.getWeapon();
    const scopeFov = wCfg.zoomFov || 26;
    let targetFov = JUICE_CFG.CAMERA.BASE_FOV;
    if (this.alive && this.adsWanted && wCfg.zoomFov) {
      targetFov = THREE.MathUtils.lerp(JUICE_CFG.CAMERA.BASE_FOV, scopeFov, this.adsBlend);
    } else if (this.alive) {
      const sprintBonus = this.sprinting ? JUICE_CFG.CAMERA.SPRINT_FOV_ADD : 0;
      const dodgeBonus = dodgeRatio * JUICE_CFG.CAMERA.DODGE_FOV_ADD;
      // 弾よけと走りの二重加算を抑えつつ弾よけ +9.5 を優先維持
      targetFov += Math.max(sprintBonus, dodgeBonus);
      if (this._gravFovPullTimer > 0) {
        const pullRatio = this._gravFovPullTimer / JUICE_CFG.CAMERA.GRAVITY_FOV_PULL_SEC;
        targetFov += JUICE_CFG.CAMERA.GRAVITY_FOV_PULL * pullRatio * reducedMult;
      }
    }

    this.camFovSpring.setTarget(targetFov);
    const nextFov = camDt >= 1.0 ? targetFov : this.camFovSpring.update(camDt);
    if (camDt >= 1.0) this.camFovSpring.snap(targetFov);

    if (Math.abs(this.camera.fov - nextFov) > 0.02) {
      this.camera.fov = THREE.MathUtils.clamp(nextFov, 18, 108);
      this.camera.updateProjectionMatrix();
    }
  }

  /**
   * 死亡中・演出のみのフレーム更新（撃破時のカメラシェイク等を滑らかに継続）
   */
  updateVisualsOnly(visualDt, realDt = visualDt) {
    if (this.bounceGuideLine) this.bounceGuideLine.visible = false;
    if (this.bounceGuideRing) this.bounceGuideRing.visible = false;
    this.syncCamera(visualDt, realDt);
  }

  update(dt, colliders, arenaMeshes, visualDt = dt, realDt = dt, stageId = 'dreamland') {
    const activeW = this.getWeapon();
    if (this.gravityCooldown > 0) {
      // TOY PISTOL 固有能力 MAGNET QUICK 等：重力クール回復倍率
      this.gravityCooldown = Math.max(0, this.gravityCooldown - dt * (activeW.gravityCdMult || 1.0));
    }
    if (this.dodgeCooldown > 0) {
      // TOY SMG 固有能力 SPEED RUNNER 等：弾よけクール回復倍率
      this.dodgeCooldown = Math.max(0, this.dodgeCooldown - dt * (activeW.dodgeCdMult || 1.0));
    }
    if (this.dodgeTimer > 0) {
      this.dodgeTimer = Math.max(0, this.dodgeTimer - dt);
    }
    if (this.fireCooldown > 0) {
      this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    }

    if (!this.enabled || !this.alive) {
      if (this.bounceGuideLine) this.bounceGuideLine.visible = false;
      if (this.bounceGuideRing) this.bounceGuideRing.visible = false;
      if (this.enabled && !this.alive) {
        this.syncCamera(visualDt, realDt);
      }
      return;
    }

    // 矢印キーによる補助エイム回転（タッチパッドや非ロック環境でも精密照準可能）
    const keyTurnSpeed = this.isScoping ? 0.85 : 1.75;
    if (this.keys.has('ArrowLeft')) {
      const d = keyTurnSpeed * dt;
      this.yaw += d;
      this._lookDeltaYaw += d;
    }
    if (this.keys.has('ArrowRight')) {
      const d = -keyTurnSpeed * dt;
      this.yaw += d;
      this._lookDeltaYaw += d;
    }
    if (this.keys.has('ArrowUp')) {
      const d = keyTurnSpeed * 0.8 * dt;
      this.pitch = THREE.MathUtils.clamp(this.pitch + d, -1.48, 1.48);
      this._lookDeltaPitch += d;
    }
    if (this.keys.has('ArrowDown')) {
      const d = -keyTurnSpeed * 0.8 * dt;
      this.pitch = THREE.MathUtils.clamp(this.pitch + d, -1.48, 1.48);
      this._lookDeltaPitch += d;
    }

    // Qキー重力変更処理
    if (this._pendingGravityTrigger) {
      this._pendingGravityTrigger = false;
      this.tryShiftGravity(arenaMeshes);
    }

    // しゃがみ処理（カスタムキー対応）
    const crouchCode = keybinds.get('crouch');
    const wantsCrouch = this.keys.has(crouchCode) || (crouchCode === 'ControlLeft' && this.keys.has('ControlRight'));
    if (wantsCrouch) {
      this.crouching = true;
    } else if (this.crouching) {
      if (canStandUp(this.footPos, this.up, PLAYER_CFG.RADIUS, colliders)) {
        this.crouching = false;
      }
    }
    this.crouchAmount = THREE.MathUtils.lerp(this.crouchAmount, this.crouching ? 1 : 0, 1 - Math.exp(-13 * dt));

    // 移動入力（カスタムキー対応）
    const { forward, right } = this.getHorizontalBasis(_v1, _v2);
    let moveF = 0;
    let moveR = 0;
    if (this.keys.has(keybinds.get('moveForward'))) moveF += 1;
    if (this.keys.has(keybinds.get('moveBackward'))) moveF -= 1;
    if (this.keys.has(keybinds.get('moveRight'))) moveR += 1;
    if (this.keys.has(keybinds.get('moveLeft'))) moveR -= 1;

    const wishDir = _v3.set(0, 0, 0)
      .addScaledVector(forward, moveF)
      .addScaledVector(right, moveR);
    if (wishDir.lengthSq() > 0.001) wishDir.normalize();

    // E / Alt キーによる高速「弾よけステップ（DODGE DASH）」発動
    if (this._pendingDodge) {
      this._pendingDodge = false;
      if (this.dodgeCooldown <= 0 && this.dodgeTimer <= 0) {
        let dx = moveR;
        let dz = moveF;
        if (dx === 0 && dz === 0) {
          // 入力なしなら左右へ軽快にサイドステップ
          dx = this._dodgeSideToggle;
          this._dodgeSideToggle *= -1;
        }
        const len = Math.hypot(dx, dz) || 1;
        this.dodgeDirX = dx / len;
        this.dodgeDirZ = dz / len;
        this.dodgeDirWorld
          .set(0, 0, 0)
          .addScaledVector(forward, this.dodgeDirZ)
          .addScaledVector(right, this.dodgeDirX)
          .normalize();

        this.dodgeTimer = 0.26;
        this.dodgeCooldown = 1.4;
        this.setScoping(false);
        this.vmPosSpring.impulse(-this.dodgeDirX * 0.26, -0.14, 0.08);
        this.vmRotSpring.impulse(-0.18, 0, this.dodgeDirX * 0.65);
        sound.playDodge(0);
        if (this._onDodgeCallback) this._onDodgeCallback(this.footPos, this.up);
      }
    }

    const wCfg = this.getWeapon();
    const sprintCode = keybinds.get('sprint');
    const wantsSprint = this.keys.has(sprintCode) || (sprintCode === 'ShiftLeft' && this.keys.has('ShiftRight'));
    this.sprinting = wantsSprint && !this.crouching && !this.adsWanted && moveF > 0;
    let maxSpeed = this.crouching
      ? PLAYER_CFG.CROUCH_SPEED
      : this.sprinting
        ? PLAYER_CFG.SPRINT_SPEED
        : PLAYER_CFG.WALK_SPEED;
    maxSpeed *= wCfg.moveMult;
    if (this.adsWanted && wCfg.zoomFov) maxSpeed *= 0.6;

    // 現在の水平速度と垂直速度（up方向）を分離
    const upSpeed = this.velocity.dot(this.up);
    const horizVel = _v4.copy(this.velocity).addScaledVector(this.up, -upSpeed);

    if (this.dodgeTimer > 0) {
      // 弾よけ中：素早いバースト高速移動（23.5 u/s）
      const burst = 14.5 + (this.dodgeTimer / 0.26) * 11.5;
      horizVel.copy(this.dodgeDirWorld).multiplyScalar(burst);
    } else {
      const accel = this.grounded ? 14.0 : 4.2;
      const targetHoriz = _v5.copy(wishDir).multiplyScalar(maxSpeed);
      horizVel.lerp(targetHoriz, 1 - Math.exp(-accel * dt));
    }

    let nextUpSpeed = upSpeed - PLAYER_CFG.GRAVITY * dt;
    if (this._pendingJump) {
      this._pendingJump = false;
      if (this.grounded) {
        nextUpSpeed = PLAYER_CFG.JUMP_SPEED;
        this.grounded = false;
        this._justJumped = true;
        // ジャンプ踏み切り時の軽いビューモデル反応
        this.vmPosSpring.impulse(0, -0.14, 0.04);
        this.vmRotSpring.impulse(-0.22, 0, 0);
      }
    }

    this.velocity.copy(horizVel).addScaledVector(this.up, nextUpSpeed);

    // 衝突解決（しゃがみ・弾よけ時は当たり判定の高さも連動して低くなり弾をくぐれる！）
    const curHeight = (this.crouching || this.dodgeTimer > 0) ? PLAYER_CFG.CROUCH_HEIGHT : PLAYER_CFG.STAND_HEIGHT;
    this.grounded = moveWithCollisions(
      this.footPos,
      this.velocity,
      this.up,
      curHeight,
      PLAYER_CFG.RADIUS,
      dt,
      colliders
    );

    // 着地判定：カメラ＆銃のバネ沈み込み ＋ マグネット着地エフェクト＆トラウマ
    if (this.grounded && !this.wasGrounded && this.airTime > 0.09) {
      const impact = THREE.MathUtils.clamp((this.airTime - 0.09) / 0.52, 0.25, 1.0);
      // カメラが重力方向に最大 0.08u 沈み込んでバネで戻る
      this.camDipSpring.impulse(-impact * JUICE_CFG.CAMERA.LAND_DIP_MAX * 22.0);
      this.vmPosSpring.impulse(0, impact * JUICE_CFG.VIEWMODEL.LAND_POS_Y_MULT * 15.0, 0.05 * impact);
      this.vmRotSpring.impulse(impact * JUICE_CFG.VIEWMODEL.LAND_ROT_X_MULT * 15.0, 0, 0);

      if (this._pendingGravityLand) {
        this._pendingGravityLand = false;
        this.addTrauma(JUICE_CFG.TRAUMA.GRAVITY_LAND);
      } else if (this.airTime > 0.34) {
        this.addTrauma(JUICE_CFG.TRAUMA.GRAVITY_LAND * impact * 0.65);
      }

      if (this.airTime > 0.16) {
        sound.playMagnetLand();
        if (this._onLandCallback) this._onLandCallback(this.footPos, this.up);
      }
    }
    this.airTime = this.grounded ? 0 : this.airTime + dt;
    this.wasGrounded = this.grounded;

    // ローカル移動速度を記録（アニメーション＆オンライン同期用）
    this.localVelF = horizVel.dot(forward);
    this.localVelR = horizVel.dot(right);

    // 足音（歩き / 走り / しゃがみで間隔と音量を変え、6方向重力下の床材質で音色を変更）
    const horizSpeed = horizVel.length();
    if (this.grounded && this.dodgeTimer <= 0 && horizSpeed > 0.65) {
      const stance = this.crouching ? 'crouch' : (this.sprinting ? 'sprint' : 'walk');
      const baseInterval =
        stance === 'sprint'
          ? AUDIO_VFX_CFG.FOOTSTEP_INTERVAL_SPRINT
          : stance === 'crouch'
            ? AUDIO_VFX_CFG.FOOTSTEP_INTERVAL_CROUCH
            : AUDIO_VFX_CFG.FOOTSTEP_INTERVAL_WALK;
      const refSpeed =
        stance === 'sprint'
          ? PLAYER_CFG.SPRINT_SPEED
          : stance === 'crouch'
            ? PLAYER_CFG.CROUCH_SPEED
            : PLAYER_CFG.WALK_SPEED;
      const pace = THREE.MathUtils.clamp(horizSpeed / Math.max(1, refSpeed), 0.55, 1.35);
      this._footstepTimer -= dt * pace;
      if (this._footstepTimer <= 0) {
        const material = detectStandingMaterial(this.footPos, this.up, PLAYER_CFG.RADIUS, colliders, stageId);
        sound.playFootstep({ material, stance, position: null, isEnemy: false });
        this._footstepTimer = baseInterval;
      }
    } else {
      this._footstepTimer = Math.min(this._footstepTimer, 0.08);
    }

    // ADS（SR右クリック）の進行度更新：銃を中央へ寄せてからスコープへ移行
    const canZoom = Boolean(wCfg.zoomFov) && this._switchState === 'idle';
    const adsTarget = (this.adsWanted && canZoom) ? 1 : 0;
    this.adsBlend = THREE.MathUtils.lerp(
      this.adsBlend,
      adsTarget,
      1 - Math.exp(-JUICE_CFG.VIEWMODEL.ADS_SPEED * visualDt)
    );
    if (adsTarget === 0 && this.adsBlend < 0.01) this.adsBlend = 0;

    const nextScoping = this.adsWanted && canZoom && this.adsBlend >= JUICE_CFG.VIEWMODEL.ADS_SCOPE_THRESHOLD;
    if (nextScoping !== this.isScoping) {
      this.isScoping = nextScoping;
      this.vmRoot.visible = !this.isScoping;
    }

    // カメラ同期
    this.syncCamera(visualDt, realDt);

    // 射撃処理（武器下げフェーズ中のみ少し待ち、持ち上げ開始後は即座に発砲可能）
    const wantsFire = this.mouseDown && (wCfg.auto || !this.semiFired);
    if (wantsFire && this.fireCooldown <= 0 && this._switchState !== 'lower') {
      this.fireCooldown = wCfg.fireRate;
      this.semiFired = true;
      this._fireCurrentWeapon(wCfg);
    }

    // バネ駆動ビューモデル更新＋1反射予測ガイド更新
    this._updateViewModel(visualDt, horizVel.length(), wCfg);
    this._updateBounceGuide(arenaMeshes, wCfg, realDt);
  }

  _updateBounceGuide(arenaMeshes, wCfg, dt = 0.016) {
    if (!this.bounceGuideLine || !arenaMeshes) return;
    if (!this.enabled || !this.alive) {
      this.bounceGuideLine.visible = false;
      if (this.bounceGuideRing) this.bounceGuideRing.visible = false;
      return;
    }

    this._guideTime += dt;
    if (this._guideMat?.uniforms?.uTime) {
      this._guideMat.uniforms.uTime.value = this._guideTime;
    }

    const dir = _v1;
    this.camera.getWorldDirection(dir);
    _ray.set(this.camera.position, dir);
    _ray.near = 0.4;
    _ray.far = 65;

    const hits = _ray.intersectObjects(arenaMeshes, false);
    if (hits.length === 0) {
      this.bounceGuideLine.visible = false;
      if (this.bounceGuideRing) this.bounceGuideRing.visible = false;
      return;
    }

    const hit = hits[0];
    const normal = getWorldNormal(hit, _v2);
    if (normal.dot(dir) > 0) normal.negate();

    const start = _v3.copy(hit.point).addScaledVector(normal, 0.04);
    const reflDir = _v4.copy(dir).reflect(normal).normalize();
    const maxLen = this.isScoping ? 30.0 : (wCfg.guideLength || 9.0);

    // 反射先に別の壁があればそこで止める
    _ray.set(start, reflDir);
    _ray.near = 0.05;
    _ray.far = maxLen;
    const secondHits = _ray.intersectObjects(arenaMeshes, false);
    const segLen = secondHits.length > 0 ? secondHits[0].distance : maxLen;
    const end = _v5.copy(start).addScaledVector(reflDir, segLen);

    const posAttr = this._guideGeo.attributes.position;
    posAttr.setXYZ(0, start.x, start.y, start.z);
    posAttr.setXYZ(1, end.x, end.y, end.z);
    posAttr.needsUpdate = true;

    const distAttr = this._guideGeo.attributes.aDist;
    distAttr.setX(0, 0);
    distAttr.setX(1, segLen);
    distAttr.needsUpdate = true;

    this.bounceGuideLine.visible = true;

    if (this.bounceGuideRing) {
      this.bounceGuideRing.position.copy(hit.point).addScaledVector(normal, 0.032);
      _q1.setFromUnitVectors(_axisZ, normal);
      this.bounceGuideRing.quaternion.copy(_q1);
      const pulse = prefersReducedMotion()
        ? 1.0
        : 1.0 + Math.sin(this._guideTime * GUIDE_VFX_CFG.RING_PULSE_SPEED) * GUIDE_VFX_CFG.RING_PULSE_AMP;
      this.bounceGuideRing.scale.setScalar(pulse);
      this.bounceGuideRing.visible = true;
    }
  }

  /**
   * 武器ごとのリコイルインパルスをバネとカメラへ適用（Fキーテスト射撃からも共用可）
   */
  applyWeaponRecoil(wCfg) {
    const prof = JUICE_CFG.WEAPON_RECOIL[wCfg.id] || JUICE_CFG.WEAPON_RECOIL.ar;
    const r = wCfg.recoil || 0.03;
    const sideRand = (Math.random() - 0.5) * 2.0;
    const rollRand = (Math.random() - 0.5) * 2.0;

    // バネへ速度インパルスを注入（後退＋跳ね上がり＋わずかなランダム横ブレ）
    this.vmPosSpring.impulse(
      sideRand * r * 0.65,
      r * prof.kickY * 3.8,
      r * prof.kickZ * 18.0
    );
    this.vmRotSpring.impulse(
      r * prof.rotX * 22.0,
      sideRand * r * prof.rotYaw * 14.0,
      rollRand * r * prof.rotRoll * 16.0
    );

    this._sprintFireSuppress = JUICE_CFG.VIEWMODEL.SPRINT_FIRE_SUPPRESS_SEC;
    this.pitch = Math.min(1.48, this.pitch + r * prof.camPitch);
    if (prof.trauma > 0) {
      this.addTrauma(prof.trauma);
    }
  }

  _fireCurrentWeapon(wCfg) {
    const baseDir = _v1;
    this.camera.getWorldDirection(baseDir);

    // 複数ペレット武器（Shotgun 6発 / Paint Wave 横3連）＆単発武器の拡散計算
    const spreadMult = this.isScoping ? 0.15 : (this.crouching ? 0.7 : 1.0);
    const dirs = computeWeaponShotDirections(baseDir, this.visualUp, wCfg, spreadMult);
    const shots = dirs.map((d) => ({
      origin: this.camera.position.clone().addScaledVector(d, 0.52),
      dir: d,
    }));

    this.applyWeaponRecoil(wCfg);

    sound.playShoot(wCfg.id, 0);
    if (this._onShootCallback) {
      this._onShootCallback({ shots, origin: shots[0].origin, dir: shots[0].dir, weaponId: wCfg.id });
    }
  }

  _updateViewModel(dt, speed, wCfg) {
    const vm = JUICE_CFG.VIEWMODEL;
    const safeDt = Math.max(dt, 1e-4);

    if (this._sprintFireSuppress > 0) {
      this._sprintFireSuppress = Math.max(0, this._sprintFireSuppress - dt);
    }

    // 1. 2フェーズ武器切替アニメーション（合計 0.28秒：下げ 0.12s → 新武器持ち上げ＋オーバーシュート 0.16s）
    let switchPosY = 0;
    let switchRotX = 0;
    let switchRotZ = 0;
    if (this._switchState === 'lower') {
      this._switchTimer += dt;
      const t = Math.min(1, this._switchTimer / vm.SWITCH_LOWER_SEC);
      // easeInQuad で素早く下げる
      const ease = t * t;
      switchPosY = vm.SWITCH_DROP_Y * ease;
      switchRotX = vm.SWITCH_DROP_ROT_X * ease;
      switchRotZ = vm.SWITCH_DROP_ROT_Z * ease;

      if (t >= 1) {
        this._displayedWeaponId = wCfg.id;
        this._syncVisibleViewModel();
        this._switchState = 'raise';
        this._switchTimer = 0;
        // 下げた位置から新武器を持ち上げ、最後にわずかにオーバーシュートする初速を付与
        this.vmPosSpring.snap(0, vm.SWITCH_DROP_Y, 0.03);
        this.vmRotSpring.snap(vm.SWITCH_DROP_ROT_X, 0, vm.SWITCH_DROP_ROT_Z);
        this.vmPosSpring.impulse(0, vm.SWITCH_OVERSHOOT_VEL_Y, -0.08);
        this.vmRotSpring.impulse(vm.SWITCH_OVERSHOOT_ROT_X, 0, -0.22);
      }
    } else if (this._switchState === 'raise') {
      this._switchTimer += dt;
      if (this._switchTimer >= vm.SWITCH_RAISE_SEC) {
        this._switchState = 'idle';
        this._switchTimer = 0;
      }
    }

    // 2. マウス移動に対する遅れ（sway：視点角速度に逆らって最大 2.5° 傾き、バネで戻る）
    const rawVelYaw = THREE.MathUtils.clamp(this._lookDeltaYaw / safeDt, -14, 14);
    const rawVelPitch = THREE.MathUtils.clamp(this._lookDeltaPitch / safeDt, -14, 14);
    this._lookDeltaYaw = 0;
    this._lookDeltaPitch = 0;

    const swaySmooth = 1 - Math.exp(-22 * dt);
    this._swayVelYaw = THREE.MathUtils.lerp(this._swayVelYaw, rawVelYaw, swaySmooth);
    this._swayVelPitch = THREE.MathUtils.lerp(this._swayVelPitch, rawVelPitch, swaySmooth);

    const adsDamp = 1.0 - this.adsBlend * 0.85;
    const reducedMult = prefersReducedMotion() ? 0.35 : 1.0;
    const swayRotY = THREE.MathUtils.clamp(-this._swayVelYaw * 0.012 * vm.SWAY_SENS, -vm.SWAY_MAX_RAD, vm.SWAY_MAX_RAD) * adsDamp * reducedMult;
    const swayRotX = THREE.MathUtils.clamp(-this._swayVelPitch * 0.011 * vm.SWAY_SENS, -vm.SWAY_MAX_RAD, vm.SWAY_MAX_RAD) * adsDamp * reducedMult;
    const swayRotZ = THREE.MathUtils.clamp(this._swayVelYaw * 0.014 * vm.SWAY_SENS, -vm.SWAY_MAX_RAD, vm.SWAY_MAX_RAD) * adsDamp * reducedMult;
    const swayPosX = THREE.MathUtils.clamp(this._swayVelYaw * 0.0055 * vm.SWAY_SENS, -vm.SWAY_POS_MAX, vm.SWAY_POS_MAX) * adsDamp * reducedMult;
    const swayPosY = THREE.MathUtils.clamp(-this._swayVelPitch * 0.0045 * vm.SWAY_SENS, -vm.SWAY_POS_MAX, vm.SWAY_POS_MAX) * adsDamp * reducedMult;

    // 3. 移動ボブ（歩き／走りで周期と振幅を切替・すべてバネのターゲット経由で駆動）
    const isMovingGround = this.grounded && speed > 0.35;
    const sprintPoseActive = this.sprinting && this._sprintFireSuppress <= 0 && this._switchState === 'idle';
    const bobFreq = this.sprinting ? vm.SPRINT_BOB_FREQ : vm.WALK_BOB_FREQ;
    if (isMovingGround) {
      const speedRatio = THREE.MathUtils.clamp(speed / (this.sprinting ? PLAYER_CFG.SPRINT_SPEED : PLAYER_CFG.WALK_SPEED), 0.35, 1.35);
      this._vmBobPhase += dt * bobFreq * speedRatio;
    }

    const moveFactor = isMovingGround
      ? THREE.MathUtils.clamp(speed / PLAYER_CFG.WALK_SPEED, 0, 1.25) * adsDamp * reducedMult
      : 0;
    const ampX = this.sprinting ? vm.SPRINT_BOB_AMP_X : vm.WALK_BOB_AMP_X;
    const ampY = this.sprinting ? vm.SPRINT_BOB_AMP_Y : vm.WALK_BOB_AMP_Y;
    const bobTargetX = Math.cos(this._vmBobPhase) * ampX * moveFactor;
    const bobTargetY = Math.sin(this._vmBobPhase * 2.0) * ampY * moveFactor;
    const bobTargetRoll = -Math.cos(this._vmBobPhase) * (this.sprinting ? 0.042 : 0.018) * moveFactor;

    // 4. スプリントポーズ（走り中は銃を斜め下に下げる）
    const spFactor = (sprintPoseActive ? 1 : 0) * adsDamp;
    const spPosX = vm.SPRINT_POS_OFFSET[0] * spFactor;
    const spPosY = vm.SPRINT_POS_OFFSET[1] * spFactor;
    const spPosZ = vm.SPRINT_POS_OFFSET[2] * spFactor;
    const spRotX = vm.SPRINT_ROT_OFFSET[0] * spFactor;
    const spRotY = vm.SPRINT_ROT_OFFSET[1] * spFactor;
    const spRotZ = vm.SPRINT_ROT_OFFSET[2] * spFactor;

    // 5. しゃがみ（銃をやや内側に寄せる）
    const crFactor = this.crouchAmount * adsDamp;
    const crPosX = vm.CROUCH_POS_OFFSET[0] * crFactor;
    const crPosY = vm.CROUCH_POS_OFFSET[1] * crFactor;
    const crPosZ = vm.CROUCH_POS_OFFSET[2] * crFactor;
    const crRotX = vm.CROUCH_ROT_OFFSET[0] * crFactor;
    const crRotY = vm.CROUCH_ROT_OFFSET[1] * crFactor;
    const crRotZ = vm.CROUCH_ROT_OFFSET[2] * crFactor;

    // 6. 空中でのわずかな浮遊姿勢オフセット
    const airPosY = !this.grounded ? THREE.MathUtils.clamp(-this.velocity.dot(this.up) * 0.0028, -0.025, 0.022) * adsDamp : 0;

    // 7. ADS（SR右クリック）：表示中の銃を画面中央へ寄せてからスコープへ移行
    const activeMesh = this.vmById.get(this._displayedWeaponId);
    const activeBasePos = this.vmBasePosById.get(this._displayedWeaponId);
    if (activeMesh && activeBasePos) {
      if (this._displayedWeaponId === 'sniper' && this.adsBlend > 0.001) {
        activeMesh.position.set(
          THREE.MathUtils.lerp(activeBasePos.x, vm.ADS_CENTER_POS[0], this.adsBlend),
          THREE.MathUtils.lerp(activeBasePos.y, vm.ADS_CENTER_POS[1], this.adsBlend),
          THREE.MathUtils.lerp(activeBasePos.z, vm.ADS_CENTER_POS[2], this.adsBlend)
        );
      } else {
        activeMesh.position.copy(activeBasePos);
      }
    }

    // すべてのオフセットを合成してバネ目標へセットし、バネ出力だけで vmRoot を駆動
    this.vmPosSpring.setTarget(
      swayPosX + bobTargetX + spPosX + crPosX,
      swayPosY + bobTargetY + spPosY + crPosY + airPosY + switchPosY,
      spPosZ + crPosZ
    );
    this.vmRotSpring.setTarget(
      swayRotX + spRotX + crRotX + switchRotX,
      swayRotY + spRotY + crRotY,
      swayRotZ + bobTargetRoll + spRotZ + crRotZ + switchRotZ
    );

    const pos = this.vmPosSpring.update(dt);
    const rot = this.vmRotSpring.update(dt);

    this.vmRoot.position.copy(pos);
    this.vmRoot.rotation.set(rot.x, rot.y, rot.z);
  }
}
