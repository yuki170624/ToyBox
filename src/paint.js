import * as THREE from 'three';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';
import { ARENA } from './constants.js';
import { getPaintSplatVariant } from './textures.js';

const _planeGeo = new THREE.PlaneGeometry(1, 1);
const _dummy = new THREE.Object3D();
const _zAxis = new THREE.Vector3(0, 0, 1);
const _uAxis = new THREE.Vector3();
const _vAxis = new THREE.Vector3();
const _pt = new THREE.Vector3();

/**
 * フィールド全体（床・壁・天井・積み木・ブロック・本・箱・鏡）の
 * リアルなスプラトゥーン風ペイント付着＆リアルタイム塗り面積計測マネージャー
 */
export class ArenaPaintManager {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'ArenaPaintLayer';
    this.scene.add(this.group);

    this.splats = [];          // { mesh, ownsGeo }
    this.maxSplats = 950;      // 広大ナワバリバトル対応（共有平面＋キャッシュマテリアルで軽快）
    this._seq = 0;
    this._matCache = new Map();
    this.paintScale = 1.0;

    // 塗り面積計測用 3D表面セルマップ（上書き対応）
    this.cellSize = 0.65;
    this.cells = new Map();    // key -> 'player' | 'enemy'
    this.counts = { player: 0, enemy: 0 };
  }

  _getWetPaintMat(colorHex, variantIdx) {
    const key = `${colorHex}_${variantIdx % 4}`;
    let mat = this._matCache.get(key);
    if (!mat) {
      const { map, normalMap } = getPaintSplatVariant(variantIdx);
      mat = new THREE.MeshPhysicalMaterial({
        color: colorHex,
        map,
        normalMap,
        normalScale: new THREE.Vector2(1.5, 1.5),
        transparent: true,
        alphaTest: 0.05,
        roughness: 0.05,
        metalness: 0.02,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        reflectivity: 0.95,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      this._matCache.set(key, mat);
    }
    return mat;
  }

  _getAxisTag(normal) {
    const ax = Math.abs(normal.x);
    const ay = Math.abs(normal.y);
    const az = Math.abs(normal.z);
    if (ay >= ax && ay >= az) return normal.y >= 0 ? 'py' : 'ny';
    if (ax >= ay && ax >= az) return normal.x >= 0 ? 'px' : 'nx';
    return normal.z >= 0 ? 'pz' : 'nz';
  }

  /**
   * 3D表面グリッドセルを塗りつぶし（相手の色を上書きした場合は相手カウントを自動で減算）
   */
  _recordSurfaceCells(point, normal, diameter, ownerId) {
    if (ownerId !== 'player' && ownerId !== 'enemy') return;

    const cs = this.cellSize;
    const radius = diameter * 0.44;
    const steps = Math.max(1, Math.ceil(radius / cs));
    const axisTag = this._getAxisTag(normal);

    // 法線に直交する2つの接線基底ベクトルを作成
    if (Math.abs(normal.y) < 0.9) {
      _uAxis.set(0, 1, 0).cross(normal).normalize();
    } else {
      _uAxis.set(1, 0, 0).cross(normal).normalize();
    }
    _vAxis.copy(normal).cross(_uAxis).normalize();

    const r2 = radius * radius;
    for (let du = -steps; du <= steps; du++) {
      for (let dv = -steps; dv <= steps; dv++) {
        const offU = du * cs;
        const offV = dv * cs;
        if (offU * offU + offV * offV > r2) continue;

        _pt.copy(point)
          .addScaledVector(_uAxis, offU)
          .addScaledVector(_vAxis, offV);

        const ix = Math.round(_pt.x / cs);
        const iy = Math.round(_pt.y / cs);
        const iz = Math.round(_pt.z / cs);
        const key = `${axisTag}:${ix},${iy},${iz}`;

        const prev = this.cells.get(key);
        if (prev !== ownerId) {
          if (prev) this.counts[prev] = Math.max(0, this.counts[prev] - 1);
          this.cells.set(key, ownerId);
          this.counts[ownerId] += 1;
        }
      }
    }
  }

  /**
   * 床・壁・天井・積み木・ブロック・本・鏡など着弾した箇所にリアルなペンキを貼る
   */
  paintSurface({ point, normal, hitObject, colorHex, ownerId, diameter = 2.0 }) {
    if (!point || !normal || !colorHex) return;

    this._seq += 1;
    const variantIdx = this._seq % 4;
    const mat = this._getWetPaintMat(colorHex, variantIdx);
    const size = diameter * this.paintScale * (0.9 + Math.random() * 0.24);

    // 塗り面積グリッド更新（上書き対応）
    this._recordSurfaceCells(point, normal, size, ownerId);

    const surfaceName = hitObject?.userData?.surfaceName || '';
    const isRoomShell =
      surfaceName === 'FLOOR' ||
      surfaceName === 'CEILING' ||
      surfaceName.endsWith('WALL');

    let mesh = null;
    let ownsGeo = false;

    if (!isRoomShell && hitObject && hitObject.isMesh) {
      // 積み木・プラスチックブロック・本・箱・鏡などには DecalGeometry で角までピタッと綺麗に回り込ませる！
      try {
        _dummy.position.copy(point);
        _dummy.lookAt(point.x + normal.x, point.y + normal.y, point.z + normal.z);
        _dummy.rotateZ(Math.random() * Math.PI * 2);

        const decalGeo = new DecalGeometry(
          hitObject,
          point,
          _dummy.rotation,
          new THREE.Vector3(size, size, size * 0.55)
        );
        if (decalGeo.attributes.position && decalGeo.attributes.position.count > 0) {
          mesh = new THREE.Mesh(decalGeo, mat);
          // わずかに法線方向へ浮かせて後から塗った色が綺麗に上書き表示されるようにする
          const layerLift = 0.004 + (this._seq % 60) * 0.00025;
          mesh.position.addScaledVector(normal, layerLift);
          ownsGeo = true;
        } else {
          decalGeo.dispose();
        }
      } catch {
        // フォールバックへ
      }
    }

    if (!mesh) {
      // 部屋の巨大な床・天井・4方壁には超軽量の共有平面クワッドを配置（部屋端からはみ出さないよう軽く内寄せ）
      mesh = new THREE.Mesh(_planeGeo, mat);
      const lift = 0.008 + (this._seq % 80) * 0.0003;
      const hw = ARENA.WIDTH * 0.5 - size * 0.48;
      const hd = ARENA.DEPTH * 0.5 - size * 0.48;
      const clamped = point.clone();
      if (Math.abs(normal.y) > 0.7) {
        clamped.x = THREE.MathUtils.clamp(clamped.x, -hw, hw);
        clamped.z = THREE.MathUtils.clamp(clamped.z, -hd, hd);
      } else if (Math.abs(normal.x) > 0.7) {
        clamped.y = THREE.MathUtils.clamp(clamped.y, size * 0.48, ARENA.HEIGHT - size * 0.48);
        clamped.z = THREE.MathUtils.clamp(clamped.z, -hd, hd);
      } else {
        clamped.x = THREE.MathUtils.clamp(clamped.x, -hw, hw);
        clamped.y = THREE.MathUtils.clamp(clamped.y, size * 0.48, ARENA.HEIGHT - size * 0.48);
      }

      mesh.position.copy(clamped).addScaledVector(normal, lift);
      const q = new THREE.Quaternion().setFromUnitVectors(_zAxis, normal);
      const roll = new THREE.Quaternion().setFromAxisAngle(_zAxis, Math.random() * Math.PI * 2);
      mesh.quaternion.copy(q).multiply(roll);
      mesh.scale.set(size, size, 1);
      ownsGeo = false;
    }

    mesh.renderOrder = 2 + (this._seq % 10000);
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.splats.push({ mesh, ownsGeo });

    // 上限を超えたら最も古いスプラッター表示を削除（塗り面積セル自体は正確に保持）
    while (this.splats.length > this.maxSplats) {
      const oldest = this.splats.shift();
      this.group.remove(oldest.mesh);
      if (oldest.ownsGeo) oldest.mesh.geometry.dispose();
    }
  }

  /**
   * 現在のナワバリバトル塗り割合（％）を取得
   */
  getTurfStats() {
    const p = this.counts.player;
    const e = this.counts.enemy;
    const total = p + e;
    if (total === 0) {
      return { playerCells: 0, enemyCells: 0, playerPct: 50, enemyPct: 50, totalCells: 0 };
    }
    const playerPct = (p / total) * 100;
    const enemyPct = 100 - playerPct;
    return {
      playerCells: p,
      enemyCells: e,
      playerPct,
      enemyPct,
      totalCells: total,
    };
  }

  /**
   * マッチ開始・リマッチ時に全フィールドペイントをリセット
   */
  clear() {
    for (const s of this.splats) {
      this.group.remove(s.mesh);
      if (s.ownsGeo) s.mesh.geometry.dispose();
    }
    this.splats.length = 0;
    this.cells.clear();
    this.counts.player = 0;
    this.counts.enemy = 0;
    this._seq = 0;
  }
}
