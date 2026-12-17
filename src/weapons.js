import * as THREE from 'three';
import { WEAPONS, getBounceStyle, PASTEL_PALETTE } from './constants.js';
import { raycastProjectileStep } from './physics.js';
import { sound } from './audio.js';

function makeToyPlastic(color, roughness = 0.18) {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness,
    metalness: 0.03,
    clearcoat: 0.92,
    clearcoatRoughness: 0.1,
    reflectivity: 0.9,
  });
}

function makeClearTankPlastic() {
  return new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.34,
    roughness: 0.06,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    depthWrite: false,
  });
}

function makePaintLiquidMat(color) {
  return new THREE.MeshPhysicalMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.25,
    roughness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  });
}

/**
 * 8種ペイントボール・トイガンの3Dモデルを生成（1人称・3人称共用）
 * 丸みのあるカラフル光沢プラスチック成形＋自分のパステルインク色入りクリアタンク＋オレンジ銃口
 */
export function buildToyGunMesh(weaponId, inkColorHex = PASTEL_PALETTE[0].hex) {
  const cfg = WEAPONS.find((w) => w.id === weaponId) || WEAPONS[0];
  const group = new THREE.Group();
  group.name = `ToyGun_${cfg.id}`;

  const bodyMat = makeToyPlastic(cfg.bodyColor, 0.18);
  const accentMat = makeToyPlastic(cfg.accentColor, 0.18);
  const muzzleMat = makeToyPlastic(cfg.muzzleColor, 0.2);
  const whitePlastic = makeToyPlastic(0xf7f9fc, 0.2);
  const darkMat = makeToyPlastic(0x283347, 0.28);
  const glassMat = makeClearTankPlastic();
  const tankLiquidMat = makePaintLiquidMat(inkColorHex);
  group.userData.tankLiquidMat = tankLiquidMat;

  const addPart = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    group.add(m);
    return m;
  };

  let muzzlePos = new THREE.Vector3(0, 0.04, -0.58);

  if (cfg.id === 'ar') {
    const limeMat = makeToyPlastic(0x22e568, 0.18);
    addPart(new THREE.CapsuleGeometry(0.062, 0.44, 10, 16), bodyMat, 0, 0.03, -0.14, Math.PI / 2);
    addPart(new THREE.BoxGeometry(0.118, 0.09, 0.36), bodyMat, 0, 0.0, -0.12);
    addPart(new THREE.CapsuleGeometry(0.052, 0.22, 8, 14), accentMat, 0, 0.01, -0.32, Math.PI / 2);
    addPart(new THREE.BoxGeometry(0.085, 0.12, 0.22), whitePlastic, 0, -0.01, 0.23);
    addPart(new THREE.CapsuleGeometry(0.034, 0.14, 8, 12), darkMat, 0, -0.11, 0.06, 0.24);
    addPart(new THREE.CapsuleGeometry(0.038, 0.14, 8, 12), limeMat, 0, -0.12, -0.18, -0.14);
    // 上部クリアペイントボトル（自分のパステルインク入り）
    addPart(new THREE.CapsuleGeometry(0.052, 0.12, 10, 16), tankLiquidMat, 0, 0.135, -0.08, Math.PI / 2);
    addPart(new THREE.CapsuleGeometry(0.06, 0.14, 10, 16), glassMat, 0, 0.135, -0.08, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.036, 0.04, 0.035, 14), accentMat, 0, 0.09, -0.08);
    addPart(new THREE.CylinderGeometry(0.034, 0.038, 0.24, 16), whitePlastic, 0, 0.035, -0.5, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.05, 0.042, 0.095, 16), muzzleMat, 0, 0.035, -0.64, Math.PI / 2);
    muzzlePos.set(0, 0.035, -0.7);
  } else if (cfg.id === 'smg') {
    const cyanMat = makeToyPlastic(0x18dcff, 0.18);
    addPart(new THREE.CapsuleGeometry(0.065, 0.28, 10, 16), bodyMat, 0, 0.03, -0.09, Math.PI / 2);
    addPart(new THREE.BoxGeometry(0.122, 0.06, 0.26), accentMat, 0, 0.075, -0.11);
    addPart(new THREE.CapsuleGeometry(0.034, 0.13, 8, 12), darkMat, 0, -0.1, 0.04, 0.2);
    addPart(new THREE.SphereGeometry(0.076, 16, 14), tankLiquidMat, 0, -0.135, -0.15);
    addPart(new THREE.SphereGeometry(0.086, 16, 14), glassMat, 0, -0.13, -0.15);
    addPart(new THREE.CylinderGeometry(0.045, 0.05, 0.04, 14), cyanMat, 0, -0.055, -0.15);
    addPart(new THREE.CylinderGeometry(0.038, 0.04, 0.15, 16), whitePlastic, 0, 0.03, -0.32, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.052, 0.045, 0.085, 16), muzzleMat, 0, 0.03, -0.41, Math.PI / 2);
    muzzlePos.set(0, 0.03, -0.46);
  } else if (cfg.id === 'sniper') {
    const yellowMat = makeToyPlastic(0xffd12e, 0.18);
    addPart(new THREE.CapsuleGeometry(0.056, 0.52, 10, 16), bodyMat, 0, 0.02, -0.16, Math.PI / 2);
    addPart(new THREE.BoxGeometry(0.088, 0.12, 0.3), yellowMat, 0, 0.0, 0.27);
    addPart(new THREE.CapsuleGeometry(0.032, 0.13, 8, 12), darkMat, 0, -0.1, 0.06, 0.24);
    addPart(new THREE.CapsuleGeometry(0.038, 0.18, 8, 14), tankLiquidMat, 0, -0.075, -0.18, Math.PI / 2);
    addPart(new THREE.CapsuleGeometry(0.045, 0.2, 8, 14), glassMat, 0, -0.075, -0.18, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.03, 0.035, 0.56, 16), whitePlastic, 0, 0.035, -0.72, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.048, 0.042, 0.12, 16), muzzleMat, 0, 0.035, -1.03, Math.PI / 2);
    addPart(new THREE.BoxGeometry(0.04, 0.05, 0.06), yellowMat, 0, 0.095, -0.08);
    addPart(new THREE.BoxGeometry(0.04, 0.05, 0.06), yellowMat, 0, 0.095, -0.26);
    addPart(new THREE.CylinderGeometry(0.05, 0.042, 0.34, 16), accentMat, 0, 0.145, -0.18, Math.PI / 2);
    muzzlePos.set(0, 0.035, -1.1);
  } else if (cfg.id === 'pistol') {
    const cyanMat = makeToyPlastic(0x25d9ff, 0.18);
    addPart(new THREE.CapsuleGeometry(0.052, 0.24, 10, 16), bodyMat, 0, 0.045, -0.08, Math.PI / 2);
    addPart(new THREE.BoxGeometry(0.092, 0.045, 0.26), accentMat, 0, 0.08, -0.09);
    addPart(new THREE.CapsuleGeometry(0.034, 0.14, 8, 12), cyanMat, 0, -0.08, 0.04, 0.26);
    addPart(new THREE.SphereGeometry(0.042, 14, 12), tankLiquidMat, 0, 0.125, -0.05);
    addPart(new THREE.SphereGeometry(0.049, 14, 12), glassMat, 0, 0.125, -0.05);
    addPart(new THREE.CylinderGeometry(0.042, 0.036, 0.085, 16), muzzleMat, 0, 0.045, -0.27, Math.PI / 2);
    muzzlePos.set(0, 0.045, -0.32);
  } else if (cfg.id === 'shotgun') {
    // 5. SPLASH SHOTGUN（オレンジ×シアン＋ポンプアクション＋横型ペイントタンク＋幅広銃口）
    const yellowMat = makeToyPlastic(0xffd438, 0.18);
    addPart(new THREE.CapsuleGeometry(0.072, 0.38, 10, 16), bodyMat, 0, 0.035, -0.14, Math.PI / 2);
    addPart(new THREE.BoxGeometry(0.095, 0.12, 0.24), whitePlastic, 0, -0.01, 0.22);
    addPart(new THREE.CapsuleGeometry(0.035, 0.14, 8, 12), darkMat, 0, -0.1, 0.06, 0.28);
    // 下部ポンプスライド
    addPart(new THREE.CapsuleGeometry(0.052, 0.22, 8, 14), accentMat, 0, -0.055, -0.34, Math.PI / 2);
    addPart(new THREE.BoxGeometry(0.115, 0.045, 0.16), yellowMat, 0, -0.055, -0.34);
    // 上部クリアタンク
    addPart(new THREE.CapsuleGeometry(0.055, 0.15, 10, 16), tankLiquidMat, 0, 0.14, -0.12, Math.PI / 2);
    addPart(new THREE.CapsuleGeometry(0.064, 0.17, 10, 16), glassMat, 0, 0.14, -0.12, Math.PI / 2);
    // ダブル風太バレル＋幅広ラッパ銃口
    addPart(new THREE.CylinderGeometry(0.048, 0.052, 0.28, 16), whitePlastic, 0, 0.045, -0.45, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.078, 0.052, 0.11, 16), muzzleMat, 0, 0.045, -0.61, Math.PI / 2);
    muzzlePos.set(0, 0.045, -0.68);
  } else if (cfg.id === 'launcher') {
    // 6. BUBBLE LAUNCHER（イエロー×パープル太胴バブル砲＋大型ドームタンク＋ラッパノズル）
    addPart(new THREE.CylinderGeometry(0.098, 0.092, 0.44, 18), bodyMat, 0, 0.04, -0.18, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.106, 0.106, 0.12, 18), accentMat, 0, 0.04, -0.04, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.106, 0.106, 0.09, 18), accentMat, 0, 0.04, -0.34, Math.PI / 2);
    addPart(new THREE.CapsuleGeometry(0.036, 0.14, 8, 12), darkMat, 0, -0.11, 0.02, 0.22);
    addPart(new THREE.CapsuleGeometry(0.032, 0.11, 8, 12), accentMat, 0, -0.1, -0.26, -0.18);
    // 大型クリアバブルタンク（上部ドーム）
    addPart(new THREE.SphereGeometry(0.095, 16, 14), tankLiquidMat, 0, 0.165, -0.16);
    addPart(new THREE.SphereGeometry(0.108, 16, 14), glassMat, 0, 0.165, -0.16);
    // ラッパ状バブル発射口
    addPart(new THREE.CylinderGeometry(0.125, 0.088, 0.14, 18), muzzleMat, 0, 0.04, -0.46, Math.PI / 2);
    addPart(new THREE.TorusGeometry(0.118, 0.018, 10, 20), whitePlastic, 0, 0.04, -0.52);
    muzzlePos.set(0, 0.04, -0.56);
  } else if (cfg.id === 'disc') {
    // 7. DISC BLASTER（シアン×マゼンタの平べったいスリット式フリスビーシューター）
    addPart(new THREE.BoxGeometry(0.22, 0.085, 0.44), bodyMat, 0, 0.03, -0.16);
    addPart(new THREE.CapsuleGeometry(0.046, 0.36, 8, 14), accentMat, -0.105, 0.03, -0.16, Math.PI / 2);
    addPart(new THREE.CapsuleGeometry(0.046, 0.36, 8, 14), accentMat, 0.105, 0.03, -0.16, Math.PI / 2);
    addPart(new THREE.CapsuleGeometry(0.034, 0.14, 8, 12), darkMat, 0, -0.095, 0.02, 0.25);
    // 上部クリア円盤ディスクマガジン
    addPart(new THREE.CylinderGeometry(0.088, 0.088, 0.045, 20), tankLiquidMat, 0, 0.1, -0.12);
    addPart(new THREE.CylinderGeometry(0.102, 0.102, 0.058, 20), glassMat, 0, 0.1, -0.12);
    // 横幅広オレンジディスクスリット銃口
    addPart(new THREE.BoxGeometry(0.24, 0.068, 0.1), muzzleMat, 0, 0.03, -0.42);
    addPart(new THREE.BoxGeometry(0.18, 0.022, 0.05), darkMat, 0, 0.03, -0.455);
    muzzlePos.set(0, 0.03, -0.5);
  } else {
    // 8. PAINT WAVE（ピンク×ミントの横3連ノズルワイド水鉄砲＋ツインクリアタンク）
    addPart(new THREE.CapsuleGeometry(0.064, 0.34, 10, 16), bodyMat, 0, 0.03, -0.12, Math.PI / 2);
    addPart(new THREE.BoxGeometry(0.26, 0.085, 0.18), accentMat, 0, 0.035, -0.34);
    addPart(new THREE.CapsuleGeometry(0.035, 0.14, 8, 12), darkMat, 0, -0.1, 0.04, 0.24);
    // 左右ツインクリアタンク
    addPart(new THREE.CapsuleGeometry(0.042, 0.14, 8, 14), tankLiquidMat, -0.085, 0.11, -0.14, Math.PI / 2);
    addPart(new THREE.CapsuleGeometry(0.05, 0.16, 8, 14), glassMat, -0.085, 0.11, -0.14, Math.PI / 2);
    addPart(new THREE.CapsuleGeometry(0.042, 0.14, 8, 14), tankLiquidMat, 0.085, 0.11, -0.14, Math.PI / 2);
    addPart(new THREE.CapsuleGeometry(0.05, 0.16, 8, 14), glassMat, 0.085, 0.11, -0.14, Math.PI / 2);
    // 3連オレンジノズル（左・中・右）
    addPart(new THREE.CylinderGeometry(0.034, 0.03, 0.11, 14), muzzleMat, -0.095, 0.035, -0.47, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.038, 0.032, 0.12, 14), muzzleMat, 0, 0.035, -0.49, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.034, 0.03, 0.11, 14), muzzleMat, 0.095, 0.035, -0.47, Math.PI / 2);
    muzzlePos.set(0, 0.035, -0.56);
  }

  group.userData.muzzleOffset = muzzlePos;
  return group;
}

/**
 * 武器ごとの複数ペレット発射方向を計算（Shotgun 6発散弾 / Paint Wave 水平3連 / 通常単発）
 */
export function computeWeaponShotDirections(baseDir, refUp, weapon, spreadMult = 1.0) {
  const forward = baseDir.clone().normalize();
  const upRef = (refUp && refUp.lengthSq() > 0.01) ? refUp.clone().normalize() : new THREE.Vector3(0, 1, 0);
  let right = new THREE.Vector3().crossVectors(forward, upRef);
  if (right.lengthSq() < 0.0001) {
    right.set(1, 0, 0);
  } else {
    right.normalize();
  }
  const trueUp = new THREE.Vector3().crossVectors(right, forward).normalize();

  const count = weapon.pellets || 1;
  const spread = (weapon.spread || 0) * spreadMult;
  const dirs = [];

  if (count <= 1) {
    const d = forward.clone();
    if (spread > 0) {
      d.addScaledVector(right, (Math.random() - 0.5) * spread);
      d.addScaledVector(trueUp, (Math.random() - 0.5) * spread);
      d.normalize();
    }
    dirs.push(d);
    return dirs;
  }

  if (weapon.pelletPattern === 'fan3') {
    // PAINT WAVE：水平に3連扇状発射（床や壁を一気にワイド塗装）
    const fanAngles = [-0.09, 0, 0.09];
    for (let i = 0; i < count; i++) {
      const a = fanAngles[i] ?? ((i - (count - 1) * 0.5) * 0.09);
      const d = forward.clone()
        .addScaledVector(right, Math.sin(a) + (Math.random() - 0.5) * spread)
        .addScaledVector(trueUp, (Math.random() - 0.5) * spread)
        .normalize();
      dirs.push(d);
    }
    return dirs;
  }

  // SPLASH SHOTGUN：中央1発＋周囲リング状の6発散弾バースト
  const center = forward.clone()
    .addScaledVector(right, (Math.random() - 0.5) * spread * 0.25)
    .addScaledVector(trueUp, (Math.random() - 0.5) * spread * 0.25)
    .normalize();
  dirs.push(center);

  const ringCount = count - 1;
  const baseAngle = Math.random() * Math.PI * 2;
  for (let i = 0; i < ringCount; i++) {
    const theta = baseAngle + (i / ringCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.22;
    const rad = spread * (0.58 + Math.random() * 0.42);
    const d = forward.clone()
      .addScaledVector(right, Math.cos(theta) * rad)
      .addScaledVector(trueUp, Math.sin(theta) * rad)
      .normalize();
    dirs.push(d);
  }
  return dirs;
}

/**
 * 武器ごとの着弾ペイント広がり直径（固有能力 BOUNCE GROW / MEGA SPLASH / 3-WIDE CARPET 反映）
 */
function getWeaponSplatDiameter(weapon, bounces = 0) {
  const base = 2.05 * (weapon.splatMult || 1.0);
  // TOY ASSAULT の固有能力 BOUNCE GROW：反射するたびにインク範囲が大きく拡大！
  const bounceGrowth = weapon.id === 'ar' ? 0.55 : 0.24;
  return base + Math.min(bounces, 4) * bounceGrowth;
}

/**
 * ペイントボール弾・跳弾トレーサー・ペンキ飛沫ドロップレット管理
 * モード関係なく白インクは一切使わず、各プレイヤー／チームのパステルカラーを使用
 */
export class ProjectileManager {
  constructor(scene) {
    this.scene = scene;
    this.projectiles = [];
    this.trails = [];
    this.particles = [];
    this.rings = [];

    // 通常弾（コンパクトサイズ維持）・バブル弾・回転フリスビー円盤弾
    this._ballGeo = new THREE.SphereGeometry(0.036, 12, 10);
    this._bubbleGeo = new THREE.SphereGeometry(0.082, 14, 12);
    this._discGeo = new THREE.CylinderGeometry(0.115, 0.115, 0.022, 18);
    this._yAxis = new THREE.Vector3(0, 1, 0);
    // 飛び散るペンキ液滴パーティクル
    this._dropletGeo = new THREE.SphereGeometry(0.042, 8, 8);
    this._ringGeo = new THREE.RingGeometry(0.08, 0.17, 24);
  }

  spawnShot({ origin, dir, weaponId, ownerId, inkColor = PASTEL_PALETTE[0].hex, isLocalAuthoritative = true }) {
    const weapon = WEAPONS.find((w) => w.id === weaponId) || WEAPONS[0];
    const colorHex = typeof inkColor === 'number' ? inkColor : PASTEL_PALETTE[0].hex;
    const pType = weapon.projectileType || 'ball';

    const ballMat = new THREE.MeshPhysicalMaterial({
      color: colorHex,
      emissive: colorHex,
      emissiveIntensity: pType === 'disc' ? 0.52 : 0.35,
      roughness: pType === 'bubble' ? 0.02 : 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      transparent: pType === 'bubble',
      opacity: pType === 'bubble' ? 0.92 : 1.0,
    });

    const geo = pType === 'bubble' ? this._bubbleGeo : pType === 'disc' ? this._discGeo : this._ballGeo;
    const mesh = new THREE.Mesh(geo, ballMat);
    if (pType === 'ball') {
      mesh.scale.set(1.0, 1.24, 1.0);
    }
    mesh.position.copy(origin);
    const normDir = dir.clone().normalize();
    if (pType !== 'disc') {
      mesh.quaternion.setFromUnitVectors(this._yAxis, normDir);
    }
    this.scene.add(mesh);

    this.projectiles.push({
      mesh,
      mat: ballMat,
      pos: origin.clone(),
      dir: normDir,
      weapon,
      projectileType: pType,
      ownerId,
      inkColor: colorHex,
      isLocalAuthoritative,
      bounces: 0,
      speed: weapon.projectileSpeed,
      life: pType === 'bubble' ? 4.8 : pType === 'disc' ? 4.4 : 3.6,
      spin: 0,
      didSplash: false,
    });
  }

  _addTrailSegment(start, end, bounces, colorHex) {
    const dist = start.distanceTo(end);
    if (dist < 0.02) return;

    const radius = bounces === 0 ? 0.022 : 0.032 + Math.min(bounces, 3) * 0.011;
    const geo = new THREE.CylinderGeometry(radius, radius, dist, 6, 1, true);
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: bounces === 0 ? 0.62 : 0.94,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    const mid = start.clone().add(end).multiplyScalar(0.5);
    mesh.position.copy(mid);
    const up = new THREE.Vector3(0, 1, 0);
    const dir = end.clone().sub(start).normalize();
    mesh.quaternion.setFromUnitVectors(up, dir);
    this.scene.add(mesh);

    this.trails.push({
      mesh,
      geo,
      mat,
      life: bounces === 0 ? 0.24 : 0.48 + bounces * 0.08,
      maxLife: bounces === 0 ? 0.24 : 0.48 + bounces * 0.08,
    });
  }

  /**
   * ぷるんとしたパステルカラーのペンキ飛沫ドロップレットを多めに飛ばす
   */
  spawnPaintSplash(point, normal, colorHex, count = 14, speed = 5.8) {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshPhysicalMaterial({
        color: colorHex,
        roughness: 0.05,
        clearcoat: 1.0,
        transparent: true,
        opacity: 1,
      });
      const m = new THREE.Mesh(this._dropletGeo, mat);
      const s = 0.62 + Math.random() * 1.1;
      m.scale.setScalar(s);
      m.position.copy(point);

      const v = new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        (Math.random() - 0.5) * 2,
        (Math.random() - 0.5) * 2
      ).normalize();
      if (v.dot(normal) < 0) v.reflect(normal);
      v.multiplyScalar(speed * (0.4 + Math.random() * 0.9));
      this.scene.add(m);
      this.particles.push({
        mesh: m,
        mat,
        vel: v,
        life: 0.34 + Math.random() * 0.26,
        maxLife: 0.56,
        gravity: 13.0,
      });
    }
  }

  spawnBounceRing(point, normal, colorHex, maxScale = 3.2) {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this._ringGeo, mat);
    mesh.position.copy(point).addScaledVector(normal, 0.03);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    mesh.quaternion.copy(q);
    this.scene.add(mesh);

    this.rings.push({
      mesh,
      mat,
      life: 0.3,
      maxLife: 0.3,
      maxScale,
    });
  }

  /**
   * 1反射以上の着弾時に、近接する敵へ小範囲のペンキ飛沫（かすり）ダメージを適用
   */
  _trySplashDamage(p, hitPoint, hitNormal, targetInfo, onHit) {
    if (!p.isLocalAuthoritative || p.bounces < 1 || p.didSplash || !targetInfo || !targetInfo.alive) return;
    const splashR = p.weapon.splashRadius || 2.2;
    const dist = hitPoint.distanceTo(targetInfo.center);
    if (dist > splashR) return;

    p.didSplash = true;
    const falloff = 1.0 - (dist / splashR) * 0.55;
    const style = getBounceStyle(p.bounces);
    const dmg = Math.max(8, Math.round(p.weapon.baseDamage * style.dmgMult * 0.42 * falloff));

    if (targetInfo.figure) {
      const toTarget = targetInfo.center.clone().sub(hitPoint).normalize();
      const approxPoint = targetInfo.center.clone().addScaledVector(toTarget, -0.22);
      targetInfo.figure.applyPaintSplat({
        hitMesh: null,
        point: approxPoint,
        normal: toTarget.clone().negate(),
        colorHex: p.inkColor,
      });
    }

    if (onHit) {
      onHit({
        ownerId: p.ownerId,
        targetOwnerId: targetInfo.ownerId,
        zone: 'splash',
        bounces: p.bounces,
        damage: dmg,
        paintColor: p.inkColor,
        hitObject: null,
        targetFigure: targetInfo.figure,
        point: targetInfo.center.clone(),
        normal: hitNormal.clone(),
        weapon: p.weapon,
        isLocalAuthoritative: p.isLocalAuthoritative,
      });
    }
  }

  /**
   * スマート・バウンス（跳弾マグネット補正）：
   * 1回以上跳ね返った瞬間、反射方向の近く（武器ごとの角度以内）に敵がいれば滑らかに吸い寄せる
   * DISC BLASTER は 28° の超強力追尾バウンス！
   */
  _applySmartBounce(bouncePoint, reflectedDir, targetInfo, arenaMeshes, smartAngleDeg = 14) {
    if (!targetInfo || !targetInfo.alive) return;
    const isHoming = smartAngleDeg >= 22;
    const maxDist = isHoming ? 56 : 44;
    const toTarget = targetInfo.center.clone().sub(bouncePoint);
    const dist = toTarget.length();
    if (dist < 0.8 || dist > maxDist) return;
    toTarget.divideScalar(dist);

    const cosLimit = Math.cos((smartAngleDeg * Math.PI) / 180);
    const cosAngle = reflectedDir.dot(toTarget);
    if (cosAngle < cosLimit) return;

    // 反射点から敵まで壁に遮られていない場合のみ補正
    const wallCheck = raycastProjectileStep(bouncePoint, toTarget, dist - 0.35, arenaMeshes, null);
    if (wallCheck) return;

    // ホーミングディスクは 92%、通常武器は 82% 吸い寄せ
    reflectedDir.lerp(toTarget, isHoming ? 0.92 : 0.82).normalize();
  }

  /**
   * 毎フレーム更新
   * getTargetInfo(ownerId) => { alive, center, ownerId, figure } | null
   */
  update(dt, arenaMeshes, getTargets, listenerPos, onHit, onSurfacePaint, getTargetInfo = null) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this._removeProjectile(i);
        continue;
      }

      // BUBBLE LAUNCHER 固有能力：放物線重力（弧を描いて大きく跳ねる！）
      if (p.weapon.projectileGravity > 0) {
        const vx = p.dir.x * p.speed;
        const vy = p.dir.y * p.speed - p.weapon.projectileGravity * dt;
        const vz = p.dir.z * p.speed;
        const newSpeed = Math.hypot(vx, vy, vz);
        if (newSpeed > 0.01) {
          p.dir.set(vx / newSpeed, vy / newSpeed, vz / newSpeed);
          p.speed = Math.max(20, newSpeed);
        }
      }

      let remaining = p.speed * dt;
      let alive = true;
      const targets = getTargets ? getTargets(p.ownerId) : [];
      const targetInfo = getTargetInfo ? getTargetInfo(p.ownerId) : null;

      let safety = 0;
      while (remaining > 0.001 && alive && safety < 5) {
        safety++;
        const hit = raycastProjectileStep(p.pos, p.dir, remaining, arenaMeshes, targets);
        if (!hit) {
          const nextPos = p.pos.clone().addScaledVector(p.dir, remaining);
          this._addTrailSegment(p.pos, nextPos, p.bounces, p.inkColor);
          p.pos.copy(nextPos);
          remaining = 0;
          break;
        }

        this._addTrailSegment(p.pos, hit.point, p.bounces, p.inkColor);
        const distToListener = listenerPos ? hit.point.distanceTo(listenerPos) : 0;

        if (hit.type === 'character') {
          const hb = hit.object.userData?.hitbox || { ownerId: 'unknown', zone: 'body', figure: null };
          const style = getBounceStyle(p.bounces);

          if (p.bounces === 0) {
            // 0反射＝ダメージ0！キャラにはペンキが付かず弾かれるだけ（色も白は使わずパステルリング）
            sound.playPlasticDeflect(distToListener);
            this.spawnBounceRing(hit.point, hit.normal, p.inkColor, 1.9);
            if (onHit) {
              onHit({
                ownerId: p.ownerId,
                targetOwnerId: hb.ownerId,
                zone: hb.zone,
                bounces: 0,
                damage: 0,
                paintColor: p.inkColor,
                hitObject: hit.object,
                targetFigure: hb.figure,
                point: hit.point,
                normal: hit.normal,
                weapon: p.weapon,
                isLocalAuthoritative: p.isLocalAuthoritative,
              });
            }
          } else {
            // 1反射以上＝ダメージ発生！キャラの当たった箇所に自分のパステルインクがベチャッと付く！
            let dmg = Math.round(p.weapon.baseDamage * style.dmgMult);
            if (hb.zone === 'head') {
              dmg = Math.round(dmg * p.weapon.headMult);
            }
            if (p.weapon.instantKillBounce !== null && p.bounces >= p.weapon.instantKillBounce) {
              dmg = 999;
            }

            sound.playPaintSplat(distToListener);
            this.spawnPaintSplash(hit.point, hit.normal, p.inkColor, 22, 7.2);
            this.spawnBounceRing(hit.point, hit.normal, p.inkColor, 3.6);

            if (p.isLocalAuthoritative && hb.figure) {
              hb.figure.applyPaintSplat({
                hitMesh: hit.object,
                point: hit.point,
                normal: hit.normal,
                colorHex: p.inkColor,
              });
            }

            if (onHit) {
              onHit({
                ownerId: p.ownerId,
                targetOwnerId: hb.ownerId,
                zone: hb.zone,
                bounces: p.bounces,
                damage: dmg,
                paintColor: p.inkColor,
                hitObject: hit.object,
                targetFigure: hb.figure,
                point: hit.point,
                normal: hit.normal,
                weapon: p.weapon,
                isLocalAuthoritative: p.isLocalAuthoritative,
              });
            }
          }
          alive = false;
          break;
        }

        // ===== アリーナ（床・壁・天井・積み木・ブロック・本・鏡）への着弾 =====
        // 跳弾点でも最終着弾点でも、着弾したその場所にパステルカラーのリアルペンキが付着！
        const splatDiam = getWeaponSplatDiameter(p.weapon, p.bounces);
        if (onSurfacePaint) {
          onSurfacePaint({
            point: hit.point,
            normal: hit.normal,
            hitObject: hit.object,
            colorHex: p.inkColor,
            ownerId: p.ownerId,
            diameter: splatDiam,
          });
        }

        const isBubble = p.projectileType === 'bubble';
        if (p.bounces >= p.weapon.maxBounces) {
          sound.playPaintSplat(distToListener);
          this.spawnPaintSplash(hit.point, hit.normal, p.inkColor, isBubble ? 26 : 14, isBubble ? 7.6 : 5.2);
          this.spawnBounceRing(hit.point, hit.normal, p.inkColor, isBubble ? 5.2 : 2.6);
          this._trySplashDamage(p, hit.point, hit.normal, targetInfo, onHit);
          alive = false;
          break;
        }

        // すでに1回以上反射していた弾が壁・床に当たった場合も、すぐそばの敵に飛沫ダメージ判定
        if (p.bounces >= 1) {
          this._trySplashDamage(p, hit.point, hit.normal, targetInfo, onHit);
        }

        // 反射！回数アップ・弾速アップ・発光ブースト（インク色はパステルカラー維持）
        p.bounces += 1;
        const newStyle = getBounceStyle(p.bounces);
        p.speed = p.weapon.projectileSpeed * (isBubble ? (0.95 + Math.min(p.bounces, 3) * 0.1) : newStyle.speedMult);
        p.mat.emissiveIntensity = 0.45 + Math.min(p.bounces, 3) * 0.28;

        sound.playBounce(p.bounces, distToListener);
        this.spawnBounceRing(hit.point, hit.normal, p.inkColor, (isBubble ? 4.4 : 2.8) + p.bounces * 0.45);
        this.spawnPaintSplash(hit.point, hit.normal, p.inkColor, isBubble ? 20 : 11, isBubble ? 6.8 : 5.0);

        p.dir.reflect(hit.normal).normalize();
        p.pos.copy(hit.point).addScaledVector(hit.normal, 0.03);
        // スマート・バウンス（1反射以上限定・武器ごとの角度で敵へ吸い寄せ）
        this._applySmartBounce(p.pos, p.dir, targetInfo, arenaMeshes, p.weapon.smartBounceAngle || 14);
        remaining = Math.max(0, remaining - hit.distance);
      }

      if (!alive) {
        this._removeProjectile(i);
      } else {
        p.mesh.position.copy(p.pos);
        if (p.projectileType === 'disc') {
          p.spin += dt * 24;
          p.mesh.rotation.set(0.15, p.spin, 0.12);
        } else {
          p.mesh.quaternion.setFromUnitVectors(this._yAxis, p.dir);
        }
      }
    }

    // トレイルフェード
    for (let i = this.trails.length - 1; i >= 0; i--) {
      const t = this.trails[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.scene.remove(t.mesh);
        t.geo.dispose();
        t.mat.dispose();
        this.trails.splice(i, 1);
      } else {
        t.mat.opacity = (t.life / t.maxLife) * 0.85;
      }
    }

    // ペンキ液滴パーティクル更新
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.scene.remove(pt.mesh);
        pt.mat.dispose();
        this.particles.splice(i, 1);
      } else {
        pt.vel.y -= pt.gravity * dt;
        pt.mesh.position.addScaledVector(pt.vel, dt);
        pt.mat.opacity = pt.life / pt.maxLife;
      }
    }

    // リングエフェクト更新
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        r.mat.dispose();
        this.rings.splice(i, 1);
      } else {
        const prog = 1 - r.life / r.maxLife;
        r.mesh.scale.setScalar(1 + prog * r.maxScale);
        r.mat.opacity = (1 - prog) * 0.85;
      }
    }
  }

  _removeProjectile(idx) {
    const p = this.projectiles[idx];
    this.scene.remove(p.mesh);
    p.mat.dispose();
    this.projectiles.splice(idx, 1);
  }

  clearAll() {
    while (this.projectiles.length > 0) this._removeProjectile(this.projectiles.length - 1);
  }
}
