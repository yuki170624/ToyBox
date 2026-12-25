import * as THREE from 'three';
import { ARENA, PLAYER_CFG } from './constants.js';

const _raycaster = new THREE.Raycaster();
_raycaster.layers.enableAll();
const _tmpVec = new THREE.Vector3();
const _tmpNormal = new THREE.Vector3();
const _normalMatrix = new THREE.Matrix3();
const _matProbeCenter = new THREE.Vector3();
const _matProbeHalf = new THREE.Vector3();

/**
 * ワールド法線ベクトルを取得
 */
export function getWorldNormal(hit, out = new THREE.Vector3()) {
  if (!hit || !hit.face) return out.set(0, 1, 0);
  _normalMatrix.getNormalMatrix(hit.object.matrixWorld);
  out.copy(hit.face.normal).applyMatrix3(_normalMatrix).normalize();
  return out;
}

/**
 * 任意の法線を最も近い6直交軸にスナップ（重力移動を安定させるため）
 */
export function snapToCardinalNormal(normal, out = new THREE.Vector3()) {
  const ax = Math.abs(normal.x);
  const ay = Math.abs(normal.y);
  const az = Math.abs(normal.z);
  if (ay >= ax && ay >= az) {
    return out.set(0, normal.y >= 0 ? 1 : -1, 0);
  }
  if (ax >= ay && ax >= az) {
    return out.set(normal.x >= 0 ? 1 : -1, 0, 0);
  }
  return out.set(0, 0, normal.z >= 0 ? 1 : -1);
}

/**
 * 重力方向ラベルを返す
 */
export function getGravityLabel(upVec) {
  if (upVec.y > 0.7) return { name: 'FLOOR', arrow: '↓' };
  if (upVec.y < -0.7) return { name: 'CEILING', arrow: '↑' };
  if (upVec.x > 0.7) return { name: 'WEST WALL', arrow: '←' };
  if (upVec.x < -0.7) return { name: 'EAST WALL', arrow: '→' };
  if (upVec.z > 0.7) return { name: 'NORTH WALL', arrow: '▲' };
  return { name: 'SOUTH WALL', arrow: '▼' };
}

/**
 * 任意重力（6直交軸）対応キャラクターのAABB衝突解決
 * bodyCenter = footPos + up * (height / 2)
 */
export function moveWithCollisions(footPos, velocity, up, height, radius, dt, colliders) {
  const down = _tmpVec.copy(up).negate();
  // 足元中心から各軸の半サイズ（up方向がheight/2、他2軸がradius）
  const half = new THREE.Vector3(
    Math.abs(up.x) > 0.5 ? height * 0.5 : radius,
    Math.abs(up.y) > 0.5 ? height * 0.5 : radius,
    Math.abs(up.z) > 0.5 ? height * 0.5 : radius
  );

  const center = footPos.clone().addScaledVector(up, height * 0.5);
  let grounded = false;

  const axes = ['x', 'y', 'z'];
  for (const axis of axes) {
    const delta = velocity[axis] * dt;
    if (Math.abs(delta) < 1e-7) continue;

    center[axis] += delta;

    const minX = center.x - half.x;
    const maxX = center.x + half.x;
    const minY = center.y - half.y;
    const maxY = center.y + half.y;
    const minZ = center.z - half.z;
    const maxZ = center.z + half.z;

    for (let i = 0; i < colliders.length; i++) {
      const b = colliders[i].box;
      if (
        maxX > b.min.x && minX < b.max.x &&
        maxY > b.min.y && minY < b.max.y &&
        maxZ > b.min.z && minZ < b.max.z
      ) {
        if (delta > 0) {
          center[axis] = b.min[axis] - half[axis] - 0.0005;
        } else {
          center[axis] = b.max[axis] + half[axis] + 0.0005;
        }

        // もしこの軸が重力方向で、下向き（down方向）へ当たったなら接地！
        if (Math.abs(down[axis]) > 0.5 && Math.sign(delta) === Math.sign(down[axis])) {
          grounded = true;
        }
        velocity[axis] = 0;
        break;
      }
    }
  }

  // 念のため部屋境界内へクランプ
  const hw = ARENA.WIDTH * 0.5;
  const hd = ARENA.DEPTH * 0.5;
  if (center.x - half.x < -hw) { center.x = -hw + half.x; if (down.x < -0.5) grounded = true; velocity.x = Math.max(0, velocity.x); }
  if (center.x + half.x > hw)  { center.x = hw - half.x;  if (down.x > 0.5) grounded = true;  velocity.x = Math.min(0, velocity.x); }
  if (center.y - half.y < 0)   { center.y = half.y;       if (down.y < -0.5) grounded = true; velocity.y = Math.max(0, velocity.y); }
  if (center.y + half.y > ARENA.HEIGHT) { center.y = ARENA.HEIGHT - half.y; if (down.y > 0.5) grounded = true; velocity.y = Math.min(0, velocity.y); }
  if (center.z - half.z < -hd) { center.z = -hd + half.z; if (down.z < -0.5) grounded = true; velocity.z = Math.max(0, velocity.z); }
  if (center.z + half.z > hd)  { center.z = hd - half.z;  if (down.z > 0.5) grounded = true;  velocity.z = Math.min(0, velocity.z); }

  // 接地追加チェック（微小距離 0.06 だけ下方向をプローブ）
  if (!grounded) {
    const probeCenter = center.clone().addScaledVector(down, 0.06);
    for (let i = 0; i < colliders.length; i++) {
      const b = colliders[i].box;
      if (
        probeCenter.x + half.x > b.min.x && probeCenter.x - half.x < b.max.x &&
        probeCenter.y + half.y > b.min.y && probeCenter.y - half.y < b.max.y &&
        probeCenter.z + half.z > b.min.z && probeCenter.z - half.z < b.max.z
      ) {
        if (velocity.dot(up) <= 0.2) {
          grounded = true;
        }
        break;
      }
    }
  }

  footPos.copy(center).addScaledVector(up, -height * 0.5);
  return grounded;
}

/**
 * サーフェス名から足音用の材質カテゴリを分類
 * @returns {'wood' | 'rug' | 'plastic' | 'book' | 'mirror'}
 */
export function classifySurfaceMaterial(label = '') {
  const s = String(label || '').toUpperCase();
  if (!s) return 'wood';
  if (s.includes('MIRROR')) return 'mirror';
  if (s.includes('CLOUD') || s.includes('RUG')) return 'rug';
  if (s.includes('BOOK') || s.includes('GAME BOX') || s.includes('GAME STAGE')) return 'book';
  if (s.includes('WALL') || s.includes('CEILING')) return 'book';
  if (s.includes('WOOD') || s.includes('FLOOR') || s.includes('CASTLE BRIDGE') || s.includes('HIGH BEAM')) return 'wood';
  return 'plastic';
}

/**
 * 6方向重力対応：足元（-up方向）の接触コライダーから床材質を判定する（new ゼロ）
 * @returns {'wood' | 'rug' | 'plastic' | 'book' | 'mirror'}
 */
export function detectStandingMaterial(footPos, up, radius, colliders, stageId = 'dreamland') {
  if (!footPos || !up || !colliders) return 'wood';

  // TOYBOX ROOM 中央ラグ（PlaneGeometry: 18x14、y=0.02）上の歩行を優先判定
  if (
    stageId === 'toybox' &&
    up.y > 0.7 &&
    footPos.y < 0.16 &&
    Math.abs(footPos.x) <= 9.0 &&
    Math.abs(footPos.z) <= 7.0
  ) {
    return 'rug';
  }

  // 足元から重力方向（-up）へ 0.14u 潜り込ませた薄いプローブAABBで接触オブジェクトを検出
  _matProbeCenter.copy(footPos).addScaledVector(up, -0.1);
  const r = Math.max(0.18, radius * 0.78);
  const h = 0.18;
  _matProbeHalf.set(
    Math.abs(up.x) > 0.5 ? h : r,
    Math.abs(up.y) > 0.5 ? h : r,
    Math.abs(up.z) > 0.5 ? h : r
  );

  const minX = _matProbeCenter.x - _matProbeHalf.x;
  const maxX = _matProbeCenter.x + _matProbeHalf.x;
  const minY = _matProbeCenter.y - _matProbeHalf.y;
  const maxY = _matProbeCenter.y + _matProbeHalf.y;
  const minZ = _matProbeCenter.z - _matProbeHalf.z;
  const maxZ = _matProbeCenter.z + _matProbeHalf.z;

  let fallbackLabel = '';
  for (let i = 0; i < colliders.length; i++) {
    const col = colliders[i];
    const b = col.box;
    if (
      maxX > b.min.x && minX < b.max.x &&
      maxY > b.min.y && minY < b.max.y &&
      maxZ > b.min.z && minZ < b.max.z
    ) {
      const lbl = col.label || '';
      const upper = lbl.toUpperCase();
      // 外殻（床・壁・天井）より積み木・本・ブロック等の上面を優先
      if (upper !== 'FLOOR' && upper !== 'CEILING' && !upper.endsWith('WALL')) {
        return classifySurfaceMaterial(lbl);
      }
      if (!fallbackLabel) fallbackLabel = lbl;
    }
  }
  return classifySurfaceMaterial(fallbackLabel || 'FLOOR');
}

/**
 * しゃがみ解除時に頭上が空いているか確認
 */
export function canStandUp(footPos, up, radius, colliders) {
  const height = PLAYER_CFG.STAND_HEIGHT;
  const half = new THREE.Vector3(
    Math.abs(up.x) > 0.5 ? height * 0.5 - 0.04 : radius - 0.02,
    Math.abs(up.y) > 0.5 ? height * 0.5 - 0.04 : radius - 0.02,
    Math.abs(up.z) > 0.5 ? height * 0.5 - 0.04 : radius - 0.02
  );
  const center = footPos.clone().addScaledVector(up, height * 0.5);
  for (let i = 0; i < colliders.length; i++) {
    const b = colliders[i].box;
    if (
      center.x + half.x > b.min.x && center.x - half.x < b.max.x &&
      center.y + half.y > b.min.y && center.y - half.y < b.max.y &&
      center.z + half.z > b.min.z && center.z - half.z < b.max.z
    ) {
      return false;
    }
  }
  return true;
}

/**
 * 1ステップの弾丸レイキャスト（アリーナ＋敵ヒットボックス）
 */
export function raycastProjectileStep(origin, dir, maxDist, arenaMeshes, targetHitboxes) {
  _raycaster.set(origin, dir);
  _raycaster.near = 0.001;
  _raycaster.far = maxDist;

  let closest = null;
  let hitType = null;

  const arenaHits = _raycaster.intersectObjects(arenaMeshes, false);
  if (arenaHits.length > 0) {
    closest = arenaHits[0];
    hitType = 'arena';
  }

  if (targetHitboxes && targetHitboxes.length > 0) {
    const charHits = _raycaster.intersectObjects(targetHitboxes, false);
    if (charHits.length > 0) {
      if (!closest || charHits[0].distance < closest.distance) {
        closest = charHits[0];
        hitType = 'character';
      }
    }
  }

  if (!closest) return null;
  const normal = getWorldNormal(closest, _tmpNormal.clone());
  // レイに対して法線が逆を向いている（背面ヒット）場合は反転
  if (normal.dot(dir) > 0) normal.negate();

  return {
    type: hitType,
    point: closest.point.clone(),
    normal,
    distance: closest.distance,
    object: closest.object,
  };
}

/**
 * 弾道シミュレーション（AIの1〜2反射探索やプレビュー用）
 * 戻り値: { hitTarget: boolean, bounces: number, zone: string|null, points: Vector3[] }
 */
export function simulateBounceShot(origin, direction, maxBounces, arenaMeshes, targetHitboxes, maxSegmentDist = 65) {
  let pos = origin.clone();
  let dir = direction.clone().normalize();
  const points = [pos.clone()];

  for (let b = 0; b <= maxBounces; b++) {
    const hit = raycastProjectileStep(pos, dir, maxSegmentDist, arenaMeshes, targetHitboxes);
    if (!hit) {
      points.push(pos.clone().addScaledVector(dir, maxSegmentDist));
      return { hitTarget: false, bounces: b, zone: null, points };
    }
    points.push(hit.point.clone());

    if (hit.type === 'character') {
      return {
        hitTarget: true,
        bounces: b,
        zone: hit.object.userData?.hitbox?.zone || 'body',
        points,
      };
    }

    if (b >= maxBounces) {
      return { hitTarget: false, bounces: b, zone: null, points };
    }

    // 正確な法線反射: r = d - 2*(d·n)*n
    dir.reflect(hit.normal).normalize();
    pos = hit.point.clone().addScaledVector(hit.normal, 0.025);
  }
  return { hitTarget: false, bounces: maxBounces, zone: null, points };
}
