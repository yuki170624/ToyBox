import * as THREE from 'three';
import { WEAPONS, getBounceStyle, PASTEL_PALETTE } from './constants.js';
import { raycastProjectileStep } from './physics.js';
import { sound } from './audio.js';

export const VFX_CFG = {
  MUZZLE_FLASH_DURATION: 0.05,
  MUZZLE_SPRITE_POOL: 8,
  MUZZLE_LIGHT_POOL: 2,
  MUZZLE_LIGHT_INTENSITY: 2.3,
  MUZZLE_LIGHT_DISTANCE: 5.8,
  MUZZLE_MIST_COUNT: 7,

  TRAIL_POOL_MAX: 150,
  DROPLET_POOL_MAX: 190,
  RING_POOL_MAX: 44,
  STAR_POOL_MAX: 56,

  // 反射回数別（0, 1, 2, 3+）の帯トレーサー太さ・不透明度・寿命
  TRAIL_WIDTH_BY_BOUNCE: [0.052, 0.092, 0.135, 0.178],
  TRAIL_OPACITY_BY_BOUNCE: [0.5, 0.86, 0.96, 1.0],
  TRAIL_LIFE_BY_BOUNCE: [0.22, 0.44, 0.56, 0.68],

  // 反射回数別（1, 2, 3+）の反射点飛沫・星型パーティクル
  BOUNCE_SPLASH_COUNT: [0, 8, 15, 22],
  BOUNCE_STAR_COUNT: 9,
  DROPLET_GRAVITY: 13.0,
};

const _muzzleFwd = new THREE.Vector3();
const _trailMid = new THREE.Vector3();
const _trailDir = new THREE.Vector3();
const _splashNorm = new THREE.Vector3();
const _splashGrav = new THREE.Vector3();
const _ringNorm = new THREE.Vector3();
const _ringQuat = new THREE.Quaternion();
const _starNorm = new THREE.Vector3();
const _smartToTarget = new THREE.Vector3();
const _stepNextPos = new THREE.Vector3();
const _hitGravDir = new THREE.Vector3();
const _c1 = new THREE.Color();
const _cWhite = new THREE.Color(0xffffff);
const _yAxis = new THREE.Vector3(0, 1, 0);
const _zAxis = new THREE.Vector3(0, 0, 1);

let _sharedRibbonGeo = null;
let _sharedRibbonTex = null;
let _sharedMuzzleTex = null;
let _sharedStarTex = null;

/**
 * 2枚直交クロス平面の帯状トレーサージオメトリ（Y: -0.5〜+0.5、V: 0[末尾]→1[先端]）
 */
function getRibbonGeometry() {
  if (_sharedRibbonGeo) return _sharedRibbonGeo;
  const positions = new Float32Array([
    // 平面1（XY面）
    -0.5, -0.5, 0,   0.5, -0.5, 0,   0.5,  0.5, 0,
    -0.5, -0.5, 0,   0.5,  0.5, 0,  -0.5,  0.5, 0,
    // 平面2（ZY面）
     0, -0.5, -0.5,  0, -0.5,  0.5,  0,  0.5,  0.5,
     0, -0.5, -0.5,  0,  0.5,  0.5,  0,  0.5, -0.5,
  ]);
  const uvs = new Float32Array([
    0, 0,  1, 0,  1, 1,
    0, 0,  1, 1,  0, 1,
    0, 0,  1, 0,  1, 1,
    0, 0,  1, 1,  0, 1,
  ]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  _sharedRibbonGeo = geo;
  return geo;
}

/**
 * 末尾が滑らかにフェードし、中心にツヤのある芯が通った帯トレーサーテクスチャ
 */
function getRibbonTexture() {
  if (_sharedRibbonTex) return _sharedRibbonTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(64, 128);
  const data = img.data;

  for (let y = 0; y < 128; y++) {
    // Canvas y=0 が UV v=1（先端）、y=127 が UV v=0（末尾）
    const v = 1 - y / 127;
    const lenAlpha = Math.pow(v, 1.35) * Math.min(1, (1 - v) * 14 + 0.35);
    for (let x = 0; x < 64; x++) {
      const u = x / 63;
      const edge = 1 - Math.abs(u * 2 - 1);
      const radial = Math.pow(Math.max(0, edge), 1.45);
      const alpha = Math.max(0, Math.min(1, lenAlpha * radial));
      const idx = (y * 64 + x) * 4;
      data[idx] = 255;
      data[idx + 1] = 255;
      data[idx + 2] = 255;
      data[idx + 3] = Math.round(alpha * 255);
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _sharedRibbonTex = tex;
  return tex;
}

/**
 * マズルフラッシュ発光スプライト用テクスチャ（柔らかい中心グロー＋放射フレア）
 */
function getMuzzleFlashTexture() {
  if (_sharedMuzzleTex) return _sharedMuzzleTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);

  // 中心の強い発光コア
  const rad = ctx.createRadialGradient(64, 64, 2, 64, 64, 60);
  rad.addColorStop(0, 'rgba(255,255,255,1)');
  rad.addColorStop(0.24, 'rgba(255,244,210,0.92)');
  rad.addColorStop(0.55, 'rgba(255,205,130,0.38)');
  rad.addColorStop(1, 'rgba(255,180,90,0)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, 128, 128);

  // 6方向のソフトな光の筋
  ctx.save();
  ctx.translate(64, 64);
  for (let i = 0; i < 6; i++) {
    ctx.rotate(Math.PI / 3);
    const g = ctx.createLinearGradient(0, 0, 56, 0);
    g.addColorStop(0, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.55, 'rgba(255,235,190,0.32)');
    g.addColorStop(1, 'rgba(255,210,140,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(56, 0);
    ctx.lineTo(0, 6);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _sharedMuzzleTex = tex;
  return tex;
}

/**
 * 3反射以上の跳弾スパークル用・光る星型パーティクルテクスチャ
 */
function getStarSparkleTexture() {
  if (_sharedStarTex) return _sharedStarTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 128, 128);

  const glow = ctx.createRadialGradient(64, 64, 2, 64, 64, 52);
  glow.addColorStop(0, 'rgba(255,255,255,1)');
  glow.addColorStop(0.3, 'rgba(255,255,255,0.58)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 128, 128);

  // 4芒星（上品な光学ハイライト星）
  ctx.save();
  ctx.translate(64, 64);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI) / 4;
    const r = i % 2 === 0 ? 58 : 13;
    const x = Math.cos(ang) * r;
    const y = Math.sin(ang) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _sharedStarTex = tex;
  return tex;
}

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
    const yellowMat = makeToyPlastic(0xffd438, 0.18);
    addPart(new THREE.CapsuleGeometry(0.072, 0.38, 10, 16), bodyMat, 0, 0.035, -0.14, Math.PI / 2);
    addPart(new THREE.BoxGeometry(0.095, 0.12, 0.24), whitePlastic, 0, -0.01, 0.22);
    addPart(new THREE.CapsuleGeometry(0.035, 0.14, 8, 12), darkMat, 0, -0.1, 0.06, 0.28);
    addPart(new THREE.CapsuleGeometry(0.052, 0.22, 8, 14), accentMat, 0, -0.055, -0.34, Math.PI / 2);
    addPart(new THREE.BoxGeometry(0.115, 0.045, 0.16), yellowMat, 0, -0.055, -0.34);
    addPart(new THREE.CapsuleGeometry(0.055, 0.15, 10, 16), tankLiquidMat, 0, 0.14, -0.12, Math.PI / 2);
    addPart(new THREE.CapsuleGeometry(0.064, 0.17, 10, 16), glassMat, 0, 0.14, -0.12, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.048, 0.052, 0.28, 16), whitePlastic, 0, 0.045, -0.45, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.078, 0.052, 0.11, 16), muzzleMat, 0, 0.045, -0.61, Math.PI / 2);
    muzzlePos.set(0, 0.045, -0.68);
  } else if (cfg.id === 'launcher') {
    addPart(new THREE.CylinderGeometry(0.098, 0.092, 0.44, 18), bodyMat, 0, 0.04, -0.18, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.106, 0.106, 0.12, 18), accentMat, 0, 0.04, -0.04, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.106, 0.106, 0.09, 18), accentMat, 0, 0.04, -0.34, Math.PI / 2);
    addPart(new THREE.CapsuleGeometry(0.036, 0.14, 8, 12), darkMat, 0, -0.11, 0.02, 0.22);
    addPart(new THREE.CapsuleGeometry(0.032, 0.11, 8, 12), accentMat, 0, -0.1, -0.26, -0.18);
    addPart(new THREE.SphereGeometry(0.095, 16, 14), tankLiquidMat, 0, 0.165, -0.16);
    addPart(new THREE.SphereGeometry(0.108, 16, 14), glassMat, 0, 0.165, -0.16);
    addPart(new THREE.CylinderGeometry(0.125, 0.088, 0.14, 18), muzzleMat, 0, 0.04, -0.46, Math.PI / 2);
    addPart(new THREE.TorusGeometry(0.118, 0.018, 10, 20), whitePlastic, 0, 0.04, -0.52);
    muzzlePos.set(0, 0.04, -0.56);
  } else if (cfg.id === 'disc') {
    addPart(new THREE.BoxGeometry(0.22, 0.085, 0.44), bodyMat, 0, 0.03, -0.16);
    addPart(new THREE.CapsuleGeometry(0.046, 0.36, 8, 14), accentMat, -0.105, 0.03, -0.16, Math.PI / 2);
    addPart(new THREE.CapsuleGeometry(0.046, 0.36, 8, 14), accentMat, 0.105, 0.03, -0.16, Math.PI / 2);
    addPart(new THREE.CapsuleGeometry(0.034, 0.14, 8, 12), darkMat, 0, -0.095, 0.02, 0.25);
    addPart(new THREE.CylinderGeometry(0.088, 0.088, 0.045, 20), tankLiquidMat, 0, 0.1, -0.12);
    addPart(new THREE.CylinderGeometry(0.102, 0.102, 0.058, 20), glassMat, 0, 0.1, -0.12);
    addPart(new THREE.BoxGeometry(0.24, 0.068, 0.1), muzzleMat, 0, 0.03, -0.42);
    addPart(new THREE.BoxGeometry(0.18, 0.022, 0.05), darkMat, 0, 0.03, -0.455);
    muzzlePos.set(0, 0.03, -0.5);
  } else {
    addPart(new THREE.CapsuleGeometry(0.064, 0.34, 10, 16), bodyMat, 0, 0.03, -0.12, Math.PI / 2);
    addPart(new THREE.BoxGeometry(0.26, 0.085, 0.18), accentMat, 0, 0.035, -0.34);
    addPart(new THREE.CapsuleGeometry(0.035, 0.14, 8, 12), darkMat, 0, -0.1, 0.04, 0.24);
    addPart(new THREE.CapsuleGeometry(0.042, 0.14, 8, 14), tankLiquidMat, -0.085, 0.11, -0.14, Math.PI / 2);
    addPart(new THREE.CapsuleGeometry(0.05, 0.16, 8, 14), glassMat, -0.085, 0.11, -0.14, Math.PI / 2);
    addPart(new THREE.CapsuleGeometry(0.042, 0.14, 8, 14), tankLiquidMat, 0.085, 0.11, -0.14, Math.PI / 2);
    addPart(new THREE.CapsuleGeometry(0.05, 0.16, 8, 14), glassMat, 0.085, 0.11, -0.14, Math.PI / 2);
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
  const bounceGrowth = weapon.id === 'ar' ? 0.55 : 0.24;
  return base + Math.min(bounces, 4) * bounceGrowth;
}

/**
 * ペイントボール弾・帯状フェードトレーサー・マズルフラッシュ・反射エスカレートVFX・ペンキ飛沫マネージャー
 * - 全パーティクル・トレーサー・リング・星・マズルライトを固定プール管理（SHOTGUN 6発でも 60fps 安定）
 * - モード関係なく白インクは一切使わず、各プレイヤー／チームのパステルカラーを使用
 */
export class ProjectileManager {
  constructor(scene) {
    this.scene = scene;
    this.projectiles = [];

    // 通常弾・バブル弾・回転フリスビー円盤弾
    this._ballGeo = new THREE.SphereGeometry(0.036, 12, 10);
    this._bubbleGeo = new THREE.SphereGeometry(0.082, 14, 12);
    this._discGeo = new THREE.CylinderGeometry(0.115, 0.115, 0.022, 18);
    this._dropletGeo = new THREE.SphereGeometry(0.042, 8, 8);
    this._ringGeo = new THREE.RingGeometry(0.085, 0.165, 24);
    this._ribbonGeo = getRibbonGeometry();

    const ribbonTex = getRibbonTexture();
    const muzzleTex = getMuzzleFlashTexture();
    const starTex = getStarSparkleTexture();

    // 1. 帯状フェードトレーサー プール
    this._trailPool = [];
    this._trailCursor = 0;
    for (let i = 0; i < VFX_CFG.TRAIL_POOL_MAX; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x72e8b7,
        map: ribbonTex,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this._ribbonGeo, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this._trailPool.push({
        active: false,
        mesh,
        mat,
        life: 0,
        maxLife: 0.3,
        baseOpacity: 0.85,
        baseWidth: 0.08,
        length: 1,
      });
    }

    // 2. ペンキ飛沫＆マズル霧パーティクル プール
    this._dropletPool = [];
    this._dropletCursor = 0;
    for (let i = 0; i < VFX_CFG.DROPLET_POOL_MAX; i++) {
      const mat = new THREE.MeshPhysicalMaterial({
        color: 0x72e8b7,
        roughness: 0.05,
        clearcoat: 1.0,
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this._dropletGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this._dropletPool.push({
        active: false,
        mesh,
        mat,
        vel: new THREE.Vector3(),
        grav: new THREE.Vector3(0, -VFX_CFG.DROPLET_GRAVITY, 0),
        drag: 0,
        baseScale: 1,
        life: 0,
        maxLife: 0.5,
      });
    }

    // 3. 反射リング プール
    this._ringPool = [];
    this._ringCursor = 0;
    for (let i = 0; i < VFX_CFG.RING_POOL_MAX; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x72e8b7,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this._ringGeo, mat);
      mesh.visible = false;
      this.scene.add(mesh);
      this._ringPool.push({
        active: false,
        mesh,
        mat,
        life: 0,
        maxLife: 0.3,
        maxScale: 3.0,
        baseOpacity: 0.88,
      });
    }

    // 4. 3反射以上の光る星型パーティクル プール
    this._starPool = [];
    this._starCursor = 0;
    for (let i = 0; i < VFX_CFG.STAR_POOL_MAX; i++) {
      const mat = new THREE.SpriteMaterial({
        map: starTex,
        color: 0xffffff,
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.scene.add(sprite);
      this._starPool.push({
        active: false,
        sprite,
        mat,
        vel: new THREE.Vector3(),
        spin: 0,
        baseSize: 0.3,
        life: 0,
        maxLife: 0.42,
      });
    }

    // 5. マズルフラッシュ 発光スプライト プール（0.05秒）
    this._muzzleSpritePool = [];
    this._muzzleSpriteCursor = 0;
    for (let i = 0; i < VFX_CFG.MUZZLE_SPRITE_POOL; i++) {
      const mat = new THREE.SpriteMaterial({
        map: muzzleTex,
        color: 0xff6b1a,
        transparent: true,
        opacity: 1,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      sprite.visible = false;
      this.scene.add(sprite);
      this._muzzleSpritePool.push({
        active: false,
        sprite,
        mat,
        life: 0,
        maxLife: VFX_CFG.MUZZLE_FLASH_DURATION,
        baseSize: 0.38,
      });
    }

    // 6. マズルフラッシュ PointLight プール（同時最大2個）
    this._muzzleLightPool = [];
    for (let i = 0; i < VFX_CFG.MUZZLE_LIGHT_POOL; i++) {
      const light = new THREE.PointLight(0xff6b1a, 0, VFX_CFG.MUZZLE_LIGHT_DISTANCE, 2);
      light.visible = false;
      this.scene.add(light);
      this._muzzleLightPool.push({
        active: false,
        light,
        life: 0,
        maxLife: VFX_CFG.MUZZLE_FLASH_DURATION,
        peakIntensity: VFX_CFG.MUZZLE_LIGHT_INTENSITY,
      });
    }
  }

  _acquireSlot(pool, cursorKey) {
    const len = pool.length;
    for (let i = 0; i < len; i++) {
      const idx = (this[cursorKey] + i) % len;
      if (!pool[idx].active) {
        this[cursorKey] = (idx + 1) % len;
        return pool[idx];
      }
    }
    const idx = this[cursorKey] % len;
    this[cursorKey] = (idx + 1) % len;
    return pool[idx];
  }

  /**
   * マズルフラッシュ（武器別 muzzleColor の 0.05秒発光スプライト＋最大2個のPointLight＋パステルペンキ霧）
   */
  spawnMuzzleFlash({ position, dir, weaponId, inkColor = PASTEL_PALETTE[0].hex, isFirstPerson = false }) {
    if (!position) return;
    const weapon = WEAPONS.find((w) => w.id === weaponId) || WEAPONS[0];
    const muzzleColor = weapon.muzzleColor ?? 0xff6b1a;
    const inkHex = typeof inkColor === 'number' ? inkColor : PASTEL_PALETTE[0].hex;

    const fwd = _muzzleFwd.copy(dir || _zAxis).normalize();

    // 発光スプライト（0.05秒）
    const sp = this._acquireSlot(this._muzzleSpritePool, '_muzzleSpriteCursor');
    sp.active = true;
    sp.life = VFX_CFG.MUZZLE_FLASH_DURATION;
    sp.maxLife = VFX_CFG.MUZZLE_FLASH_DURATION;
    const sizeMult = weapon.id === 'shotgun' || weapon.id === 'launcher' ? 1.35 : weapon.id === 'sniper' ? 1.25 : 1.0;
    sp.baseSize = (isFirstPerson ? 0.3 : 0.44) * sizeMult;
    // HDRブルーム（threshold 1.02）に美しく乗るよう高輝度発光値へ引き上げ
    sp.mat.color.setHex(muzzleColor).multiplyScalar(1.65);
    sp.mat.rotation = Math.random() * Math.PI * 2;
    sp.mat.opacity = 1.0;
    sp.sprite.position.copy(position).addScaledVector(fwd, isFirstPerson ? 0.05 : 0.07);
    sp.sprite.scale.set(sp.baseSize, sp.baseSize, 1);
    sp.sprite.visible = true;

    // プール化 PointLight（同時最大2個：空きが無ければ残り寿命が最短のライトを再利用）
    let lSlot = this._muzzleLightPool[0];
    for (let i = 0; i < this._muzzleLightPool.length; i++) {
      const cand = this._muzzleLightPool[i];
      if (!cand.active) {
        lSlot = cand;
        break;
      }
      if (cand.life < lSlot.life) lSlot = cand;
    }
    lSlot.active = true;
    lSlot.life = VFX_CFG.MUZZLE_FLASH_DURATION;
    lSlot.maxLife = VFX_CFG.MUZZLE_FLASH_DURATION;
    lSlot.peakIntensity = VFX_CFG.MUZZLE_LIGHT_INTENSITY * sizeMult;
    lSlot.light.color.setHex(muzzleColor);
    lSlot.light.intensity = lSlot.peakIntensity;
    lSlot.light.position.copy(position).addScaledVector(fwd, 0.14);
    lSlot.light.visible = true;

    // パステル色の小さなペンキ霧パーティクルを銃口からシュッと飛ばす
    const mistCount = weapon.id === 'shotgun' || weapon.id === 'wave'
      ? VFX_CFG.MUZZLE_MIST_COUNT + 3
      : VFX_CFG.MUZZLE_MIST_COUNT;
    for (let i = 0; i < mistCount; i++) {
      const pt = this._acquireSlot(this._dropletPool, '_dropletCursor');
      pt.active = true;
      pt.mat.color.setHex(inkHex);
      pt.mat.opacity = 0.88;
      pt.baseScale = (isFirstPerson ? 0.28 : 0.36) + Math.random() * 0.28;
      pt.mesh.scale.setScalar(pt.baseScale);
      pt.mesh.position.copy(position).addScaledVector(fwd, 0.04 + Math.random() * 0.08);
      pt.vel.set(
        fwd.x + (Math.random() - 0.5) * 0.9,
        fwd.y + (Math.random() - 0.5) * 0.9,
        fwd.z + (Math.random() - 0.5) * 0.9
      ).normalize().multiplyScalar((isFirstPerson ? 2.8 : 4.2) * (0.55 + Math.random() * 0.85));
      pt.grav.set(0, -1.8, 0);
      pt.drag = 6.5;
      pt.maxLife = 0.16 + Math.random() * 0.14;
      pt.life = pt.maxLife;
      pt.mesh.visible = true;
    }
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
      mesh.quaternion.setFromUnitVectors(_yAxis, normDir);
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

  /**
   * 反射回数に応じて太く明るくなる帯状フェードトレーサー（プールから取得・new ゼロ）
   */
  _addTrailSegment(start, end, bounces, colorHex) {
    const dist = start.distanceTo(end);
    if (dist < 0.025) return;

    const slot = this._acquireSlot(this._trailPool, '_trailCursor');
    const bIdx = Math.min(bounces, 3);
    const width = VFX_CFG.TRAIL_WIDTH_BY_BOUNCE[bIdx];
    const baseOpacity = VFX_CFG.TRAIL_OPACITY_BY_BOUNCE[bIdx];
    const maxLife = VFX_CFG.TRAIL_LIFE_BY_BOUNCE[bIdx];

    // パステルカラーを維持しつつ反射回数が増えるほど輝度をわずかに高める（白インク化はさせない）
    // 明るい壁・床の上でもパステル色が白飛びせずくっきり見えるよう NormalBlending を維持
    _c1.setHex(colorHex);
    if (bIdx >= 2) {
      _c1.lerp(_cWhite, bIdx >= 3 ? 0.22 : 0.12);
    }
    slot.mat.color.copy(_c1);
    slot.mat.opacity = baseOpacity;

    _trailMid.copy(start).add(end).multiplyScalar(0.5);
    _trailDir.copy(end).sub(start).divideScalar(dist);
    slot.mesh.position.copy(_trailMid);
    slot.mesh.quaternion.setFromUnitVectors(_yAxis, _trailDir);
    slot.mesh.scale.set(width, dist, width);
    slot.mesh.visible = true;

    slot.active = true;
    slot.life = maxLife;
    slot.maxLife = maxLife;
    slot.baseOpacity = baseOpacity;
    slot.baseWidth = width;
    slot.length = dist;
  }

  /**
   * ぷるんとしたパステルカラーのペンキ飛沫ドロップレット（プール管理・任意重力対応）
   */
  spawnPaintSplash(point, normal, colorHex, count = 12, speed = 5.6, gravityDir = null) {
    const n = _splashNorm.copy(normal || _yAxis).normalize();
    // 重力方向：未指定時は着弾面法線から自然な飛沫アーチ（面へ軽く引き戻すor下方向）
    if (gravityDir && gravityDir.lengthSq() > 0.01) {
      _splashGrav.copy(gravityDir).normalize().multiplyScalar(VFX_CFG.DROPLET_GRAVITY);
    } else {
      _splashGrav.set(0, -VFX_CFG.DROPLET_GRAVITY, 0);
    }

    const capped = Math.min(count, 28);
    for (let i = 0; i < capped; i++) {
      const pt = this._acquireSlot(this._dropletPool, '_dropletCursor');
      pt.active = true;
      pt.mat.color.setHex(colorHex);
      pt.mat.opacity = 1;
      pt.baseScale = 0.58 + Math.random() * 1.05;
      pt.mesh.scale.setScalar(pt.baseScale);
      pt.mesh.position.copy(point);

      pt.vel.set(
        (Math.random() - 0.5) * 2,
        (Math.random() - 0.5) * 2,
        (Math.random() - 0.5) * 2
      );
      if (pt.vel.lengthSq() < 0.001) pt.vel.copy(n);
      pt.vel.normalize();
      if (pt.vel.dot(n) < 0) pt.vel.reflect(n);
      pt.vel.multiplyScalar(speed * (0.4 + Math.random() * 0.9));
      pt.grav.copy(_splashGrav);
      pt.drag = 0.8;
      pt.maxLife = 0.34 + Math.random() * 0.24;
      pt.life = pt.maxLife;
      pt.mesh.visible = true;
    }
  }

  spawnBounceRing(point, normal, colorHex, maxScale = 3.0, opacity = 0.88, duration = 0.28) {
    const slot = this._acquireSlot(this._ringPool, '_ringCursor');
    slot.active = true;
    slot.life = duration;
    slot.maxLife = duration;
    slot.maxScale = maxScale;
    slot.baseOpacity = opacity;
    slot.mat.color.setHex(colorHex);
    slot.mat.opacity = opacity;

    _ringNorm.copy(normal || _zAxis).normalize();
    slot.mesh.position.copy(point).addScaledVector(_ringNorm, 0.03);
    _ringQuat.setFromUnitVectors(_zAxis, _ringNorm);
    slot.mesh.quaternion.copy(_ringQuat);
    slot.mesh.scale.setScalar(1);
    slot.mesh.visible = true;
  }

  /**
   * 3反射以上で飛び出す光る星型パーティクル（プール管理）
   */
  spawnStarBurst(point, normal, colorHex, count = VFX_CFG.BOUNCE_STAR_COUNT) {
    const n = _starNorm.copy(normal || _yAxis).normalize();
    // 3反射以上の星型スパークルのみ上品にブルームさせるHDR輝度
    _c1.setHex(colorHex).lerp(_cWhite, 0.32).multiplyScalar(1.42);

    for (let i = 0; i < count; i++) {
      const st = this._acquireSlot(this._starPool, '_starCursor');
      st.active = true;
      st.mat.color.copy(_c1);
      st.mat.opacity = 1.0;
      st.mat.rotation = Math.random() * Math.PI * 2;
      st.spin = (Math.random() > 0.5 ? 1 : -1) * (4.5 + Math.random() * 6.5);
      st.baseSize = 0.26 + Math.random() * 0.28;
      st.sprite.position.copy(point).addScaledVector(n, 0.06);
      st.sprite.scale.set(st.baseSize, st.baseSize, 1);
      st.sprite.visible = true;

      st.vel.set(
        (Math.random() - 0.5) * 2,
        (Math.random() - 0.5) * 2,
        (Math.random() - 0.5) * 2
      );
      if (st.vel.lengthSq() < 0.001) st.vel.copy(n);
      st.vel.normalize();
      if (st.vel.dot(n) < 0.1) st.vel.addScaledVector(n, 0.8).normalize();
      st.vel.multiplyScalar(3.4 + Math.random() * 5.2);

      st.maxLife = 0.3 + Math.random() * 0.22;
      st.life = st.maxLife;
    }
  }

  /**
   * 反射回数に応じたエスカレート演出：
   * 1回目: 小さな飛沫
   * 2回目: 飛沫＋リング（＋内リング）
   * 3回目以上: 大きな飛沫＋二重リング＋光る星型パーティクル
   */
  _spawnEscalatedBounceVfx(point, normal, bounces, colorHex, isBubble, gravityDir) {
    const level = Math.max(1, Math.min(bounces, 3));
    const bubbleMult = isBubble ? 1.45 : 1.0;

    if (level === 1) {
      const cnt = Math.round(VFX_CFG.BOUNCE_SPLASH_COUNT[1] * bubbleMult);
      this.spawnPaintSplash(point, normal, colorHex, cnt, isBubble ? 5.8 : 4.5, gravityDir);
      if (isBubble) {
        this.spawnBounceRing(point, normal, colorHex, 2.8, 0.65, 0.22);
      }
    } else if (level === 2) {
      const cnt = Math.round(VFX_CFG.BOUNCE_SPLASH_COUNT[2] * bubbleMult);
      this.spawnPaintSplash(point, normal, colorHex, cnt, isBubble ? 6.8 : 5.6, gravityDir);
      this.spawnBounceRing(point, normal, colorHex, (isBubble ? 4.4 : 3.4), 0.92, 0.3);
    } else {
      const cnt = Math.round(VFX_CFG.BOUNCE_SPLASH_COUNT[3] * bubbleMult);
      this.spawnPaintSplash(point, normal, colorHex, cnt, isBubble ? 7.8 : 6.6, gravityDir);
      this.spawnBounceRing(point, normal, colorHex, (isBubble ? 5.6 : 4.4) + Math.min(bounces - 3, 2) * 0.5, 0.98, 0.36);
      this.spawnBounceRing(point, normal, colorHex, (isBubble ? 3.2 : 2.5), 0.85, 0.22);
      this.spawnStarBurst(point, normal, colorHex, VFX_CFG.BOUNCE_STAR_COUNT + Math.min(bounces - 3, 2) * 3);
    }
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

    const toTarget = targetInfo.center.clone().sub(hitPoint);
    if (toTarget.lengthSq() > 1e-6) toTarget.normalize();
    else toTarget.copy(p.dir);

    if (targetInfo.figure) {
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
        incomingDir: toTarget,
        weapon: p.weapon,
        isLocalAuthoritative: p.isLocalAuthoritative,
      });
    }
  }

  /**
   * スマート・バウンス（跳弾マグネット補正）
   */
  _applySmartBounce(bouncePoint, reflectedDir, targetInfo, arenaMeshes, smartAngleDeg = 14) {
    if (!targetInfo || !targetInfo.alive) return;
    const isHoming = smartAngleDeg >= 22;
    const maxDist = isHoming ? 56 : 44;
    const toTarget = _smartToTarget.copy(targetInfo.center).sub(bouncePoint);
    const dist = toTarget.length();
    if (dist < 0.8 || dist > maxDist) return;
    toTarget.divideScalar(dist);

    const cosLimit = Math.cos((smartAngleDeg * Math.PI) / 180);
    const cosAngle = reflectedDir.dot(toTarget);
    if (cosAngle < cosLimit) return;

    const wallCheck = raycastProjectileStep(bouncePoint, toTarget, dist - 0.35, arenaMeshes, null);
    if (wallCheck) return;

    reflectedDir.lerp(toTarget, isHoming ? 0.92 : 0.82).normalize();
  }

  /**
   * 毎フレーム更新
   * getTargetInfo(ownerId) => { alive, center, ownerId, figure, up? } | null
   */
  update(dt, arenaMeshes, getTargets, listenerPos, onHit, onSurfacePaint, getTargetInfo = null, defaultGravityDir = null) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this._removeProjectile(i);
        continue;
      }

      // BUBBLE LAUNCHER 固有能力：放物線重力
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
          const nextPos = _stepNextPos.copy(p.pos).addScaledVector(p.dir, remaining);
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
          const hitGravDir = targetInfo?.up ? _hitGravDir.copy(targetInfo.up).negate() : defaultGravityDir;

          if (p.bounces === 0) {
            sound.playPlasticDeflect(distToListener, hit.point);
            this.spawnBounceRing(hit.point, hit.normal, p.inkColor, 1.8, 0.7, 0.2);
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
                incomingDir: p.dir.clone(),
                weapon: p.weapon,
                isLocalAuthoritative: p.isLocalAuthoritative,
              });
            }
          } else {
            let dmg = Math.round(p.weapon.baseDamage * style.dmgMult);
            if (hb.zone === 'head') {
              dmg = Math.round(dmg * p.weapon.headMult);
            }
            if (p.weapon.instantKillBounce !== null && p.bounces >= p.weapon.instantKillBounce) {
              dmg = 999;
            }

            sound.playPaintSplat(distToListener, hit.point);
            this.spawnPaintSplash(hit.point, hit.normal, p.inkColor, 18 + Math.min(p.bounces, 3) * 3, 6.8, hitGravDir);
            this.spawnBounceRing(hit.point, hit.normal, p.inkColor, 3.2 + Math.min(p.bounces, 3) * 0.45);
            if (p.bounces >= 2 || hb.zone === 'head') {
              this.spawnStarBurst(hit.point, hit.normal, p.inkColor, hb.zone === 'head' ? 9 : 6);
            }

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
                incomingDir: p.dir.clone(),
                weapon: p.weapon,
                isLocalAuthoritative: p.isLocalAuthoritative,
              });
            }
          }
          alive = false;
          break;
        }

        // ===== アリーナへの着弾 =====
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
          sound.playPaintSplat(distToListener, hit.point);
          this.spawnPaintSplash(hit.point, hit.normal, p.inkColor, isBubble ? 22 : 12, isBubble ? 7.2 : 5.0, defaultGravityDir);
          this.spawnBounceRing(hit.point, hit.normal, p.inkColor, isBubble ? 4.8 : 2.5);
          this._trySplashDamage(p, hit.point, hit.normal, targetInfo, onHit);
          alive = false;
          break;
        }

        if (p.bounces >= 1) {
          this._trySplashDamage(p, hit.point, hit.normal, targetInfo, onHit);
        }

        // 反射！回数アップ・弾速アップ・発光ブースト・見た目＆音の連動エスカレート
        p.bounces += 1;
        const newStyle = getBounceStyle(p.bounces);
        p.speed = p.weapon.projectileSpeed * (isBubble ? (0.95 + Math.min(p.bounces, 3) * 0.1) : newStyle.speedMult);
        p.mat.emissiveIntensity = 0.45 + Math.min(p.bounces, 3) * 0.32;

        sound.playBounce(p.bounces, distToListener, hit.point);
        this._spawnEscalatedBounceVfx(hit.point, hit.normal, p.bounces, p.inkColor, isBubble, defaultGravityDir);

        p.dir.reflect(hit.normal).normalize();
        p.pos.copy(hit.point).addScaledVector(hit.normal, 0.03);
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
          p.mesh.quaternion.setFromUnitVectors(_yAxis, p.dir);
        }
      }
    }

    // 帯状フェードトレーサー更新
    for (let i = 0; i < this._trailPool.length; i++) {
      const t = this._trailPool[i];
      if (!t.active) continue;
      t.life -= dt;
      if (t.life <= 0) {
        t.active = false;
        t.mesh.visible = false;
      } else {
        const ratio = t.life / t.maxLife;
        t.mat.opacity = t.baseOpacity * ratio * ratio;
        const w = t.baseWidth * (0.45 + 0.55 * ratio);
        t.mesh.scale.set(w, t.length, w);
      }
    }

    // ペンキ液滴＆マズル霧パーティクル更新
    for (let i = 0; i < this._dropletPool.length; i++) {
      const pt = this._dropletPool[i];
      if (!pt.active) continue;
      pt.life -= dt;
      if (pt.life <= 0) {
        pt.active = false;
        pt.mesh.visible = false;
      } else {
        if (pt.drag > 0) {
          const damp = Math.exp(-pt.drag * dt);
          pt.vel.multiplyScalar(damp);
        }
        pt.vel.addScaledVector(pt.grav, dt);
        pt.mesh.position.addScaledVector(pt.vel, dt);
        const ratio = pt.life / pt.maxLife;
        pt.mat.opacity = ratio;
        pt.mesh.scale.setScalar(pt.baseScale * (0.35 + 0.65 * ratio));
      }
    }

    // リングエフェクト更新
    for (let i = 0; i < this._ringPool.length; i++) {
      const r = this._ringPool[i];
      if (!r.active) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.active = false;
        r.mesh.visible = false;
      } else {
        const prog = 1 - r.life / r.maxLife;
        const ease = 1 - Math.pow(1 - prog, 2.2);
        r.mesh.scale.setScalar(1 + ease * r.maxScale);
        r.mat.opacity = (1 - prog) * r.baseOpacity;
      }
    }

    // 3反射以上の星型パーティクル更新
    for (let i = 0; i < this._starPool.length; i++) {
      const st = this._starPool[i];
      if (!st.active) continue;
      st.life -= dt;
      if (st.life <= 0) {
        st.active = false;
        st.sprite.visible = false;
      } else {
        const ratio = st.life / st.maxLife;
        st.vel.multiplyScalar(Math.exp(-4.2 * dt));
        st.sprite.position.addScaledVector(st.vel, dt);
        st.mat.rotation += st.spin * dt;
        st.mat.opacity = Math.min(1, ratio * 1.4);
        const s = st.baseSize * (0.25 + 0.95 * Math.sin(ratio * Math.PI * 0.5));
        st.sprite.scale.set(s, s, 1);
      }
    }

    // マズルフラッシュ発光スプライト更新（0.05秒）
    for (let i = 0; i < this._muzzleSpritePool.length; i++) {
      const sp = this._muzzleSpritePool[i];
      if (!sp.active) continue;
      sp.life -= dt;
      if (sp.life <= 0) {
        sp.active = false;
        sp.sprite.visible = false;
      } else {
        const ratio = sp.life / sp.maxLife;
        sp.mat.opacity = ratio;
        const s = sp.baseSize * (1.28 - 0.35 * ratio);
        sp.sprite.scale.set(s, s, 1);
      }
    }

    // マズルフラッシュ PointLight 更新（同時最大2個）
    for (let i = 0; i < this._muzzleLightPool.length; i++) {
      const l = this._muzzleLightPool[i];
      if (!l.active) continue;
      l.life -= dt;
      if (l.life <= 0) {
        l.active = false;
        l.light.intensity = 0;
        l.light.visible = false;
      } else {
        const ratio = l.life / l.maxLife;
        l.light.intensity = l.peakIntensity * ratio * ratio;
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
    for (const t of this._trailPool) {
      t.active = false;
      t.mesh.visible = false;
    }
    for (const pt of this._dropletPool) {
      pt.active = false;
      pt.mesh.visible = false;
    }
    for (const r of this._ringPool) {
      r.active = false;
      r.mesh.visible = false;
    }
    for (const st of this._starPool) {
      st.active = false;
      st.sprite.visible = false;
    }
    for (const sp of this._muzzleSpritePool) {
      sp.active = false;
      sp.sprite.visible = false;
    }
    for (const l of this._muzzleLightPool) {
      l.active = false;
      l.light.intensity = 0;
      l.light.visible = false;
    }
  }
}
