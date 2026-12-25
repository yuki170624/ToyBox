import * as THREE from 'three';
import { WEAPONS, PASTEL_PALETTE, getWeaponById } from './constants.js';
import { buildToyGunMesh } from './weapons.js';
import { prefersReducedMotion } from './juice.js';

export const PREVIEW_CFG = {
  AUTO_ROT_SPEED: 0.72,       // rad/s
  BOB_SPEED: 2.1,
  BOB_AMP: 0.024,
  SWITCH_POP_DURATION: 0.24,  // 武器切替時のスケールイン時間
  DRAG_SENSITIVITY: 0.011,
  DRAG_DAMP: 6.5,
  BASE_PITCH: 0.14,
  BASE_YAW: -0.58,
};

/**
 * 武器の性能4項目（ダメージ / 連射 / 反射回数 / 移動）を 0〜100 スケールと表示ラベルへ変換
 */
export function computeWeaponStatBars(weapon) {
  const w = typeof weapon === 'string' ? getWeaponById(weapon) : (weapon || WEAPONS[0]);

  // 1. ダメージ（単発/一射あたり火力＋SR2反射即死・バブル広範囲補正）
  const burstDmg = w.baseDamage * (w.pellets || 1);
  const effectiveDmg = w.instantKillBounce ? Math.max(burstDmg, 96) : burstDmg;
  const damagePct = Math.round(THREE.MathUtils.clamp((effectiveDmg / 100) * 100, 14, 100));
  const damageLabel = w.pellets > 1
    ? `${w.baseDamage}×${w.pellets}`
    : w.instantKillBounce
      ? `${w.baseDamage} (2x即死)`
      : `${w.baseDamage}`;

  // 2. 連射（1 / fireRate を対数圧縮して差を明快に）
  const rps = 1 / Math.max(0.05, w.fireRate);
  const fireNorm = Math.log(rps / 0.75) / Math.log(16 / 0.75);
  const fireRatePct = Math.round(THREE.MathUtils.clamp(fireNorm * 100, 14, 100));
  const fireRateLabel = `${rps.toFixed(1)}/s`;

  // 3. 反射回数（最大6回基準）
  const bouncesPct = Math.round(THREE.MathUtils.clamp((w.maxBounces / 6) * 100, 20, 100));
  const bouncesLabel = `MAX ${w.maxBounces}`;

  // 4. 移動（0.86〜1.20 範囲を 18〜100 にマップ）
  const mobNorm = (w.moveMult - 0.86) / (1.20 - 0.86);
  const mobilityPct = Math.round(THREE.MathUtils.clamp(18 + mobNorm * 82, 18, 100));
  const mobDelta = Math.round((w.moveMult - 1) * 100);
  const mobilityLabel = mobDelta === 0 ? '100%' : `${100 + mobDelta}%`;

  return {
    damage:   { pct: damagePct,   label: damageLabel },
    fireRate: { pct: fireRatePct, label: fireRateLabel },
    bounces:  { pct: bouncesPct,  label: bouncesLabel },
    mobility: { pct: mobilityPct, label: mobilityLabel },
  };
}

/**
 * ロードアウト画面の選択武器 3D 回転プレビュー（軽量専用レンダラー・非表示時描画コスト0）
 */
export class WeaponPreviewStage {
  constructor(canvas) {
    this.canvas = canvas;
    this.initialized = false;
    this.active = false;
    this.currentWeaponId = 'ar';
    this.inkColorHex = PASTEL_PALETTE[0].hex;

    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.stageGroup = null;
    this.turntable = null;
    this.modelsById = new Map();
    this.ringMesh = null;
    this.ringMat = null;

    this._time = 0;
    this._yaw = PREVIEW_CFG.BASE_YAW;
    this._pitch = PREVIEW_CFG.BASE_PITCH;
    this._velYaw = 0;
    this._dragging = false;
    this._lastX = 0;
    this._lastY = 0;
    this._popTimer = 0;
    this._lastW = 0;
    this._lastH = 0;

    this._onPointerDown = this._handlePointerDown.bind(this);
    this._onPointerMove = this._handlePointerMove.bind(this);
    this._onPointerUp = this._handlePointerUp.bind(this);
  }

  _ensureInit() {
    if (this.initialized) return true;
    if (!this.canvas) return false;
    try {
      this.renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.15;
    } catch {
      return false;
    }

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(34, 1.5, 0.05, 20);
    this.camera.position.set(0, 0.24, 1.58);
    this.camera.lookAt(0, 0.02, 0);

    // コレクター向けスタジオ3点ライティング（おもちゃのクリアコートが美しく光る）
    const hemi = new THREE.HemisphereLight(0xfffdf8, 0x9ec5e8, 1.15);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff6e8, 2.2);
    keyLight.position.set(2.4, 3.2, 2.8);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x9be7ff, 1.1);
    rimLight.position.set(-2.6, 1.4, -2.2);
    this.scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0xffd6e8, 0.55);
    fillLight.position.set(-1.5, -1.0, 2.0);
    this.scene.add(fillLight);

    // 回転台座とモデルの親グループ
    this.stageGroup = new THREE.Group();
    this.scene.add(this.stageGroup);

    const baseGeo = new THREE.CylinderGeometry(0.46, 0.52, 0.06, 36);
    const baseMat = new THREE.MeshPhysicalMaterial({
      color: 0xf7f2e8,
      roughness: 0.28,
      metalness: 0.04,
      clearcoat: 0.72,
      clearcoatRoughness: 0.14,
    });
    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    baseMesh.position.y = -0.34;
    this.stageGroup.add(baseMesh);

    const ringGeo = new THREE.TorusGeometry(0.47, 0.018, 12, 48);
    this.ringMat = new THREE.MeshPhysicalMaterial({
      color: this.inkColorHex,
      emissive: this.inkColorHex,
      emissiveIntensity: 0.35,
      roughness: 0.2,
      clearcoat: 0.9,
    });
    this.ringMesh = new THREE.Mesh(ringGeo, this.ringMat);
    this.ringMesh.rotation.x = Math.PI / 2;
    this.ringMesh.position.y = -0.305;
    this.stageGroup.add(this.ringMesh);

    this.turntable = new THREE.Group();
    this.turntable.position.set(0, 0.02, 0);
    this.stageGroup.add(this.turntable);

    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);

    this.initialized = true;
    this._syncSize();
    return true;
  }

  _getOrBuildModel(weaponId) {
    let holder = this.modelsById.get(weaponId);
    if (holder) {
      this._applyInkColorToMesh(holder.userData.gunMesh, this.inkColorHex);
      return holder;
    }

    const gun = buildToyGunMesh(weaponId, this.inkColorHex);
    // 回転前にバウンディングボックスから中心・サイズを自動正規化して全8種を台座中央へ収める
    gun.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(gun);
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);
    const maxDim = Math.max(size.x, size.y, size.z, 0.01);
    const normScale = 0.94 / maxDim;

    const pivot = new THREE.Group();
    gun.position.sub(center);
    pivot.add(gun);
    // 銃口が右寄り手前に向く見栄え角度へ揃える
    pivot.rotation.y = -Math.PI * 0.5;

    holder = new THREE.Group();
    holder.add(pivot);
    holder.scale.setScalar(normScale);
    holder.userData.baseScale = normScale;
    holder.userData.gunMesh = gun;
    holder.visible = false;
    this.turntable.add(holder);
    this.modelsById.set(weaponId, holder);
    return holder;
  }

  _applyInkColorToMesh(gunMesh, colorHex) {
    if (!gunMesh || !gunMesh.userData.tankLiquidMat) return;
    gunMesh.userData.tankLiquidMat.color.setHex(colorHex);
    gunMesh.userData.tankLiquidMat.emissive.setHex(colorHex);
  }

  setInkColor(colorHex) {
    if (typeof colorHex !== 'number') return;
    this.inkColorHex = colorHex;
    if (this.ringMat) {
      this.ringMat.color.setHex(colorHex);
      this.ringMat.emissive.setHex(colorHex);
    }
    for (const holder of this.modelsById.values()) {
      this._applyInkColorToMesh(holder.userData.gunMesh, colorHex);
    }
  }

  setWeapon(weaponId, animatePop = true) {
    if (!this._ensureInit()) return;
    const prev = this.currentWeaponId;
    this.currentWeaponId = weaponId || 'ar';
    for (const [id, holder] of this.modelsById.entries()) {
      holder.visible = id === this.currentWeaponId;
    }
    const target = this._getOrBuildModel(this.currentWeaponId);
    target.visible = true;
    if (animatePop && prev !== this.currentWeaponId) {
      this._popTimer = PREVIEW_CFG.SWITCH_POP_DURATION;
      this._velYaw = 2.2;
      if (!this._dragging) {
        this._yaw = PREVIEW_CFG.BASE_YAW;
      }
    }
    this._syncSize();
    this.renderOnce();
  }

  setActive(active) {
    this.active = Boolean(active);
    if (this.active) {
      if (this._ensureInit()) {
        this._syncSize();
        this.setWeapon(this.currentWeaponId, false);
      }
    } else {
      this._dragging = false;
    }
  }

  _syncSize() {
    if (!this.renderer || !this.canvas) return;
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(120, Math.round(rect.width));
    const h = Math.max(80, Math.round(rect.height));
    if (w === this._lastW && h === this._lastH) return;
    this._lastW = w;
    this._lastH = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  _handlePointerDown(e) {
    if (!this.active) return;
    this._dragging = true;
    this._lastX = e.clientX;
    this._lastY = e.clientY;
    this._velYaw = 0;
  }

  _handlePointerMove(e) {
    if (!this._dragging || !this.active) return;
    const dx = e.clientX - this._lastX;
    const dy = e.clientY - this._lastY;
    this._lastX = e.clientX;
    this._lastY = e.clientY;
    this._yaw += dx * PREVIEW_CFG.DRAG_SENSITIVITY;
    this._pitch = THREE.MathUtils.clamp(this._pitch + dy * PREVIEW_CFG.DRAG_SENSITIVITY * 0.65, -0.45, 0.55);
  }

  _handlePointerUp() {
    this._dragging = false;
  }

  update(dt) {
    if (!this.active || !this.initialized) return;
    this._syncSize();
    this._time += dt;

    const reduced = prefersReducedMotion();
    if (!this._dragging) {
      const autoSpeed = reduced ? 0.14 : PREVIEW_CFG.AUTO_ROT_SPEED;
      this._yaw += (autoSpeed + this._velYaw) * dt;
      this._velYaw *= Math.exp(-PREVIEW_CFG.DRAG_DAMP * dt);
      this._pitch = THREE.MathUtils.lerp(
        this._pitch,
        PREVIEW_CFG.BASE_PITCH,
        1 - Math.exp(-3.5 * dt)
      );
    }

    this.turntable.rotation.y = this._yaw;
    this.turntable.rotation.x = this._pitch;
    this.turntable.position.y = reduced
      ? 0.02
      : 0.02 + Math.sin(this._time * PREVIEW_CFG.BOB_SPEED) * PREVIEW_CFG.BOB_AMP;

    const activeHolder = this.modelsById.get(this.currentWeaponId);
    if (activeHolder) {
      let popScale = 1.0;
      if (this._popTimer > 0) {
        this._popTimer = Math.max(0, this._popTimer - dt);
        const p = 1 - this._popTimer / PREVIEW_CFG.SWITCH_POP_DURATION;
        // 0.78 -> 1.08 -> 1.0 の軽快なオーバーシュート
        popScale = reduced
          ? 0.92 + 0.08 * p
          : 0.78 + 0.22 * (1 - Math.pow(1 - p, 3)) + Math.sin(p * Math.PI) * 0.08;
      }
      activeHolder.scale.setScalar((activeHolder.userData.baseScale || 1) * popScale);
    }

    this.renderer.render(this.scene, this.camera);
  }

  renderOnce() {
    if (!this.initialized || !this.renderer) return;
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    if (!this.initialized) return;
    this.canvas?.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    this.scene?.traverse((obj) => {
      if (obj.isMesh) {
        obj.geometry?.dispose();
        if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
        else obj.material?.dispose();
      }
    });
    this.modelsById.clear();
    this.renderer?.dispose();
    this.initialized = false;
    this.active = false;
  }
}
