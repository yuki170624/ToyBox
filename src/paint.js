import * as THREE from 'three';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';
import { ARENA } from './constants.js';
import { getPaintSplatVariant } from './textures.js';

export const PAINT_VFX_CFG = {
  SPLAT_ANIM_DURATION: 0.12,   // ベチャッと広がる時間（秒）
  SPLAT_SCALE_START: 0.6,
  SPLAT_SCALE_PEAK: 1.08,
  SPLAT_SCALE_END: 1.0,
  SPLAT_PEAK_RATIO: 0.58,      // 0→58% で 0.6→1.08、58→100% で 1.08→1.0
  DRIP_MIN_SIZE: 2.15,         // この直径以上の壁・天井着弾で垂れ演出
  WALL_DRIP_MAX: 48,           // 壁の垂れしずく最大同時表示数
  WALL_DRIP_DURATION_MIN: 2.6,
  WALL_DRIP_DURATION_MAX: 4.0,
  WALL_DRIP_WIDTH_RATIO: 0.075,
  WALL_DRIP_LEN_RATIO: 0.44,
  CEILING_DROP_MAX: 24,        // 天井からのポタリ雫プール上限
  CEILING_DROP_GRAVITY: 14.5,

  // P7: ペンキの乾き演出（着弾直後は強いツヤ clearcoat 1.0 → 5秒かけてしっとり落ち着く）
  DRY_DURATION: 5.0,
  WET_CLEARCOAT: 1.0,
  DRY_CLEARCOAT: 0.34,
  WET_CLEARCOAT_ROUGHNESS: 0.03,
  DRY_CLEARCOAT_ROUGHNESS: 0.30,
  WET_ROUGHNESS: 0.04,
  DRY_ROUGHNESS: 0.24,
  DRY_MAT_POOL_SIZE: 36,       // 乾きアニメ中のスプラッターに貸し出す一時マテリアルプール
};

const _planeGeo = new THREE.PlaneGeometry(1, 1);
const _dripGeo = new THREE.PlaneGeometry(1, 1);
_dripGeo.translate(0, -0.5, 0); // 上端を原点にして下方向へ伸びる
const _ceilingDropGeo = new THREE.SphereGeometry(0.042, 8, 8);

const _dummy = new THREE.Object3D();
const _zAxis = new THREE.Vector3(0, 0, 1);
const _uAxis = new THREE.Vector3();
const _vAxis = new THREE.Vector3();
const _pt = new THREE.Vector3();
const _clamped = new THREE.Vector3();
const _anchorPos = new THREE.Vector3();
const _downProj = new THREE.Vector3();
const _rightProj = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _decalSize = new THREE.Vector3();
const _localPos = new THREE.Vector3();

let _sharedDripTex = null;
function getDripTexture() {
  if (_sharedDripTex) return _sharedDripTex;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 192;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 64, 192);

  // 上から細く伸びて先端が丸くぷっくり膨らむリアルなペンキの垂れ形状
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(22, 0);
  ctx.bezierCurveTo(22, 58, 25, 118, 23, 148);
  ctx.bezierCurveTo(16, 166, 20, 188, 32, 188);
  ctx.bezierCurveTo(44, 188, 48, 166, 41, 148);
  ctx.bezierCurveTo(39, 118, 42, 58, 42, 0);
  ctx.closePath();
  ctx.fill();

  // 光沢感のあるわずかな立体グラデーション（白ベースなので乗算色が綺麗に維持される）
  const g = ctx.createLinearGradient(16, 0, 48, 0);
  g.addColorStop(0, 'rgba(225,225,235,0.92)');
  g.addColorStop(0.35, 'rgba(255,255,255,1)');
  g.addColorStop(0.75, 'rgba(242,242,250,0.96)');
  g.addColorStop(1, 'rgba(210,210,225,0.88)');
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 192);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _sharedDripTex = tex;
  return tex;
}

/**
 * 着弾時の「ベチャッ」広がりイージング（0.6 → 1.08 → 1.0）
 */
function evalSplatPopScale(t) {
  const c = PAINT_VFX_CFG;
  const p = Math.max(0, Math.min(1, t));
  if (p < c.SPLAT_PEAK_RATIO) {
    const u = p / c.SPLAT_PEAK_RATIO;
    const ease = 1 - Math.pow(1 - u, 3);
    return c.SPLAT_SCALE_START + (c.SPLAT_SCALE_PEAK - c.SPLAT_SCALE_START) * ease;
  }
  const u = (p - c.SPLAT_PEAK_RATIO) / (1 - c.SPLAT_PEAK_RATIO);
  const ease = 1 - Math.pow(1 - u, 2);
  return c.SPLAT_SCALE_PEAK + (c.SPLAT_SCALE_END - c.SPLAT_SCALE_PEAK) * ease;
}

/**
 * フィールド全体（床・壁・天井・積み木・ブロック・本・箱・鏡）の
 * リアルなペイント付着＆リアルタイム塗り面積計測マネージャー
 * - 着弾直後 0.12秒の「ベチャッ」広がり演出（0.6 → 1.08 → 1.0）
 * - 大きい着弾時の壁垂れ＆天井ポタリ演出（プール・上限管理）
 */
export class ArenaPaintManager {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'ArenaPaintLayer';
    this.scene.add(this.group);

    this.splats = [];          // { mesh, ownsGeo, dryMat, drySlot, dryTime }
    this._animSplats = [];     // 着弾展開アニメ中のスプラッターのみ管理（O(直近数個)）
    this._dryingSplats = [];   // 5秒かけてツヤが落ち着く乾き中スプラッターのみ管理
    this.maxSplats = 950;      // 広大ナワバリバトル対応（共有平面＋キャッシュマテリアルで軽快）
    this._seq = 0;
    this._matCache = new Map();
    this._dripMatCache = new Map();
    this.paintScale = 1.0;

    // 乾きアニメ専用の一時マテリアルプール（初期テクスチャをセットしてシェーダー再コンパイル＆毎フレーム new をゼロに）
    const initTex = getPaintSplatVariant(0);
    this._dryingMatPool = [];
    for (let i = 0; i < PAINT_VFX_CFG.DRY_MAT_POOL_SIZE; i++) {
      const mat = new THREE.MeshPhysicalMaterial({
        color: 0x72e8b7,
        map: initTex.map,
        normalMap: initTex.normalMap,
        normalScale: new THREE.Vector2(1.5, 1.5),
        transparent: true,
        alphaTest: 0.05,
        roughness: PAINT_VFX_CFG.WET_ROUGHNESS,
        metalness: 0.02,
        clearcoat: PAINT_VFX_CFG.WET_CLEARCOAT,
        clearcoatRoughness: PAINT_VFX_CFG.WET_CLEARCOAT_ROUGHNESS,
        reflectivity: 0.95,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      this._dryingMatPool.push({
        inUse: false,
        mat,
        ownerRec: null,
      });
    }

    // 壁の垂れしずく管理
    this._wallDrips = [];
    this._animDrips = [];

    // 天井からのポタリ雫プール（毎フレーム new なし）
    this._ceilingDropPool = [];
    for (let i = 0; i < PAINT_VFX_CFG.CEILING_DROP_MAX; i++) {
      const mat = new THREE.MeshPhysicalMaterial({
        color: 0x72e8b7,
        roughness: 0.04,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        transparent: true,
        opacity: 0.96,
      });
      const mesh = new THREE.Mesh(_ceilingDropGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this._ceilingDropPool.push({
        active: false,
        mesh,
        mat,
        delay: 0,
        swellDur: 0.55,
        swellT: 0,
        falling: false,
        velY: 0,
        life: 0,
        baseRadius: 1,
      });
    }

    // 塗り面積計測用 3D表面セルマップ（上書き対応）
    this.cellSize = 0.65;
    this.cells = new Map();    // key -> 'player' | 'enemy'
    this.counts = { player: 0, enemy: 0 };
  }

  /**
   * 乾き済み状態（5秒経過後の落ち着いたツヤ）の共有マテリアルキャッシュ
   */
  _getDryPaintMat(colorHex, variantIdx) {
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
        roughness: PAINT_VFX_CFG.DRY_ROUGHNESS,
        metalness: 0.02,
        clearcoat: PAINT_VFX_CFG.DRY_CLEARCOAT,
        clearcoatRoughness: PAINT_VFX_CFG.DRY_CLEARCOAT_ROUGHNESS,
        reflectivity: 0.88,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      this._matCache.set(key, mat);
    }
    return mat;
  }

  /**
   * 乾き中マテリアルをプールから貸し出し（満杯時は最も乾きが進んでいるスプラッターを乾き済み共有マテリアルへ移行）
   */
  _acquireDryingSlot(colorHex, variantIdx) {
    let slot = null;
    let oldestSlot = null;
    let maxDryTime = -1;

    for (let i = 0; i < this._dryingMatPool.length; i++) {
      const cand = this._dryingMatPool[i];
      if (!cand.inUse) {
        slot = cand;
        break;
      }
      const t = cand.ownerRec ? cand.ownerRec.dryTime : 999;
      if (t > maxDryTime) {
        maxDryTime = t;
        oldestSlot = cand;
      }
    }

    if (!slot) {
      slot = oldestSlot || this._dryingMatPool[0];
      if (slot.ownerRec) {
        this._finishDrying(slot.ownerRec);
      }
    }

    const { map, normalMap } = getPaintSplatVariant(variantIdx);
    slot.inUse = true;
    slot.ownerRec = null;
    slot.mat.color.setHex(colorHex);
    slot.mat.map = map;
    slot.mat.normalMap = normalMap;
    slot.mat.clearcoat = PAINT_VFX_CFG.WET_CLEARCOAT;
    slot.mat.clearcoatRoughness = PAINT_VFX_CFG.WET_CLEARCOAT_ROUGHNESS;
    slot.mat.roughness = PAINT_VFX_CFG.WET_ROUGHNESS;
    return slot;
  }

  _finishDrying(rec) {
    if (!rec) return;
    if (rec.drySlot) {
      rec.drySlot.inUse = false;
      rec.drySlot.ownerRec = null;
      rec.drySlot = null;
    }
    if (rec.mesh && rec.dryMat) {
      rec.mesh.material = rec.dryMat;
    }
    const idx = this._dryingSplats.indexOf(rec);
    if (idx !== -1) this._dryingSplats.splice(idx, 1);
  }

  _getDripMat(colorHex) {
    let mat = this._dripMatCache.get(colorHex);
    if (!mat) {
      mat = new THREE.MeshPhysicalMaterial({
        color: colorHex,
        map: getDripTexture(),
        transparent: true,
        alphaTest: 0.06,
        roughness: 0.04,
        metalness: 0.02,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        reflectivity: 0.95,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      this._dripMatCache.set(colorHex, mat);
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
   * 壁面の大きい着弾から数秒かけてわずかに垂れるペンキ筋を生成
   */
  _spawnWallDrip(originPt, normal, size, colorHex, renderOrder) {
    // 面に沿った下方向（ワールド -Y を面へ射影）
    _downProj.set(0, -1, 0).addScaledVector(normal, normal.y);
    if (_downProj.lengthSq() < 0.08) return;
    _downProj.normalize();
    // 平面の +Y が上（-_downProj）、+Z が法線（normal）、+X = (+Y) × (+Z)
    _vAxis.copy(_downProj).negate();
    _rightProj.crossVectors(_vAxis, normal).normalize();

    const dripCount = size >= 3.2 ? 2 : 1;
    const mat = this._getDripMat(colorHex);

    for (let i = 0; i < dripCount; i++) {
      const sideOff = (i === 0 ? (Math.random() - 0.5) * 0.34 : (Math.random() > 0.5 ? 0.22 : -0.22)) * size;
      const startDownOff = size * (0.14 + Math.random() * 0.14);
      const width = Math.max(0.11, size * PAINT_VFX_CFG.WALL_DRIP_WIDTH_RATIO * (0.8 + Math.random() * 0.45));
      const targetLen = size * PAINT_VFX_CFG.WALL_DRIP_LEN_RATIO * (0.65 + Math.random() * 0.55);
      const duration =
        PAINT_VFX_CFG.WALL_DRIP_DURATION_MIN +
        Math.random() * (PAINT_VFX_CFG.WALL_DRIP_DURATION_MAX - PAINT_VFX_CFG.WALL_DRIP_DURATION_MIN);

      const mesh = new THREE.Mesh(_dripGeo, mat);
      mesh.position
        .copy(originPt)
        .addScaledVector(_rightProj, sideOff)
        .addScaledVector(_downProj, startDownOff)
        .addScaledVector(normal, 0.002);

      // 床面（y=0.05）を突き抜けないように垂れ長さを制限
      const maxRoomDown = Math.max(0.08, mesh.position.y - 0.08);
      const clampedLen = Math.min(targetLen, maxRoomDown);
      if (clampedLen < 0.1) continue;

      _mat4.makeBasis(_rightProj, _vAxis, normal);
      mesh.quaternion.setFromRotationMatrix(_mat4);
      mesh.scale.set(width, 0.01, 1);
      mesh.renderOrder = renderOrder + 1;
      mesh.receiveShadow = true;
      this.group.add(mesh);

      const rec = {
        mesh,
        width,
        targetLen: clampedLen,
        elapsed: 0,
        delay: 0.14 + Math.random() * 0.22,
        duration,
      };
      this._wallDrips.push(rec);
      this._animDrips.push(rec);

      while (this._wallDrips.length > PAINT_VFX_CFG.WALL_DRIP_MAX) {
        const old = this._wallDrips.shift();
        this.group.remove(old.mesh);
        const aIdx = this._animDrips.indexOf(old);
        if (aIdx !== -1) this._animDrips.splice(aIdx, 1);
      }
    }
  }

  /**
   * 天井の大きい着弾から膨らんでポタッと垂れ落ちる雫をプールから発火
   */
  _spawnCeilingDrop(originPt, size, colorHex) {
    let slot = null;
    for (let i = 0; i < this._ceilingDropPool.length; i++) {
      if (!this._ceilingDropPool[i].active) {
        slot = this._ceilingDropPool[i];
        break;
      }
    }
    if (!slot) return;

    slot.active = true;
    slot.delay = 0.25 + Math.random() * 0.65;
    slot.swellDur = 0.75 + Math.random() * 0.6;
    slot.swellT = 0;
    slot.falling = false;
    slot.velY = 0;
    slot.life = 3.2;
    slot.baseRadius = 0.85 + Math.random() * 0.55;
    slot.mat.color.setHex(colorHex);
    slot.mat.opacity = 0.96;

    const rOff = size * 0.24;
    const ang = Math.random() * Math.PI * 2;
    slot.mesh.position.set(
      originPt.x + Math.cos(ang) * rOff,
      originPt.y - 0.03,
      originPt.z + Math.sin(ang) * rOff
    );
    slot.mesh.scale.set(0.01, 0.01, 0.01);
    slot.mesh.visible = true;
  }

  /**
   * 床・壁・天井・積み木・ブロック・本・鏡など着弾した箇所にリアルなペンキを貼る
   */
  paintSurface({ point, normal, hitObject, colorHex, ownerId, diameter = 2.0 }) {
    if (!point || !normal || !colorHex) return;

    this._seq += 1;
    const variantIdx = this._seq % 4;
    const dryMat = this._getDryPaintMat(colorHex, variantIdx);
    const drySlot = this._acquireDryingSlot(colorHex, variantIdx);
    const mat = drySlot.mat;
    const size = diameter * this.paintScale * (0.9 + Math.random() * 0.24);

    // 塗り面積グリッド更新（上書き対応・乾き演出は面積計測に一切影響させない）
    this._recordSurfaceCells(point, normal, size, ownerId);

    const surfaceName = hitObject?.userData?.surfaceName || '';
    const isRoomShell =
      surfaceName === 'FLOOR' ||
      surfaceName === 'CEILING' ||
      surfaceName.endsWith('WALL');
    const dynamicParent =
      hitObject?.userData?.isDynamicPlatform && hitObject.userData.dynamicParent
        ? hitObject.userData.dynamicParent
        : null;

    let mesh = null;
    let ownsGeo = false;
    let baseScaleX = 1;
    let baseScaleY = 1;
    let baseScaleZ = 1;
    const anchorPos = _anchorPos.copy(point);

    if (!isRoomShell && hitObject && hitObject.isMesh) {
      // 積み木・プラスチックブロック・本・箱・鏡・浮遊雲などには DecalGeometry で角まで綺麗に回り込ませる
      try {
        _dummy.position.copy(point);
        _dummy.lookAt(point.x + normal.x, point.y + normal.y, point.z + normal.z);
        _dummy.rotateZ(Math.random() * Math.PI * 2);
        _decalSize.set(size, size, size * 0.55);

        const decalGeo = new DecalGeometry(hitObject, point, _dummy.rotation, _decalSize);
        if (decalGeo.attributes.position && decalGeo.attributes.position.count > 0) {
          // 着弾点中心で 0.6→1.08→1.0 展開できるようローカル原点へ移動
          decalGeo.translate(-point.x, -point.y, -point.z);
          mesh = new THREE.Mesh(decalGeo, mat);
          const layerLift = 0.004 + (this._seq % 60) * 0.00025;
          mesh.position.copy(point).addScaledVector(normal, layerLift);
          anchorPos.copy(mesh.position);
          ownsGeo = true;
          baseScaleX = 1;
          baseScaleY = 1;
          baseScaleZ = 1;
        } else {
          decalGeo.dispose();
        }
      } catch {
        // フォールバックへ
      }
    }

    if (!mesh) {
      // 部屋の巨大な床・天井・4方壁には超軽量の共有平面クワッドを配置
      mesh = new THREE.Mesh(_planeGeo, mat);
      const lift = 0.008 + (this._seq % 80) * 0.0003;
      const hw = ARENA.WIDTH * 0.5 - size * 0.48;
      const hd = ARENA.DEPTH * 0.5 - size * 0.48;
      _clamped.copy(point);
      if (Math.abs(normal.y) > 0.7) {
        _clamped.x = THREE.MathUtils.clamp(_clamped.x, -hw, hw);
        _clamped.z = THREE.MathUtils.clamp(_clamped.z, -hd, hd);
      } else if (Math.abs(normal.x) > 0.7) {
        _clamped.y = THREE.MathUtils.clamp(_clamped.y, size * 0.48, ARENA.HEIGHT - size * 0.48);
        _clamped.z = THREE.MathUtils.clamp(_clamped.z, -hd, hd);
      } else {
        _clamped.x = THREE.MathUtils.clamp(_clamped.x, -hw, hw);
        _clamped.y = THREE.MathUtils.clamp(_clamped.y, size * 0.48, ARENA.HEIGHT - size * 0.48);
      }

      mesh.position.copy(_clamped).addScaledVector(normal, lift);
      anchorPos.copy(mesh.position);
      _q1.setFromUnitVectors(_zAxis, normal);
      _q2.setFromAxisAngle(_zAxis, Math.random() * Math.PI * 2);
      mesh.quaternion.copy(_q1).multiply(_q2);
      baseScaleX = size;
      baseScaleY = size;
      baseScaleZ = 1;
      ownsGeo = false;
    }

    const s0 = PAINT_VFX_CFG.SPLAT_SCALE_START;
    mesh.scale.set(baseScaleX * s0, baseScaleY * s0, ownsGeo ? baseScaleZ * s0 : 1);
    mesh.renderOrder = 2 + (this._seq % 10000);
    mesh.receiveShadow = true;
    mesh.userData.isPaintDecal = true;

    if (dynamicParent) {
      // 上下浮遊する雲足場へ塗ったペンキは、雲と一緒にズレずに上下追従させる
      _localPos.copy(mesh.position);
      dynamicParent.worldToLocal(_localPos);
      mesh.position.copy(_localPos);
      dynamicParent.add(mesh);
    } else {
      this.group.add(mesh);
    }

    const splatRec = {
      mesh,
      ownsGeo,
      baseScaleX,
      baseScaleY,
      baseScaleZ,
      animTime: 0,
      dryMat,
      drySlot,
      dryTime: 0,
    };
    drySlot.ownerRec = splatRec;
    this.splats.push(splatRec);
    this._animSplats.push(splatRec);
    this._dryingSplats.push(splatRec);

    // 大きい着弾のみ、壁・天井でわずかに垂れる演出を追加（床や浮遊雲には垂れを出さない）
    if (size >= PAINT_VFX_CFG.DRIP_MIN_SIZE && !dynamicParent) {
      if (Math.abs(normal.y) < 0.7) {
        this._spawnWallDrip(anchorPos, normal, isRoomShell ? size : size * 0.55, colorHex, mesh.renderOrder);
      } else if (normal.y < -0.7) {
        this._spawnCeilingDrop(anchorPos, size, colorHex);
      }
    }

    // 上限を超えたら最も古いスプラッター表示を削除（塗り面積セル自体は正確に保持）
    while (this.splats.length > this.maxSplats) {
      const oldest = this.splats.shift();
      this._finishDrying(oldest);
      if (oldest.mesh.parent) oldest.mesh.parent.remove(oldest.mesh);
      if (oldest.ownsGeo) oldest.mesh.geometry.dispose();
      const aIdx = this._animSplats.indexOf(oldest);
      if (aIdx !== -1) this._animSplats.splice(aIdx, 1);
    }
  }

  /**
   * 毎フレーム更新（着弾広がりアニメ・壁垂れ・天井雫ポタリ）
   */
  update(dt) {
    if (dt <= 0) return;

    // 1. 着弾ベチャッ広がりアニメ（0.12秒で 0.6 → 1.08 → 1.0）
    const splatDur = PAINT_VFX_CFG.SPLAT_ANIM_DURATION;
    for (let i = this._animSplats.length - 1; i >= 0; i--) {
      const rec = this._animSplats[i];
      rec.animTime += dt;
      const t = rec.animTime / splatDur;
      if (t >= 1) {
        rec.mesh.scale.set(rec.baseScaleX, rec.baseScaleY, rec.baseScaleZ);
        this._animSplats.splice(i, 1);
      } else {
        const s = evalSplatPopScale(t);
        rec.mesh.scale.set(
          rec.baseScaleX * s,
          rec.baseScaleY * s,
          rec.ownsGeo ? rec.baseScaleZ * s : 1
        );
      }
    }

    // 2. 壁のペンキ垂れ（数秒かけて粘性っぽくゆっくり伸びて止まる）
    for (let i = this._animDrips.length - 1; i >= 0; i--) {
      const d = this._animDrips[i];
      if (d.delay > 0) {
        d.delay -= dt;
        continue;
      }
      d.elapsed += dt;
      const p = Math.min(1, d.elapsed / d.duration);
      // 最初少し速く垂れ始めて後半ねっとり減速
      const ease = 1 - Math.pow(1 - p, 2.4);
      const len = Math.max(0.01, d.targetLen * ease);
      d.mesh.scale.set(d.width * (1.0 - 0.14 * ease), len, 1);
      if (p >= 1) {
        this._animDrips.splice(i, 1);
      }
    }

    // 3. 天井の雫ポタリ
    for (let i = 0; i < this._ceilingDropPool.length; i++) {
      const drop = this._ceilingDropPool[i];
      if (!drop.active) continue;
      if (drop.delay > 0) {
        drop.delay -= dt;
        continue;
      }
      if (!drop.falling) {
        drop.swellT += dt;
        const p = Math.min(1, drop.swellT / drop.swellDur);
        const r = drop.baseRadius * (0.25 + 0.75 * Math.sin(p * Math.PI * 0.5));
        // 表面張力で縦に少し伸びながら膨らむ
        drop.mesh.scale.set(r * 0.85, r * (1.0 + p * 0.7), r * 0.85);
        if (p >= 1) {
          drop.falling = true;
          drop.velY = -0.35;
        }
      } else {
        drop.life -= dt;
        drop.velY -= PAINT_VFX_CFG.CEILING_DROP_GRAVITY * dt;
        drop.mesh.position.y += drop.velY * dt;
        const stretch = Math.min(2.4, 1.15 + Math.abs(drop.velY) * 0.08);
        drop.mesh.scale.set(drop.baseRadius * 0.62, drop.baseRadius * stretch, drop.baseRadius * 0.62);
        if (drop.mesh.position.y <= 0.08 || drop.life <= 0) {
          drop.active = false;
          drop.mesh.visible = false;
        }
      }
    }
    // 4. ペンキの乾き演出（着弾直後 clearcoat 1.0 → 5秒かけてしっとり落ち着き、乾き済み共有マテリアルへ移行）
    const dryDur = PAINT_VFX_CFG.DRY_DURATION;
    for (let i = this._dryingSplats.length - 1; i >= 0; i--) {
      const rec = this._dryingSplats[i];
      rec.dryTime += dt;
      if (rec.dryTime >= dryDur || !rec.drySlot) {
        this._finishDrying(rec);
      } else {
        const p = rec.dryTime / dryDur;
        const ease = 1 - Math.pow(1 - p, 1.8);
        const m = rec.drySlot.mat;
        m.clearcoat = THREE.MathUtils.lerp(PAINT_VFX_CFG.WET_CLEARCOAT, PAINT_VFX_CFG.DRY_CLEARCOAT, ease);
        m.clearcoatRoughness = THREE.MathUtils.lerp(
          PAINT_VFX_CFG.WET_CLEARCOAT_ROUGHNESS,
          PAINT_VFX_CFG.DRY_CLEARCOAT_ROUGHNESS,
          ease
        );
        m.roughness = THREE.MathUtils.lerp(PAINT_VFX_CFG.WET_ROUGHNESS, PAINT_VFX_CFG.DRY_ROUGHNESS, ease);
      }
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
      this._finishDrying(s);
      if (s.mesh.parent) s.mesh.parent.remove(s.mesh);
      if (s.ownsGeo) s.mesh.geometry.dispose();
    }
    this.splats.length = 0;
    this._animSplats.length = 0;
    this._dryingSplats.length = 0;
    for (const slot of this._dryingMatPool) {
      slot.inUse = false;
      slot.ownerRec = null;
    }

    for (const d of this._wallDrips) {
      this.group.remove(d.mesh);
    }
    this._wallDrips.length = 0;
    this._animDrips.length = 0;

    for (const drop of this._ceilingDropPool) {
      drop.active = false;
      drop.mesh.visible = false;
    }

    this.cells.clear();
    this.counts.player = 0;
    this.counts.enemy = 0;
    this._seq = 0;
  }
}
