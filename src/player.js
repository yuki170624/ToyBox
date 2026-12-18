import * as THREE from 'three';
import { PLAYER_CFG, WEAPONS, DEFAULT_LOADOUT, LOADOUT_SIZE, getWeaponById } from './constants.js';
import {
  moveWithCollisions,
  canStandUp,
  snapToCardinalNormal,
  getWorldNormal,
} from './physics.js';
import { buildToyGunMesh, computeWeaponShotDirections } from './weapons.js';
import { sound } from './audio.js';
import { keybinds } from './keybinds.js';

const _ray = new THREE.Raycaster();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();

/**
 * 任意重力（床・天井・4方壁）対応の一人称プレイヤーコントローラー
 * - クォータニオン（slerp）による滑らかなアップベクトル＆カメラ姿勢回転
 * - 4種トイガン切替（1〜4 / ホイール）、右クリックSRスコープズーム
 * - Qキー重力変更＋照準面のプレビューマーカー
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

    this.yaw = 0;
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
    this.dodgeDirWorld = new THREE.Vector3();
    this.dodgeDirX = 0;
    this.dodgeDirZ = 0;
    this._dodgeSideToggle = 1;
    this._camRoll = 0;
    this.weaponIndex = 0;
    this.loadoutIds = [...DEFAULT_LOADOUT];
    this.fireCooldown = 0;
    this.isScoping = false;
    this.mouseDown = false;
    this.semiFired = false;

    this.localVelF = 0;
    this.localVelR = 0;

    // 入力状態
    this.keys = new Set();
    this.isLocked = false;
    this.enabled = false;

    // 一人称ビューモデル（全8種をIDマップで保持し、選んだ3本をスロット切替で表示）
    this.vmRoot = new THREE.Group();
    this.camera.add(this.vmRoot);
    this.vmById = new Map();
    this.vmMeshes = WEAPONS.map((w) => {
      const m = buildToyGunMesh(w.id);
      // 武器形状ごとに画面を塞がない自然な構え位置を設定
      if (w.id === 'sniper') {
        m.position.set(0.3, -0.27, -0.62);
        m.scale.setScalar(0.82);
      } else if (w.id === 'launcher') {
        m.position.set(0.31, -0.27, -0.52);
        m.scale.setScalar(0.8);
      } else if (w.id === 'disc' || w.id === 'wave') {
        m.position.set(0.28, -0.25, -0.48);
        m.scale.setScalar(0.85);
      } else {
        m.position.set(0.27, -0.23, -0.46);
        m.scale.setScalar(0.9);
      }
      m.visible = false;
      this.vmRoot.add(m);
      this.vmById.set(w.id, m);
      return m;
    });
    this._syncVisibleViewModel();
    this._vmRecoil = 0;
    this._vmBobPhase = 0;
    this._vmSwitchAnim = 0;

    // 控えめな1反射予測ガイドライン（壁に円は出さず、反射方向の細い点線のみ）
    this._guideGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(0, 0, -1),
    ]);
    this._guideMat = new THREE.LineDashedMaterial({
      color: 0x72e8b7,
      transparent: true,
      opacity: 0.5,
      dashSize: 0.34,
      gapSize: 0.22,
      depthWrite: false,
    });
    this.bounceGuideLine = new THREE.Line(this._guideGeo, this._guideMat);
    this.bounceGuideLine.visible = false;
    this.bounceGuideLine.frustumCulled = false;
    this.scene.add(this.bounceGuideLine);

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

  reset(spawn) {
    this.footPos.copy(spawn.position);
    this.velocity.set(0, 0, 0);
    this.up.copy(spawn.up || new THREE.Vector3(0, 1, 0));
    this.visualUp.copy(this.up);
    this.targetBasisQuat.setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.up);
    this.basisQuat.copy(this.targetBasisQuat);
    this.yaw = spawn.yaw || 0;
    this.pitch = 0;
    this.crouching = false;
    this.crouchAmount = 0;
    this.grounded = true;
    this.wasGrounded = true;
    this.airTime = 0;
    this.hp = PLAYER_CFG.MAX_HP;
    this.alive = true;
    this.gravityCooldown = 0;
    this.dodgeCooldown = 0;
    this.dodgeTimer = 0;
    this.dodgeDirX = 0;
    this.dodgeDirZ = 0;
    this._camRoll = 0;
    this.fireCooldown = 0;
    this.setScoping(false);
    this.syncCamera(1.0);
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
      this.yaw -= e.movementX * sens;
      this.pitch = THREE.MathUtils.clamp(this.pitch - e.movementY * sens, -1.48, 1.48);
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
    this._syncVisibleViewModel();
  }

  _syncVisibleViewModel() {
    const activeId = this.getWeapon().id;
    this.vmById.forEach((mesh, id) => {
      mesh.visible = id === activeId;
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
    this._syncVisibleViewModel();
    this._vmSwitchAnim = 1.0;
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
    if (this._guideMat) {
      this._guideMat.color.setHex(colorHex);
    }
  }

  setScoping(active) {
    const canZoom = Boolean(this.getWeapon().zoomFov);
    this.isScoping = active && canZoom && this.alive;
    this.vmRoot.visible = !this.isScoping;
  }

  /**
   * 現在の重力基準平面における前・右ベクトルを返す
   */
  getHorizontalBasis(forwardOut = new THREE.Vector3(), rightOut = new THREE.Vector3()) {
    const yawQ = _q1.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    const rot = _q2.copy(this.targetBasisQuat).multiply(yawQ);
    forwardOut.set(0, 0, -1).applyQuaternion(rot).normalize();
    rightOut.set(1, 0, 0).applyQuaternion(rot).normalize();
    return { forward: forwardOut, right: rightOut };
  }

  /**
   * キャラクターモデルのワールドクォータニオン（重力姿勢＋Yaw）
   */
  getBodyQuaternion(out = new THREE.Quaternion()) {
    const yawQ = _q1.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    return out.copy(this.basisQuat).multiply(yawQ);
  }

  /**
   * Qキーによる重力方向切替（現在の視線先にある重力可能面の法線を新Upにする）
   */
  tryShiftGravity(arenaMeshes) {
    if (this.gravityCooldown > 0 || !this.alive) return false;

    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    _ray.set(this.camera.position, dir);
    _ray.near = 0.2;
    _ray.far = PLAYER_CFG.GRAVITY_MAX_RANGE;

    const hits = _ray.intersectObjects(arenaMeshes, false);
    if (hits.length === 0) return false;

    const hit = hits[0];
    if (!hit.object.userData?.gravityAllowed) return false;

    const rawNormal = getWorldNormal(hit, new THREE.Vector3());
    if (rawNormal.dot(dir) > 0) rawNormal.negate();
    const newUp = snapToCardinalNormal(rawNormal, new THREE.Vector3());

    // すでに同じ重力方向なら発動しない
    if (newUp.dot(this.up) > 0.9) return false;

    // 切替前の視線方向を保存して、新平面でも視線が自然に繋がるようにする
    const prevLook = dir.clone();
    const prevHeight = this.crouching ? PLAYER_CFG.CROUCH_HEIGHT : PLAYER_CFG.STAND_HEIGHT;
    const bodyCenter = this.footPos.clone().addScaledVector(this.up, prevHeight * 0.5);

    // 最短回転クォータニオンで targetBasisQuat を更新（slerp で滑らかに追従）
    const deltaQ = new THREE.Quaternion().setFromUnitVectors(this.up, newUp);
    const nextTargetBasis = deltaQ.clone().multiply(this.targetBasisQuat).normalize();

    this.up.copy(newUp);
    this.targetBasisQuat.copy(nextTargetBasis);

    // 新しい footPos をボディ中心から再配置（壁にめり込まないよう安全化）
    this.footPos.copy(bodyCenter).addScaledVector(this.up, -prevHeight * 0.5);

    // 新基準におけるローカル視線から yaw / pitch を滑らかに引き継ぐ
    const invBasis = nextTargetBasis.clone().invert();
    const localLook = prevLook.clone().applyQuaternion(invBasis).normalize();
    this.yaw = Math.atan2(-localLook.x, -localLook.z);
    this.pitch = THREE.MathUtils.clamp(Math.asin(THREE.MathUtils.clamp(localLook.y, -0.98, 0.98)), -1.45, 1.45);

    // 新しい床へ向けてわずかに初速を与え、気持ちよく吸い付く感覚に
    this.velocity.multiplyScalar(0.35);
    this.velocity.addScaledVector(newUp, -4.5);
    this.grounded = false;
    this.gravityCooldown = PLAYER_CFG.GRAVITY_COOLDOWN;

    sound.playGravityShift();
    if (this._onGravityCallback) this._onGravityCallback(newUp, hit.point);
    return true;
  }

  syncCamera(dt) {
    // 基準クォータニオンを slerp で滑らかに回転
    const slerpAlpha = dt >= 1 ? 1 : 1 - Math.exp(-9.5 * dt);
    this.basisQuat.slerp(this.targetBasisQuat, slerpAlpha);
    this.visualUp.set(0, 1, 0).applyQuaternion(this.basisQuat).normalize();

    const dodgeRatio = Math.min(1, this.dodgeTimer / 0.26);
    const lowBlend = Math.max(this.crouchAmount, dodgeRatio * 0.78);
    const eyeH = THREE.MathUtils.lerp(PLAYER_CFG.STAND_EYE, PLAYER_CFG.CROUCH_EYE, lowBlend);
    this.camera.position.copy(this.footPos).addScaledVector(this.up, eyeH);

    // 弾よけ時のカメラロール傾き（左右回避でダイナミックにロール）
    const targetRoll = dodgeRatio > 0 ? -this.dodgeDirX * 0.19 * dodgeRatio : 0;
    this._camRoll = THREE.MathUtils.lerp(this._camRoll, targetRoll, 1 - Math.exp(-18 * dt));

    // 最終カメラ姿勢: basisQuat * yawQuat * pitchQuat * rollQuat
    const qYaw = _q1.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    const qPitch = _q2.setFromAxisAngle(new THREE.Vector3(1, 0, 0), this.pitch);
    const qRoll = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), this._camRoll);
    this.camera.quaternion.copy(this.basisQuat).multiply(qYaw).multiply(qPitch).multiply(qRoll);

    // スコープFOV補間＋弾よけスピードFOVブースト
    const baseFov = this.isScoping ? (this.getWeapon().zoomFov || 26) : 72;
    const targetFov = baseFov + (this.isScoping ? 0 : dodgeRatio * 9.5);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, 1 - Math.exp(-16 * dt));
      this.camera.updateProjectionMatrix();
    }
  }

  update(dt, colliders, arenaMeshes) {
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
      return;
    }

    // 矢印キーによる補助エイム回転（タッチパッドや非ロック環境でも精密照準可能）
    const keyTurnSpeed = this.isScoping ? 0.85 : 1.75;
    if (this.keys.has('ArrowLeft'))  this.yaw += keyTurnSpeed * dt;
    if (this.keys.has('ArrowRight')) this.yaw -= keyTurnSpeed * dt;
    if (this.keys.has('ArrowUp'))    this.pitch = THREE.MathUtils.clamp(this.pitch + keyTurnSpeed * 0.8 * dt, -1.48, 1.48);
    if (this.keys.has('ArrowDown'))  this.pitch = THREE.MathUtils.clamp(this.pitch - keyTurnSpeed * 0.8 * dt, -1.48, 1.48);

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

    const wishDir = new THREE.Vector3()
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
        sound.playDodge(0);
        if (this._onDodgeCallback) this._onDodgeCallback(this.footPos, this.up);
      }
    }

    const wCfg = this.getWeapon();
    const sprintCode = keybinds.get('sprint');
    const wantsSprint = this.keys.has(sprintCode) || (sprintCode === 'ShiftLeft' && this.keys.has('ShiftRight'));
    this.sprinting = wantsSprint && !this.crouching && !this.isScoping && moveF > 0;
    let maxSpeed = this.crouching
      ? PLAYER_CFG.CROUCH_SPEED
      : this.sprinting
        ? PLAYER_CFG.SPRINT_SPEED
        : PLAYER_CFG.WALK_SPEED;
    maxSpeed *= wCfg.moveMult;
    if (this.isScoping) maxSpeed *= 0.6;

    // 現在の水平速度と垂直速度（up方向）を分離
    const upSpeed = this.velocity.dot(this.up);
    const horizVel = this.velocity.clone().addScaledVector(this.up, -upSpeed);

    if (this.dodgeTimer > 0) {
      // 弾よけ中：素早いバースト高速移動（23.5 u/s）
      const burst = 14.5 + (this.dodgeTimer / 0.26) * 11.5;
      horizVel.copy(this.dodgeDirWorld).multiplyScalar(burst);
    } else {
      const accel = this.grounded ? 14.0 : 4.2;
      const targetHoriz = wishDir.multiplyScalar(maxSpeed);
      horizVel.lerp(targetHoriz, 1 - Math.exp(-accel * dt));
    }

    let nextUpSpeed = upSpeed - PLAYER_CFG.GRAVITY * dt;
    if (this._pendingJump) {
      this._pendingJump = false;
      if (this.grounded) {
        nextUpSpeed = PLAYER_CFG.JUMP_SPEED;
        this.grounded = false;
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

    // 着地判定＆マグネット着地エフェクト
    if (this.grounded && !this.wasGrounded && this.airTime > 0.16) {
      sound.playMagnetLand();
      if (this._onLandCallback) this._onLandCallback(this.footPos, this.up);
    }
    this.airTime = this.grounded ? 0 : this.airTime + dt;
    this.wasGrounded = this.grounded;

    // ローカル移動速度を記録（アニメーション＆オンライン同期用）
    this.localVelF = horizVel.dot(forward);
    this.localVelR = horizVel.dot(right);

    // カメラ同期
    this.syncCamera(dt);

    // 射撃処理
    const wantsFire = this.mouseDown && (wCfg.auto || !this.semiFired);
    if (wantsFire && this.fireCooldown <= 0) {
      this.fireCooldown = wCfg.fireRate;
      this.semiFired = true;
      this._fireCurrentWeapon(wCfg);
    }

    // ビューモデルのボブ＆反動アニメーション＋控えめな1反射予測ガイド更新
    this._updateViewModel(dt, horizVel.length());
    this._updateBounceGuide(arenaMeshes, wCfg);
  }

  _updateBounceGuide(arenaMeshes, wCfg) {
    if (!this.bounceGuideLine || !arenaMeshes) return;
    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    _ray.set(this.camera.position, dir);
    _ray.near = 0.4;
    _ray.far = 65;

    const hits = _ray.intersectObjects(arenaMeshes, false);
    if (hits.length === 0) {
      this.bounceGuideLine.visible = false;
      return;
    }

    const hit = hits[0];
    const normal = getWorldNormal(hit, new THREE.Vector3());
    if (normal.dot(dir) > 0) normal.negate();

    const start = hit.point.clone().addScaledVector(normal, 0.04);
    const reflDir = dir.clone().reflect(normal).normalize();
    const maxLen = this.isScoping ? 30.0 : (wCfg.guideLength || 9.0);

    // 反射先に別の壁があればそこで止める
    _ray.set(start, reflDir);
    _ray.near = 0.05;
    _ray.far = maxLen;
    const secondHits = _ray.intersectObjects(arenaMeshes, false);
    const segLen = secondHits.length > 0 ? secondHits[0].distance : maxLen;
    const end = start.clone().addScaledVector(reflDir, segLen);

    const posAttr = this._guideGeo.attributes.position;
    posAttr.setXYZ(0, start.x, start.y, start.z);
    posAttr.setXYZ(1, end.x, end.y, end.z);
    posAttr.needsUpdate = true;
    this.bounceGuideLine.computeLineDistances();
    this.bounceGuideLine.visible = true;
  }

  _fireCurrentWeapon(wCfg) {
    const baseDir = new THREE.Vector3();
    this.camera.getWorldDirection(baseDir);

    // 複数ペレット武器（Shotgun 6発 / Paint Wave 横3連）＆単発武器の拡散計算
    const spreadMult = this.isScoping ? 0.15 : (this.crouching ? 0.7 : 1.0);
    const dirs = computeWeaponShotDirections(baseDir, this.visualUp, wCfg, spreadMult);
    const shots = dirs.map((d) => ({
      origin: this.camera.position.clone().addScaledVector(d, 0.52),
      dir: d,
    }));

    this._vmRecoil = Math.min(0.12, this._vmRecoil + wCfg.recoil * 1.6);
    this.pitch = Math.min(1.48, this.pitch + wCfg.recoil * 0.28);

    sound.playShoot(wCfg.id, 0);
    if (this._onShootCallback) {
      this._onShootCallback({ shots, origin: shots[0].origin, dir: shots[0].dir, weaponId: wCfg.id });
    }
  }

  _updateViewModel(dt, speed) {
    this._vmRecoil = THREE.MathUtils.lerp(this._vmRecoil, 0, 1 - Math.exp(-16 * dt));
    this._vmSwitchAnim = Math.max(0, this._vmSwitchAnim - dt * 4.5);

    if (this.grounded && speed > 0.3) {
      this._vmBobPhase += dt * (5.5 + speed * 0.7);
    }
    const bobAmp = this.grounded ? Math.min(0.015, speed * 0.0018) : 0.002;
    const bobX = Math.cos(this._vmBobPhase) * bobAmp;
    const bobY = Math.abs(Math.sin(this._vmBobPhase)) * bobAmp * 1.4;

    const crouchShiftY = this.crouchAmount * -0.025;
    const switchDrop = this._vmSwitchAnim * -0.22;

    this.vmRoot.position.set(
      bobX,
      bobY + crouchShiftY + switchDrop,
      this._vmRecoil
    );
    this.vmRoot.rotation.set(this._vmRecoil * 1.8, 0, -bobX * 1.5);
  }
}
