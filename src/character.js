import * as THREE from 'three';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';
import { buildToyGunMesh } from './weapons.js';
import { getPaintSplatVariant } from './textures.js';
import { Spring, Spring3 } from './juice.js';
import { ARENA } from './constants.js';

/**
 * ソフトビニール人形アニメーション＆撃破物理の調整定数
 */
export const FIGURE_ANIM_CFG = {
  // 1. 待機アニメ（呼吸・重心移動・見回し）
  IDLE: {
    BREATH_PERIOD_SEC: 2.9,
    BREATH_SCALE_AMP: 0.024,       // 胸スケール 1.0〜1.024（視覚的に分かる柔らかな呼吸）
    SWAY_PERIOD_SEC: 4.0,
    SWAY_POS_X: 0.038,
    SWAY_TILT_Z: 0.068,
    LOOK_INTERVAL_MIN: 3.0,        // 見回し間隔 3〜5.6秒
    LOOK_INTERVAL_MAX: 5.6,
    LOOK_HOLD_MIN: 0.95,
    LOOK_HOLD_MAX: 1.55,
    LOOK_YAW_MIN: 0.38,
    LOOK_YAW_MAX: 0.64,
  },

  // 2. 二次運動（大きな丸頭と銃のバネ揺れ戻し）
  SPRING: {
    HEAD_K: 130,                   // 大きな丸頭が「ぽよん」と揺れる柔らかめバネ
    HEAD_D: 10.8,
    GUN_K: 185,
    GUN_D: 15.5,
    HEAD_MAX_ROT: 0.44,
    GUN_MAX_ROT: 0.42,
  },

  // 3. スクワッシュ＆ストレッチ（体積保存・重力軸基準）
  SQUASH: {
    SPRING_K: 230,
    SPRING_D: 14.5,
    JUMP_ANTICIPATE_SEC: 0.06,     // 踏み切り前のしゃがみ予備動作
    JUMP_ANTICIPATE_Y: 0.89,
    JUMP_STRETCH_Y: 1.06,          // 上昇中の縦伸び
    LAND_SQUASH_Y: 0.90,           // 着地時の縦潰れ
    MIN_Y: 0.78,
    MAX_Y: 1.15,
  },

  // 4. 走り・後退・横移動
  LOCOMOTION: {
    RUN_SPEED_START: 7.8,
    RUN_SPEED_FULL: 10.2,
    RUN_LEAN_FORWARD: 0.24,
    RUN_BOUNCE_AMP: 0.072,
    WALK_BOUNCE_AMP: 0.044,
  },

  // 5. その場旋回（Turn-in-place）
  TURN: {
    THRESHOLD_RAD: THREE.MathUtils.degToRad(50), // 50°超えで踏み替え
    STEP_DURATION: 0.24,
    MAX_OFFSET_RAD: THREE.MathUtils.degToRad(72),
  },

  // 6. 被弾リアクション
  HIT: {
    FLINCH_DURATION: 0.12,         // のけぞり時間 0.12秒
    ZERO_SHRUG_DURATION: 0.14,     // 0反射（0ダメージ）の首すくめ
    HEAD_FLINCH_ANGLE: 0.52,
    BODY_FLINCH_ANGLE: 0.34,
  },

  // 7. 重力切替空中宙返り
  FLIP: {
    DURATION: 0.48,                // 既存の重力回転と同期
  },

  // 8. 登場（リスポーン）エラスティック演出
  SPAWN: {
    DURATION: 0.35,                // scale 0 → 1.12 → 1.0（0.35秒）
    OVERSHOOT: 0.12,
    RING_DURATION: 0.48,
  },

  // 9. 撃破パーツ飛散物理
  DEBRIS: {
    MAX_COUNT: 42,
    MAX_RINGS: 28,
    GRAVITY_ACCEL: 20.5,
    RESTITUTION: 0.42,
    TANGENT_FRICTION: 0.76,
    ANGULAR_DAMP_BOUNCE: 0.62,
    ROLL_FRICTION: 3.8,
    BLINK_DURATION: 0.30,          // 消える前の点滅時間 0.3秒
    POP_DURATION: 0.07,            // 最後にポンッと膨らんで消える時間
    POP_SCALE: 1.24,
    PART_RADIUS: 0.14,
  },
};

const _dummyObj = new THREE.Object3D();
const _invMat = new THREE.Matrix4();
const _splatGeoBlob = new THREE.SphereGeometry(0.032, 10, 8);
const _ray = new THREE.Raycaster();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _axisY = new THREE.Vector3(0, 1, 0);
const _axisZ = new THREE.Vector3(0, 0, 1);

/**
 * 登場用エラスティック曲線: 0 -> 1.12 -> 1.0
 */
function evalSpawnElastic(t) {
  const x = Math.max(0, Math.min(1, t));
  if (x <= 0) return 0.001;
  if (x >= 1) return 1.0;
  const peakT = 0.64;
  if (x < peakT) {
    const u = x / peakT;
    const easeOut = 1 - Math.pow(1 - u, 3);
    return 0.001 + (1 + FIGURE_ANIM_CFG.SPAWN.OVERSHOOT) * easeOut;
  }
  const v = (x - peakT) / (1 - peakT);
  const settle = 0.5 * (1 + Math.cos(Math.PI * v));
  return 1.0 + FIGURE_ANIM_CFG.SPAWN.OVERSHOOT * settle;
}

/**
 * パステルカラーのソフトビニール／クレイドール風マテリアル
 * 体全体がインクと全く同じパステルカラー（柔らかなマット感）になり、
 * 相手の別パステル色のツヤツヤ濡れペンキが被弾時に鮮明に映える
 */
function makePastelVinylMaterial(colorHex = 0x72e8b7) {
  return new THREE.MeshPhysicalMaterial({
    color: colorHex,
    roughness: 0.56,
    metalness: 0.0,
    sheen: 0.3,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color(0xffffff),
    clearcoat: 0.08,
    clearcoatRoughness: 0.45,
  });
}

/**
 * なだらかな丸肩〜ぷっくり広がるAライン胴体の回転体ジオメトリ
 */
function createRoundedTorsoGeometry() {
  const pts = [
    new THREE.Vector2(0.001, -0.18),
    new THREE.Vector2(0.15, -0.175),
    new THREE.Vector2(0.225, -0.11),
    new THREE.Vector2(0.232, -0.02),
    new THREE.Vector2(0.215, 0.10),
    new THREE.Vector2(0.192, 0.22),
    new THREE.Vector2(0.162, 0.31),
    new THREE.Vector2(0.115, 0.365),
    new THREE.Vector2(0.055, 0.39),
    new THREE.Vector2(0.001, 0.395),
  ];
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.scale(1.04, 1.0, 0.88);
  geo.computeVertexNormals();
  return geo;
}

const _sharedTorsoGeo = createRoundedTorsoGeometry();

/**
 * スプラトゥーン風の濡れたツヤツヤ立体ペンキマテリアルを生成
 */
function createWetPaintMaterial(colorHex, variantIndex) {
  const { map, normalMap } = getPaintSplatVariant(variantIndex);
  return new THREE.MeshPhysicalMaterial({
    color: colorHex,
    map,
    normalMap,
    normalScale: new THREE.Vector2(1.55, 1.55),
    transparent: true,
    alphaTest: 0.04,
    roughness: 0.05,
    metalness: 0.03,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
    reflectivity: 0.95,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
}

/**
 * 顔なしの丸みソフトビニール人形キャラクター（ActionFigure）
 * - 待機呼吸・重心移動・見回し、大きな丸頭＆銃のバネ二次運動、重力軸スクワッシュ＆ストレッチ
 * - 走り/後退/横移動の専用足運び、その場旋回（50°踏み替え）、被弾のけぞり＆0反射首すくめ
 * - 重力切替の空中前転/側転、エラスティック登場、勝敗ポーズ（victory / defeat）
 * - 全パーツが階層追従する厳密一致ヒットボックスを維持
 */
export class ActionFigure {
  constructor(ownerId, bodyColorHex = 0x72e8b7) {
    this.ownerId = ownerId;
    this.bodyColorHex = typeof bodyColorHex === 'number' ? bodyColorHex : 0x72e8b7;
    this.root = new THREE.Group();
    this.root.name = `VinylFigure_${ownerId}`;
    this.hitboxMeshes = [];
    this.paintNodes = [];
    this._splatSeed = 0;
    this._layer = 0;

    this.vinylMat = makePastelVinylMaterial(this.bodyColorHex);

    // 二次運動＆ソフビ弾力バネ
    this.headSpring = new Spring3(FIGURE_ANIM_CFG.SPRING.HEAD_K, FIGURE_ANIM_CFG.SPRING.HEAD_D);
    this.gunSpring = new Spring3(FIGURE_ANIM_CFG.SPRING.GUN_K, FIGURE_ANIM_CFG.SPRING.GUN_D);
    this.squashSpring = new Spring(1.0, FIGURE_ANIM_CFG.SQUASH.SPRING_K, FIGURE_ANIM_CFG.SQUASH.SPRING_D);

    // アニメーション内部状態
    this.anim = {
      time: Math.random() * 10,
      walkPhase: 0,
      crouch: 0,
      pitch: 0,
      velF: 0,
      velR: 0,
      prevVelF: 0,
      prevVelR: 0,
      grounded: true,
      wasGrounded: true,
      landImpact: 0,
      recoil: 0,
      airTime: 0,
      dodge: 0,
      dodgeX: 0,
      dodgeZ: 0,
      runBlend: 0,

      // 見回し
      lookTimer: FIGURE_ANIM_CFG.IDLE.LOOK_INTERVAL_MIN +
        Math.random() * (FIGURE_ANIM_CFG.IDLE.LOOK_INTERVAL_MAX - FIGURE_ANIM_CFG.IDLE.LOOK_INTERVAL_MIN),
      lookHoldTimer: 0,
      lookTargetYaw: 0,
      lookCurrentYaw: 0,

      // ジャンプ予備動作
      jumpAnticipateTimer: 0,

      // その場旋回
      hasPrevQuat: false,
      prevRootQuat: new THREE.Quaternion(),
      prevRootUp: new THREE.Vector3(0, 1, 0),
      lowerBodyYawOffset: 0,
      turnStepTimer: 0,
      turnStepSign: 1,

      // 被弾リアクション
      hitTimer: 0,
      hitDuration: FIGURE_ANIM_CFG.HIT.FLINCH_DURATION,
      hitZone: 'body',
      hitDirLocal: new THREE.Vector3(0, 0, 1),
      hitStrength: 1.0,
      zeroShrugTimer: 0,

      // 重力切替宙返り
      flipTimer: 0,
      flipDuration: FIGURE_ANIM_CFG.FLIP.DURATION,
      flipMode: 'front', // 'front' | 'side'
      flipSign: 1,

      // 登場エラスティック
      spawnTimer: 0,
      spawnActive: false,

      // 勝敗ポーズ
      pose: null, // null | 'victory' | 'defeat'
      poseTime: 0,
    };

    this.currentWeaponId = 'ar';
    this.weaponMesh = null;

    this._buildHierarchy();
    this.setWeapon('ar');
  }

  _addPart(parent, geo, mat, zone, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1]) {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.scale.set(scale[0], scale[1], scale[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.hitbox = { ownerId: this.ownerId, zone, figure: this };
    parent.add(mesh);
    this.hitboxMeshes.push(mesh);
    return mesh;
  }

  _buildHierarchy() {
    // 重力軸基準のスクワッシュ＆ストレッチ＋登場スケール用ラッパー（足元 y=0 原点）
    this.bodyRig = new THREE.Group();
    this.root.add(this.bodyRig);

    // 重力切替の空中宙返り用ピボット（体中心の高さ y=0.72）
    this.flipPivot = new THREE.Group();
    this.flipPivot.position.set(0, 0.72, 0);
    this.bodyRig.add(this.flipPivot);

    // 骨盤（立ち姿勢で床から 0.62u → flipPivot からの相対 y = -0.10）
    this.pelvis = new THREE.Group();
    this.pelvis.position.set(0, -0.10, 0);
    this.flipPivot.add(this.pelvis);

    // 下腹部〜股の滑らかな丸み
    this._addPart(
      this.pelvis,
      new THREE.SphereGeometry(0.225, 24, 18),
      this.vinylMat,
      'body',
      [0, 0.02, 0],
      [0, 0, 0],
      [1.03, 0.85, 0.88]
    );

    // 腰→胸（なだらかな丸肩Aラインのワンピース胴体）
    this.waist = new THREE.Group();
    this.waist.position.set(0, 0.04, 0);
    this.pelvis.add(this.waist);

    this.chest = new THREE.Group();
    this.chest.position.set(0, 0.08, 0);
    this.waist.add(this.chest);

    this.torsoMesh = this._addPart(
      this.chest,
      _sharedTorsoGeo,
      this.vinylMat,
      'body',
      [0, 0.04, 0]
    );

    // 首 → 大きくてまん丸い頭（顔なし・ツルンとした球体）
    this.neck = new THREE.Group();
    this.neck.position.set(0, 0.41, 0);
    this.chest.add(this.neck);

    this.head = new THREE.Group();
    this.head.position.set(0, 0.31, 0);
    this.neck.add(this.head);

    this.headMesh = this._addPart(
      this.head,
      new THREE.SphereGeometry(0.365, 32, 26),
      this.vinylMat,
      'head',
      [0, 0, 0],
      [0, 0, 0],
      [1.03, 0.99, 1.0]
    );

    // ===== 両腕 =====
    const buildArm = (side) => {
      const s = side === 'L' ? -1 : 1;
      const shoulder = new THREE.Group();
      shoulder.position.set(s * 0.195, 0.31, 0);
      this.chest.add(shoulder);

      this._addPart(
        shoulder,
        new THREE.CapsuleGeometry(0.084, 0.17, 10, 18),
        this.vinylMat,
        'body',
        [s * 0.02, -0.11, 0]
      );

      const elbow = new THREE.Group();
      elbow.position.set(s * 0.02, -0.21, 0);
      shoulder.add(elbow);

      this._addPart(
        elbow,
        new THREE.CapsuleGeometry(0.088, 0.17, 10, 18),
        this.vinylMat,
        'body',
        [0, -0.11, 0]
      );

      const wrist = new THREE.Group();
      wrist.position.set(0, -0.20, 0);
      elbow.add(wrist);

      return { shoulder, elbow, wrist };
    };

    this.armL = buildArm('L');
    this.armR = buildArm('R');

    // 右手首にカラフルなトイガンマウント
    this.weaponMount = new THREE.Group();
    this.weaponMount.position.set(0.02, -0.02, -0.07);
    this.weaponMount.rotation.set(Math.PI / 2, 0, 0);
    this.armR.wrist.add(this.weaponMount);

    // ===== 両脚 =====
    const buildLeg = (side) => {
      const s = side === 'L' ? -1 : 1;
      const hip = new THREE.Group();
      hip.position.set(s * 0.125, -0.03, 0);
      this.pelvis.add(hip);

      this._addPart(
        hip,
        new THREE.CapsuleGeometry(0.106, 0.19, 10, 18),
        this.vinylMat,
        'body',
        [s * 0.01, -0.14, 0]
      );

      const knee = new THREE.Group();
      knee.position.set(s * 0.015, -0.27, 0);
      hip.add(knee);

      this._addPart(
        knee,
        new THREE.CapsuleGeometry(0.114, 0.19, 12, 18),
        this.vinylMat,
        'body',
        [0, -0.14, 0]
      );

      const ankle = new THREE.Group();
      ankle.position.set(0, -0.26, 0);
      knee.add(ankle);

      return { hip, knee, ankle };
    };

    this.legL = buildLeg('L');
    this.legR = buildLeg('R');
  }

  /**
   * アニメーション状態のリセット（リスポーン・リマッチ用）
   */
  resetAnimationState() {
    const a = this.anim;
    a.crouch = 0;
    a.velF = 0;
    a.velR = 0;
    a.prevVelF = 0;
    a.prevVelR = 0;
    a.grounded = true;
    a.wasGrounded = true;
    a.landImpact = 0;
    a.recoil = 0;
    a.airTime = 0;
    a.dodge = 0;
    a.runBlend = 0;
    a.jumpAnticipateTimer = 0;
    a.hasPrevQuat = false;
    a.lowerBodyYawOffset = 0;
    a.turnStepTimer = 0;
    a.hitTimer = 0;
    a.zeroShrugTimer = 0;
    a.flipTimer = 0;
    a.pose = null;
    a.poseTime = 0;
    this.headSpring.reset();
    this.gunSpring.reset();
    this.squashSpring.reset(1.0);
    this.flipPivot.rotation.set(0, 0, 0);
    this.bodyRig.scale.set(1, 1, 1);
    this.chest.scale.set(1, 1, 1);
  }

  /**
   * 体の色をインクの色と全く同じパステルカラーへ更新
   */
  setBodyColor(colorHex) {
    this.bodyColorHex = colorHex;
    this.vinylMat.color.setHex(colorHex);
    this.vinylMat.needsUpdate = true;
    if (this.weaponMesh) {
      const wid = this.currentWeaponId;
      this.currentWeaponId = null;
      this.setWeapon(wid);
    }
  }

  /**
   * 登場エラスティックアニメーション開始（scale 0 -> 1.12 -> 1.0, 0.35秒）
   */
  triggerSpawn() {
    this.resetAnimationState();
    this.anim.spawnActive = true;
    this.anim.spawnTimer = 0;
    this.bodyRig.scale.setScalar(0.001);
    this.headSpring.impulse(0, 0, (Math.random() - 0.5) * 3.5);
    this.gunSpring.impulse(-3.2, 0, 0);
  }

  /**
   * ジャンプ踏み切り予備動作（0.06秒しゃがみ圧縮 → 上昇ストレッチへ）
   */
  triggerJump() {
    this.anim.jumpAnticipateTimer = FIGURE_ANIM_CFG.SQUASH.JUMP_ANTICIPATE_SEC;
    this.squashSpring.impulse(-2.2);
    this.headSpring.impulse(1.8, 0, 0);
  }

  /**
   * 重力切替の空中前転／側転モーションを発火
   */
  triggerGravityFlip(mode = 'front', sideSign = 1) {
    this.anim.flipDuration = FIGURE_ANIM_CFG.FLIP.DURATION;
    this.anim.flipTimer = this.anim.flipDuration;
    this.anim.flipMode = mode === 'side' ? 'side' : 'front';
    this.anim.flipSign = sideSign >= 0 ? 1 : -1;
    this.squashSpring.impulse(-1.8);
    this.headSpring.impulse(3.2, 0, this.anim.flipSign * 2.2);
  }

  /**
   * 被弾リアクション（部位・弾方向・反射回数に応じてのけぞり／0反射は首すくめ）
   */
  triggerHitReaction({ zone = 'body', hitDirWorld = null, bounces = 1 } = {}) {
    if (bounces <= 0) {
      // 0反射（0ダメージ）：硬質プラスチックに弾かれて「カチン」と小さく首をすくめる
      this.anim.zeroShrugTimer = FIGURE_ANIM_CFG.HIT.ZERO_SHRUG_DURATION;
      this.headSpring.impulse(-2.6, (Math.random() - 0.5) * 2.8, (Math.random() - 0.5) * 2.4);
      this.squashSpring.impulse(-1.4);
      return;
    }

    const strength = bounces >= 3 ? 1.65 : bounces === 2 ? 1.32 : 1.0;
    this.anim.hitZone = zone === 'head' ? 'head' : 'body';
    this.anim.hitStrength = strength;
    this.anim.hitDuration = FIGURE_ANIM_CFG.HIT.FLINCH_DURATION;
    this.anim.hitTimer = this.anim.hitDuration;

    // ワールド弾方向をキャラのローカル空間へ変換（6方向重力対応）
    if (hitDirWorld && hitDirWorld.lengthSq() > 1e-6) {
      _q1.copy(this.root.quaternion).invert();
      this.anim.hitDirLocal.copy(hitDirWorld).normalize().applyQuaternion(_q1).normalize();
    } else {
      this.anim.hitDirLocal.set(0, 0, 1);
    }

    // 弾の方向へ丸頭と銃にバネ衝撃を注入
    const lx = this.anim.hitDirLocal.x;
    const lz = this.anim.hitDirLocal.z;
    const headMult = zone === 'head' ? 7.8 : 4.2;
    this.headSpring.impulse(lz * headMult * strength, -lx * 2.5 * strength, -lx * headMult * strength);
    this.gunSpring.impulse(lz * 2.6 * strength, lx * 2.2 * strength, -lx * 2.8 * strength);
    this.squashSpring.impulse(-1.8 * strength);
  }

  /**
   * 勝敗ポーズ切替（P4リザルト画面用：'victory' | 'defeat' | null）
   */
  playPose(pose) {
    if (pose === 'victory' || pose === 'defeat') {
      this.anim.pose = pose;
      this.anim.poseTime = 0;
      this.anim.spawnActive = false;
      this.anim.flipTimer = 0;
      this.flipPivot.rotation.set(0, 0, 0);
      this.bodyRig.scale.set(1, 1, 1);
      if (pose === 'victory') {
        this.headSpring.impulse(-2.8, 0, 2.2);
        this.gunSpring.impulse(-4.5, 0, 0);
      } else {
        this.headSpring.impulse(3.5, 0, 0);
        this.squashSpring.impulse(-2.6);
      }
    } else {
      this.anim.pose = null;
      this.anim.poseTime = 0;
    }
  }

  /**
   * ダメージを受けた時だけ、弾が当たった部位の表面にスプラトゥーン風のリアルな濡れペンキを付着させる
   */
  applyPaintSplat({ hitMesh, point, normal, colorHex }) {
    // 登場アニメ開始直後の極小スケール時は投影破綻を避ける
    if (this.bodyRig.scale.y < 0.25) return;

    const targetMesh = (hitMesh && this.hitboxMeshes.includes(hitMesh))
      ? hitMesh
      : this.findClosestHitboxMesh(point);
    if (!targetMesh) return;

    this.root.updateMatrixWorld(true);
    targetMesh.updateWorldMatrix(true, false);

    const variantIdx = this._splatSeed++;
    const paintMat = createWetPaintMaterial(colorHex, variantIdx);

    _dummyObj.position.copy(point);
    _v1.copy(point).add(normal);
    _dummyObj.lookAt(_v1);
    _dummyObj.rotateZ(Math.random() * Math.PI * 2);

    const isHead = targetMesh.userData?.hitbox?.zone === 'head';
    const splatDiameter = isHead
      ? 0.46 + Math.random() * 0.14
      : 0.35 + Math.random() * 0.12;
    const decalSize = _v2.set(splatDiameter, splatDiameter, splatDiameter * 0.9);

    try {
      const decalGeo = new DecalGeometry(targetMesh, point, _dummyObj.rotation, decalSize);
      if (decalGeo.attributes.position && decalGeo.attributes.position.count > 0) {
        _invMat.copy(targetMesh.matrixWorld).invert();
        decalGeo.applyMatrix4(_invMat);

        const decalMesh = new THREE.Mesh(decalGeo, paintMat);
        decalMesh.layers.mask = targetMesh.layers.mask;
        decalMesh.userData.isPaintDecal = true;
        targetMesh.add(decalMesh);
        this.paintNodes.push({ parent: targetMesh, mesh: decalMesh, geo: decalGeo, mat: paintMat });
      } else {
        decalGeo.dispose();
        paintMat.dispose();
      }
    } catch {
      paintMat.dispose();
    }

    const dropMat = new THREE.MeshPhysicalMaterial({
      color: colorHex,
      roughness: 0.04,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
    });
    _invMat.copy(targetMesh.matrixWorld).invert();
    const localNormal = _v3.copy(normal).transformDirection(_invMat).normalize();

    const dropCount = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < dropCount; i++) {
      _v4.set(
        (Math.random() - 0.5) * splatDiameter * 0.38,
        (Math.random() - 0.5) * splatDiameter * 0.38,
        (Math.random() - 0.5) * splatDiameter * 0.38
      );
      _v4.addScaledVector(normal, -_v4.dot(normal));
      const localDropPos = _v1.copy(point).add(_v4).addScaledVector(normal, 0.004).applyMatrix4(_invMat);

      const dropMesh = new THREE.Mesh(_splatGeoBlob, dropMat);
      dropMesh.position.copy(localDropPos);
      dropMesh.quaternion.setFromUnitVectors(_axisY, localNormal);
      const s = 0.55 + Math.random() * 0.65;
      dropMesh.scale.set(s, s * 0.38, s);
      dropMesh.layers.mask = targetMesh.layers.mask;
      dropMesh.userData.isPaintDecal = true;
      targetMesh.add(dropMesh);
      this.paintNodes.push({
        parent: targetMesh,
        mesh: dropMesh,
        geo: null,
        mat: i === 0 ? dropMat : null,
      });
    }

    while (this.paintNodes.length > 28) {
      const old = this.paintNodes.shift();
      old.parent.remove(old.mesh);
      if (old.geo) old.geo.dispose();
      if (old.mat) old.mat.dispose();
    }
  }

  /**
   * オンライン受信時などメッシュ参照が無い場合にワールド座標から最寄りの部位メッシュを特定
   */
  findClosestHitboxMesh(worldPoint) {
    this.root.updateMatrixWorld(true);
    let best = this.headMesh || this.hitboxMeshes[0];
    let bestDist = Infinity;
    for (const m of this.hitboxMeshes) {
      m.getWorldPosition(_v1);
      const d = _v1.distanceToSquared(worldPoint);
      if (d < bestDist) {
        bestDist = d;
        best = m;
      }
    }
    return best;
  }

  /**
   * リスポーン時に付着したペンキをすべて洗い流して素体に戻す
   */
  clearPaint() {
    for (const item of this.paintNodes) {
      item.parent.remove(item.mesh);
      if (item.geo) item.geo.dispose();
      if (item.mat) item.mat.dispose();
    }
    this.paintNodes.length = 0;
  }

  setLayer(layer) {
    this._layer = layer;
    this.root.traverse((obj) => obj.layers.set(layer));
  }

  setWeapon(weaponId) {
    if (this.currentWeaponId === weaponId && this.weaponMesh) return;
    this.currentWeaponId = weaponId;
    if (this.weaponMesh) {
      this.weaponMount.remove(this.weaponMesh);
    }
    this.weaponMesh = buildToyGunMesh(weaponId, this.bodyColorHex);
    this.weaponMesh.scale.setScalar(0.88);
    this.weaponMesh.traverse((obj) => obj.layers.set(this._layer));
    this.weaponMount.add(this.weaponMesh);
  }

  triggerRecoil(amount = 0.22) {
    this.anim.recoil = Math.min(0.45, this.anim.recoil + amount);
    // 発砲時の二次運動インパルス（銃が跳ね、頭もわずかに反動で揺れる）
    this.gunSpring.impulse(amount * 14.0, (Math.random() - 0.5) * amount * 6.0, (Math.random() - 0.5) * amount * 8.0);
    this.headSpring.impulse(amount * 4.5, 0, (Math.random() - 0.5) * amount * 2.5);
  }

  getMuzzleWorldPosition(out = new THREE.Vector3()) {
    this.root.updateMatrixWorld(true);
    if (this.weaponMesh && this.weaponMesh.userData.muzzleOffset) {
      out.copy(this.weaponMesh.userData.muzzleOffset);
      this.weaponMesh.localToWorld(out);
      return out;
    }
    out.set(0.22, 1.05, -0.55);
    return this.root.localToWorld(out);
  }

  /**
   * 勝敗ポーズ専用アニメーション更新
   */
  _updatePoseAnimation(dt) {
    const a = this.anim;
    a.poseTime += dt;
    const t = a.poseTime;

    this.flipPivot.rotation.set(0, 0, 0);

    if (a.pose === 'victory') {
      // 勝利ポーズ：銃を高く掲げてリズミカルにジャンプ！
      const hopPhase = t * 5.6;
      const hop = Math.max(0, Math.sin(hopPhase));
      const hopHeight = hop * hop * 0.26;
      const squashTarget = hop > 0.35 ? 1.07 : (Math.sin(hopPhase) < -0.6 ? 0.91 : 1.0);
      this.squashSpring.setTarget(squashTarget);
      const yScale = THREE.MathUtils.clamp(this.squashSpring.update(dt), 0.84, 1.14);
      const xzScale = 1 / Math.sqrt(yScale);
      this.bodyRig.scale.set(xzScale, yScale, xzScale);

      this.pelvis.position.set(0, -0.10 + hopHeight, 0);
      this.pelvis.rotation.set(-0.08 * hop, Math.sin(t * 2.8) * 0.16, Math.sin(t * 5.6) * 0.08);

      this.waist.rotation.set(-0.10, 0, Math.sin(t * 2.8) * 0.06);
      this.chest.rotation.set(-0.12 - hop * 0.08, -0.08, 0);
      this.chest.scale.set(1, 1, 1);

      this.neck.rotation.set(-0.18 + Math.sin(t * 5.6) * 0.12, Math.sin(t * 2.8) * 0.18, Math.cos(t * 5.6) * 0.10);

      // 右手は銃を空へ高く掲げる！左手も元気よくV字バンザイ振り（XYZ順なので常に右+Z / 左-Zで外開き）
      this.armR.shoulder.rotation.set(Math.PI * 0.84 + Math.sin(t * 5.6) * 0.16, -0.08, 0.44 + Math.sin(t * 5.6) * 0.06);
      this.armR.elbow.rotation.set(0.20, 0, 0);
      this.armR.wrist.rotation.set(-0.22, 0, 0);

      this.armL.shoulder.rotation.set(Math.PI * 0.78 + Math.cos(t * 5.6) * 0.22, 0.14, -0.48 - Math.cos(t * 5.6) * 0.08);
      this.armL.elbow.rotation.set(0.24, 0, 0);
      this.armL.wrist.rotation.set(0, 0, 0);

      // 跳ねるとき脚を軽く曲げて元気よく
      this.legL.hip.rotation.set(hop * 0.45, 0, -0.14);
      this.legL.knee.rotation.set(-hop * 0.85 - 0.05, 0, 0);
      this.legR.hip.rotation.set(hop * 0.32, 0, 0.14);
      this.legR.knee.rotation.set(-hop * 0.65 - 0.05, 0, 0);
    } else {
      // 敗北ポーズ：床にぺたんと座り込んでしょんぼりうなだれる
      const sitBlend = 1 - Math.exp(-6.5 * t);
      const sigh = Math.sin(t * 2.1);
      this.squashSpring.setTarget(0.95 + sigh * 0.015);
      const yScale = THREE.MathUtils.clamp(this.squashSpring.update(dt), 0.86, 1.06);
      const xzScale = 1 / Math.sqrt(yScale);
      this.bodyRig.scale.set(xzScale, yScale, xzScale);

      // 骨盤を床付近まで落とす（y = -0.10 -> -0.50、足元 y=0.22 付近にぺたん）
      this.pelvis.position.set(0, THREE.MathUtils.lerp(-0.10, -0.50, sitBlend), 0.05 * sitBlend);
      this.pelvis.rotation.set(-0.14 * sitBlend, 0, 0);

      this.waist.rotation.set(-0.24 * sitBlend + sigh * 0.025, 0, 0);
      this.chest.rotation.set(-0.22 * sitBlend + sigh * 0.03, 0, 0);
      const bScale = 1.0 + (0.5 + 0.5 * sigh) * 0.022;
      this.chest.scale.set(bScale, bScale, bScale);

      // 大きな丸頭をしょんぼり前へ垂れて小さく左右に揺れる
      this.neck.rotation.set(-0.42 * sitBlend + sigh * 0.05, Math.sin(t * 0.9) * 0.14, Math.sin(t * 0.9) * 0.07);

      // 両腕は胴体の外側へ開いて床・膝の横へダランと下ろす（下向き腕なので右+Z / 左-Z で外開き）
      this.armR.shoulder.rotation.set(0.32 * sitBlend, -0.12, 0.42 + sigh * 0.03);
      this.armR.elbow.rotation.set(0.42 * sitBlend, 0, 0);
      this.armR.wrist.rotation.set(0.18, 0, 0);

      this.armL.shoulder.rotation.set(0.36 * sitBlend, 0.12, -0.42 - sigh * 0.03);
      this.armL.elbow.rotation.set(0.38 * sitBlend, 0, 0);
      this.armL.wrist.rotation.set(0, 0, 0);

      // 両脚を前へハの字に投げ出してぺたん座り
      this.legL.hip.rotation.set(1.38 * sitBlend, 0.28 * sitBlend, -0.26 * sitBlend);
      this.legL.knee.rotation.set(-0.28 * sitBlend, 0, 0);
      this.legR.hip.rotation.set(1.38 * sitBlend, -0.28 * sitBlend, 0.26 * sitBlend);
      this.legR.knee.rotation.set(-0.28 * sitBlend, 0, 0);
    }

    // 勝敗ポーズ中も頭と銃のバネ二次運動は継続
    this.headSpring.setTarget(0, 0, 0);
    this.gunSpring.setTarget(0, 0, 0);
    const hRot = this.headSpring.update(dt);
    const gRot = this.gunSpring.update(dt);
    this.head.rotation.set(
      THREE.MathUtils.clamp(hRot.x, -0.4, 0.4),
      THREE.MathUtils.clamp(hRot.y, -0.4, 0.4),
      THREE.MathUtils.clamp(hRot.z, -0.4, 0.4)
    );
    this.weaponMount.rotation.set(
      Math.PI / 2 + THREE.MathUtils.clamp(gRot.x, -0.4, 0.4),
      THREE.MathUtils.clamp(gRot.y, -0.4, 0.4),
      THREE.MathUtils.clamp(gRot.z, -0.4, 0.4)
    );
  }

  /**
   * 毎フレームのプロシージャル全身アニメーション更新
   */
  updateAnimation(state) {
    const dt = Math.min(state.dt || 0.016, 0.05);
    if (dt <= 0) return;

    const a = this.anim;
    a.time += dt;

    // 勝敗ポーズ中は専用モーションを実行
    if (a.pose) {
      this._updatePoseAnimation(dt);
      return;
    }

    const k = 1 - Math.exp(-14 * dt);

    a.prevVelF = a.velF;
    a.prevVelR = a.velR;
    a.crouch = THREE.MathUtils.lerp(a.crouch, state.crouchTarget ? 1 : 0, 1 - Math.exp(-12 * dt));
    a.pitch = THREE.MathUtils.lerp(a.pitch, state.pitch || 0, 1 - Math.exp(-18 * dt));
    a.velF = THREE.MathUtils.lerp(a.velF, state.velF || 0, k);
    a.velR = THREE.MathUtils.lerp(a.velR, state.velR || 0, k);
    a.recoil = Math.max(0, a.recoil - dt * 2.4);
    a.dodge = THREE.MathUtils.lerp(a.dodge, state.dodgeAmount || 0, 1 - Math.exp(-22 * dt));
    a.dodgeX = THREE.MathUtils.lerp(a.dodgeX, state.dodgeDirX || 0, 1 - Math.exp(-18 * dt));
    a.dodgeZ = THREE.MathUtils.lerp(a.dodgeZ, state.dodgeDirZ || 0, 1 - Math.exp(-18 * dt));

    // root の回転変化から「その場旋回角速度」＆「重力アップ急変（オンライン宙返り自動検知）」を取得
    let yawRate = 0;
    const curUp = _v1.copy(_axisY).applyQuaternion(this.root.quaternion).normalize();
    if (a.hasPrevQuat) {
      const upDot = curUp.dot(a.prevRootUp);
      if (upDot < 0.72 && a.flipTimer <= 0 && !state.grounded) {
        // オンライン相手などで重力面が大きく切り替わったら自動で空中宙返りを発動
        this.triggerGravityFlip(Math.abs(a.velR) > Math.abs(a.velF) ? 'side' : 'front', a.velR >= 0 ? 1 : -1);
      }
      // ローカルY軸（重力アップ軸）まわりの旋回角差分を抽出
      _q1.copy(a.prevRootQuat).invert().multiply(this.root.quaternion).normalize();
      if (_q1.w < 0) _q1.set(-_q1.x, -_q1.y, -_q1.z, -_q1.w);
      const dYaw = 2 * Math.atan2(_q1.y, _q1.w);
      if (Math.abs(dYaw) < 1.8) {
        yawRate = dYaw / dt;
        // 静止時のその場旋回オフセットを蓄積
        const curHoriz = Math.hypot(a.velF, a.velR);
        if (curHoriz < 0.45 && a.grounded && a.dodge < 0.1) {
          a.lowerBodyYawOffset = THREE.MathUtils.clamp(
            a.lowerBodyYawOffset - dYaw,
            -FIGURE_ANIM_CFG.TURN.MAX_OFFSET_RAD,
            FIGURE_ANIM_CFG.TURN.MAX_OFFSET_RAD
          );
          if (Math.abs(a.lowerBodyYawOffset) >= FIGURE_ANIM_CFG.TURN.THRESHOLD_RAD && a.turnStepTimer <= 0) {
            a.turnStepTimer = FIGURE_ANIM_CFG.TURN.STEP_DURATION;
            a.turnStepSign = Math.sign(a.lowerBodyYawOffset) || 1;
          }
        }
      }
    }
    a.prevRootQuat.copy(this.root.quaternion);
    a.prevRootUp.copy(curUp);
    a.hasPrevQuat = true;

    // 急停止・急加速・急旋回に対する頭＆銃のバネ二次運動インパルス
    const accelF = THREE.MathUtils.clamp((a.velF - a.prevVelF) / dt, -45, 45);
    const accelR = THREE.MathUtils.clamp((a.velR - a.prevVelR) / dt, -45, 45);
    const clampedYawRate = THREE.MathUtils.clamp(yawRate, -12, 12);

    this.headSpring.impulse(
      -accelF * 0.085 * dt * 28,
      -clampedYawRate * 0.34 * dt * 20,
      accelR * 0.09 * dt * 28 + clampedYawRate * 0.22 * dt * 20
    );
    this.gunSpring.impulse(
      -accelF * 0.04 * dt * 20,
      -clampedYawRate * 0.30 * dt * 22,
      accelR * 0.06 * dt * 22
    );

    // 接地・離陸・着地インパクト＆スクワッシュ＆ストレッチ
    const grounded = state.grounded !== false;
    if (!grounded && a.wasGrounded) {
      // 離陸瞬間：伸び方向へインパルス
      this.squashSpring.impulse(1.9);
      this.headSpring.impulse(1.6, 0, 0);
    }
    if (grounded && !a.wasGrounded && a.airTime > 0.10) {
      const impact = Math.min(1.0, 0.38 + a.airTime * 0.78);
      a.landImpact = impact;
      // 着地で縦に 0.90 へ潰れてバネで「ぽよん」と弾む
      const landSquash = THREE.MathUtils.lerp(0.94, FIGURE_ANIM_CFG.SQUASH.LAND_SQUASH_Y, impact);
      this.squashSpring.snap(landSquash);
      this.squashSpring.impulse(-1.4 * impact);
      // 大きな丸頭が着地衝撃で遅れて大きくお辞儀→ぽよんと戻る
      this.headSpring.impulse(-7.2 * impact, 0, (Math.random() - 0.5) * 2.2 * impact);
      this.gunSpring.impulse(-4.5 * impact, 0, 0);
      if (a.airTime > 0.14 && state.onLand) state.onLand();
    }
    if (!grounded) {
      a.airTime += dt;
    } else {
      a.airTime = 0;
    }
    a.wasGrounded = grounded;
    a.grounded = grounded;
    a.landImpact = THREE.MathUtils.lerp(a.landImpact, 0, 1 - Math.exp(-10 * dt));

    // ジャンプ予備動作タイマー
    if (a.jumpAnticipateTimer > 0) {
      a.jumpAnticipateTimer = Math.max(0, a.jumpAnticipateTimer - dt);
    }

    // スクワッシュ＆ストレッチ目標（体積保存・重力軸基準）
    let squashTarget = 1.0;
    if (a.jumpAnticipateTimer > 0) {
      squashTarget = FIGURE_ANIM_CFG.SQUASH.JUMP_ANTICIPATE_Y;
    } else if (!grounded) {
      const upVel = typeof state.upSpeed === 'number' ? state.upSpeed : (a.airTime < 0.32 ? 4.0 : -2.0);
      if (upVel > 0.6) {
        squashTarget = FIGURE_ANIM_CFG.SQUASH.JUMP_STRETCH_Y;
      } else if (upVel < -4.0) {
        squashTarget = 1.03;
      }
    }
    this.squashSpring.setTarget(squashTarget);
    const squashY = THREE.MathUtils.clamp(
      this.squashSpring.update(dt),
      FIGURE_ANIM_CFG.SQUASH.MIN_Y,
      FIGURE_ANIM_CFG.SQUASH.MAX_Y
    );
    const squashXZ = 1.0 / Math.sqrt(squashY);

    // 登場エラスティックスケール（0 -> 1.12 -> 1.0, 0.35秒）
    let spawnScale = 1.0;
    if (a.spawnActive) {
      a.spawnTimer += dt;
      const p = Math.min(1, a.spawnTimer / FIGURE_ANIM_CFG.SPAWN.DURATION);
      spawnScale = evalSpawnElastic(p);
      if (p >= 1) {
        a.spawnActive = false;
        spawnScale = 1.0;
      }
    }
    this.bodyRig.scale.set(squashXZ * spawnScale, squashY * spawnScale, squashXZ * spawnScale);

    // 速度・走り度合い・待機度合い
    const horizSpeed = Math.hypot(a.velF, a.velR);
    const speedNorm = Math.min(1.4, horizSpeed / 7.5);
    const targetRun = grounded && a.crouch < 0.25 && a.velF > 2.0
      ? THREE.MathUtils.clamp(
        (horizSpeed - FIGURE_ANIM_CFG.LOCOMOTION.RUN_SPEED_START) /
        (FIGURE_ANIM_CFG.LOCOMOTION.RUN_SPEED_FULL - FIGURE_ANIM_CFG.LOCOMOTION.RUN_SPEED_START),
        0,
        1
      )
      : 0;
    a.runBlend = THREE.MathUtils.lerp(a.runBlend, targetRun, 1 - Math.exp(-10 * dt));

    if (grounded && horizSpeed > 0.2) {
      a.walkPhase += dt * (5.2 + horizSpeed * (0.96 + a.runBlend * 0.16));
    }

    const idleWeight = grounded && a.dodge < 0.08
      ? THREE.MathUtils.clamp(1 - horizSpeed / 1.2, 0, 1)
      : 0;

    // 1. 待機アニメ（呼吸・重心移動・ランダム見回し）
    const breathPhase = a.time * ((Math.PI * 2) / FIGURE_ANIM_CFG.IDLE.BREATH_PERIOD_SEC);
    const breathWave = 0.5 + 0.5 * Math.sin(breathPhase);
    const breathScale = 1.0 + breathWave * FIGURE_ANIM_CFG.IDLE.BREATH_SCALE_AMP * (0.35 + 0.65 * idleWeight);
    this.chest.scale.set(breathScale, breathScale, breathScale);

    const swayPhase = a.time * ((Math.PI * 2) / FIGURE_ANIM_CFG.IDLE.SWAY_PERIOD_SEC);
    const idleSwayX = Math.sin(swayPhase) * FIGURE_ANIM_CFG.IDLE.SWAY_POS_X * idleWeight;
    const idleSwayTilt = Math.sin(swayPhase) * FIGURE_ANIM_CFG.IDLE.SWAY_TILT_Z * idleWeight;

    // ランダム見回し（6〜10秒ごとに頭を左右へ）
    if (idleWeight > 0.7 && a.recoil < 0.05 && a.hitTimer <= 0) {
      if (a.lookHoldTimer > 0) {
        a.lookHoldTimer -= dt;
        if (a.lookHoldTimer <= 0) {
          a.lookTargetYaw = 0;
        }
      } else {
        a.lookTimer -= dt;
        if (a.lookTimer <= 0) {
          const cfg = FIGURE_ANIM_CFG.IDLE;
          const sign = Math.random() < 0.5 ? -1 : 1;
          a.lookTargetYaw = sign * (cfg.LOOK_YAW_MIN + Math.random() * (cfg.LOOK_YAW_MAX - cfg.LOOK_YAW_MIN));
          a.lookHoldTimer = cfg.LOOK_HOLD_MIN + Math.random() * (cfg.LOOK_HOLD_MAX - cfg.LOOK_HOLD_MIN);
          a.lookTimer = cfg.LOOK_INTERVAL_MIN + Math.random() * (cfg.LOOK_INTERVAL_MAX - cfg.LOOK_INTERVAL_MIN);
        }
      }
    } else {
      a.lookTargetYaw = 0;
      a.lookHoldTimer = 0;
    }
    a.lookCurrentYaw = THREE.MathUtils.lerp(a.lookCurrentYaw, a.lookTargetYaw, 1 - Math.exp(-6.5 * dt));

    // その場旋回の踏み替え進行
    let turnStepLiftL = 0;
    let turnStepLiftR = 0;
    if (horizSpeed > 0.45 || !grounded || a.dodge > 0.1) {
      a.lowerBodyYawOffset = THREE.MathUtils.lerp(a.lowerBodyYawOffset, 0, 1 - Math.exp(-14 * dt));
      a.turnStepTimer = 0;
    } else if (a.turnStepTimer > 0) {
      a.turnStepTimer = Math.max(0, a.turnStepTimer - dt);
      const p = 1 - a.turnStepTimer / FIGURE_ANIM_CFG.TURN.STEP_DURATION;
      a.lowerBodyYawOffset = THREE.MathUtils.lerp(a.lowerBodyYawOffset, 0, 1 - Math.exp(-16 * dt));
      // 小刻みに左右交互へトントン踏み替え
      const stepWave = Math.sin(p * Math.PI * 2);
      turnStepLiftL = Math.max(0, stepWave) * 0.48;
      turnStepLiftR = Math.max(0, -stepWave) * 0.48;
    }

    // 被弾リアクション計算（0.12秒のけぞり & 0反射首すくめ）
    let hitBodyX = 0;
    let hitBodyZ = 0;
    let hitHeadX = 0;
    let hitHeadZ = 0;
    let zeroShrug = 0;

    if (a.hitTimer > 0) {
      a.hitTimer = Math.max(0, a.hitTimer - dt);
      const p = a.hitTimer / a.hitDuration;
      // 立ち上がり速く・戻りは滑らか
      const env = Math.sin(p * Math.PI);
      const lx = a.hitDirLocal.x;
      const lz = a.hitDirLocal.z;
      if (a.hitZone === 'head') {
        hitHeadX = lz * FIGURE_ANIM_CFG.HIT.HEAD_FLINCH_ANGLE * a.hitStrength * env;
        hitHeadZ = -lx * FIGURE_ANIM_CFG.HIT.HEAD_FLINCH_ANGLE * a.hitStrength * env;
        hitBodyX = lz * FIGURE_ANIM_CFG.HIT.BODY_FLINCH_ANGLE * 0.45 * a.hitStrength * env;
      } else {
        hitBodyX = lz * FIGURE_ANIM_CFG.HIT.BODY_FLINCH_ANGLE * a.hitStrength * env;
        hitBodyZ = -lx * FIGURE_ANIM_CFG.HIT.BODY_FLINCH_ANGLE * a.hitStrength * env;
        hitHeadX = lz * FIGURE_ANIM_CFG.HIT.HEAD_FLINCH_ANGLE * 0.5 * a.hitStrength * env;
      }
    }
    if (a.zeroShrugTimer > 0) {
      a.zeroShrugTimer = Math.max(0, a.zeroShrugTimer - dt);
      const p = a.zeroShrugTimer / FIGURE_ANIM_CFG.HIT.ZERO_SHRUG_DURATION;
      zeroShrug = Math.sin(p * Math.PI);
    }

    // 重力切替の空中前転／側転モーション
    let flipTuck = 0;
    if (a.flipTimer > 0) {
      a.flipTimer = Math.max(0, a.flipTimer - dt);
      const p = 1 - a.flipTimer / a.flipDuration;
      // 最初と最後で滑らかに速度0、中央でギュッと丸まる
      const ease = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) * 0.5;
      flipTuck = Math.sin(p * Math.PI);
      const angle = ease * Math.PI * 2;
      if (a.flipMode === 'side') {
        this.flipPivot.rotation.set(0, 0, -angle * a.flipSign);
      } else {
        this.flipPivot.rotation.set(-angle, 0, 0);
      }
      if (a.flipTimer <= 0 || (grounded && p > 0.55)) {
        a.flipTimer = 0;
        this.flipPivot.rotation.set(0, 0, 0);
      }
    } else {
      this.flipPivot.rotation.set(0, 0, 0);
    }

    const crouch = a.crouch;
    const land = a.landImpact;
    const dodge = a.dodge;
    const run = a.runBlend;

    // 2. 骨盤位置・回転（呼吸・重心移動・走り弾み・しゃがみ・着地・弾よけ・その場旋回）
    const bounceAmp = THREE.MathUtils.lerp(
      FIGURE_ANIM_CFG.LOCOMOTION.WALK_BOUNCE_AMP,
      FIGURE_ANIM_CFG.LOCOMOTION.RUN_BOUNCE_AMP,
      run
    );
    const rawBounce = Math.abs(Math.sin(a.walkPhase));
    // 走り時は地面を蹴り上げる「弾み」を強調
    const shapedBounce = THREE.MathUtils.lerp(rawBounce, Math.pow(rawBounce, 0.72), run);
    const walkBob = grounded ? shapedBounce * bounceAmp * Math.min(1.1, speedNorm) : 0;
    const jumpAnticDip = a.jumpAnticipateTimer > 0 ? 0.09 : 0;

    const basePelvisY = -0.10
      - crouch * 0.26
      - land * 0.13
      - dodge * 0.24
      - jumpAnticDip
      + walkBob * (1 - dodge)
      + flipTuck * 0.08;
    this.pelvis.position.set(
      idleSwayX,
      basePelvisY,
      crouch * 0.05 - dodge * a.dodgeZ * 0.14
    );

    const isBackpedal = a.velF < -0.5;
    const tiltForward = THREE.MathUtils.clamp(-a.velF * 0.022, -0.22, 0.16)
      - run * FIGURE_ANIM_CFG.LOCOMOTION.RUN_LEAN_FORWARD
      + (isBackpedal ? 0.08 : 0)
      - crouch * 0.24
      - land * 0.14
      - dodge * a.dodgeZ * 0.62
      - flipTuck * 0.42;
    const tiltSide = THREE.MathUtils.clamp(-a.velR * 0.028, -0.20, 0.20)
      - dodge * a.dodgeX * 0.72
      + idleSwayTilt;

    this.pelvis.rotation.set(
      land * 0.1 - dodge * a.dodgeZ * 0.35 + hitBodyX * 0.35,
      a.lowerBodyYawOffset,
      tiltSide * 0.72 + hitBodyZ * 0.35
    );

    // 3. 腰・胸・首・丸頭（上半身はその場旋回を相殺して正面を向き続ける）
    const aimPitch = THREE.MathUtils.clamp(a.pitch, -1.2, 1.2);
    const runTwist = grounded ? Math.sin(a.walkPhase) * 0.12 * run : 0;

    this.waist.rotation.set(
      tiltForward * 0.65 + aimPitch * 0.2 + hitBodyX * 0.65 - flipTuck * 0.35,
      -a.lowerBodyYawOffset * 0.55 + runTwist,
      tiltSide * 0.48 + hitBodyZ * 0.55
    );

    this.chest.rotation.x = aimPitch * 0.34 + a.recoil * 0.16 - dodge * 0.24 + hitBodyX * 0.45 - flipTuck * 0.25;
    const targetChestY = 0.12 - a.lowerBodyYawOffset * 0.45 + dodge * a.dodgeX * 0.35 + runTwist * 0.5;
    this.chest.rotation.y = THREE.MathUtils.lerp(this.chest.rotation.y, targetChestY, k);
    this.chest.rotation.z = hitBodyZ * 0.35;

    // 首のベース姿勢（エイム＋見回し＋被弾のけぞり＋0反射すくめ）
    this.neck.position.y = 0.41 - zeroShrug * 0.055;
    this.neck.rotation.set(
      aimPitch * 0.36 - tiltForward * 0.26 + dodge * 0.22 + hitHeadX - flipTuck * 0.32 - zeroShrug * 0.16,
      -0.12 + a.lookCurrentYaw - dodge * a.dodgeX * 0.25,
      hitHeadZ + a.lookCurrentYaw * 0.12
    );

    // 大きな丸頭のバネ二次運動を適用（ぽよん揺れ）
    this.headSpring.setTarget(0, 0, 0);
    const hSpring = this.headSpring.update(dt);
    const maxHR = FIGURE_ANIM_CFG.SPRING.HEAD_MAX_ROT;
    this.head.rotation.set(
      THREE.MathUtils.clamp(hSpring.x, -maxHR, maxHR),
      THREE.MathUtils.clamp(hSpring.y, -maxHR, maxHR),
      THREE.MathUtils.clamp(hSpring.z, -maxHR, maxHR)
    );

    // 4. 両腕（構え・走り時の腕振り＆弾み・0反射肩すくめ・空中丸まり）
    const runArmSwing = grounded ? Math.sin(a.walkPhase) * 0.34 * run : 0;
    const breathShoulder = breathWave * 0.025 * idleWeight;
    const shrugRaise = zeroShrug * 0.24;

    const armAimX = Math.PI * 0.42 + aimPitch * 0.45 + a.recoil * 0.42 - dodge * 0.18 - run * 0.16 - flipTuck * 0.45;
    this.armR.shoulder.rotation.set(
      armAimX + runArmSwing * 0.45,
      -0.06,
      -0.14 - dodge * a.dodgeX * 0.28 - shrugRaise - breathShoulder
    );
    this.armR.elbow.rotation.set(0.22 - a.recoil * 0.25 + dodge * 0.35 + run * 0.22 + flipTuck * 0.65, 0, 0);
    this.armR.wrist.rotation.set(-0.1, 0, 0);

    this.armL.shoulder.rotation.set(
      armAimX - 0.16 - runArmSwing * 0.95,
      0.36 - run * 0.18,
      -0.28 - dodge * a.dodgeX * 0.45 + shrugRaise + breathShoulder
    );
    this.armL.elbow.rotation.set(0.45 + dodge * 0.35 + run * 0.42 + flipTuck * 0.72, -0.15, 0);
    this.armL.wrist.rotation.set(0, 0, 0);

    // 銃の二次運動バネ
    this.gunSpring.setTarget(0, 0, 0);
    const gSpring = this.gunSpring.update(dt);
    const maxGR = FIGURE_ANIM_CFG.SPRING.GUN_MAX_ROT;
    this.weaponMount.rotation.set(
      Math.PI / 2 + THREE.MathUtils.clamp(gSpring.x, -maxGR, maxGR),
      THREE.MathUtils.clamp(gSpring.y, -maxGR, maxGR),
      THREE.MathUtils.clamp(gSpring.z, -maxGR, maxGR)
    );

    // 5. 両脚（空中宙返り丸まり / 弾よけ / 空中 / 走り / 後退 / 横ストレイフ / その場旋回踏み替え）
    if (flipTuck > 0.12) {
      // 重力切替の空中丸まり → 終盤で足を開いて着地準備
      const tuckHip = 1.25 * flipTuck + 0.35 * (1 - flipTuck);
      const tuckKnee = -1.75 * flipTuck - 0.38 * (1 - flipTuck);
      this.legL.hip.rotation.set(tuckHip, 0, -0.14);
      this.legL.knee.rotation.set(tuckKnee, 0, 0);
      this.legR.hip.rotation.set(tuckHip - 0.12 * flipTuck, 0, 0.14);
      this.legR.knee.rotation.set(tuckKnee + 0.1 * flipTuck, 0, 0);
    } else if (dodge > 0.25) {
      const sideSign = Math.abs(a.dodgeX) > 0.1 ? Math.sign(a.dodgeX) : 1;
      this.legL.hip.rotation.set(0.68 - a.dodgeZ * 0.45, 0, -0.35 * sideSign - 0.12);
      this.legL.knee.rotation.set(-1.15 * (sideSign < 0 ? 1.0 : 0.45), 0, 0);
      this.legR.hip.rotation.set(0.68 + a.dodgeZ * 0.45, 0, -0.35 * sideSign + 0.12);
      this.legR.knee.rotation.set(-1.15 * (sideSign > 0 ? 1.0 : 0.45), 0, 0);
    } else if (!grounded) {
      // 空中：上昇時は膝をやや抱え、落下時は着地に向けて少し足を伸ばす
      const upVel = typeof state.upSpeed === 'number' ? state.upSpeed : (a.airTime < 0.3 ? 3 : -3);
      const airTuck = upVel > 0 ? 1.0 : 0.55;
      this.legL.hip.rotation.set(0.52 * airTuck, 0, -0.11);
      this.legL.knee.rotation.set(-0.85 * airTuck, 0, 0);
      this.legR.hip.rotation.set(0.24 * airTuck, 0, 0.11);
      this.legR.knee.rotation.set(-0.48 * airTuck, 0, 0);
    } else {
      const s = Math.sin(a.walkPhase);
      const c = Math.cos(a.walkPhase);
      const crouchHip = crouch * 0.85 + land * 0.48 + (a.jumpAnticipateTimer > 0 ? 0.35 : 0);
      const crouchKnee = -(crouch * 1.38 + land * 0.82 + (a.jumpAnticipateTimer > 0 ? 0.62 : 0));

      const absF = Math.abs(a.velF);
      const absR = Math.abs(a.velR);
      const isStrafeDominant = absR > absF * 0.85 && absR > 0.6;

      if (isStrafeDominant) {
        // 横移動（ストレイフ）専用足運び：左右の開閉＋横蹴りステップ
        const strafeSign = Math.sign(a.velR) || 1;
        const strafeNorm = Math.min(1.1, absR / 7.5) * (1 - crouch * 0.35);
        const sideSwing = s * 0.42 * strafeNorm * strafeSign;
        const lLift = Math.max(0, c) * 0.58 * strafeNorm;
        const rLift = Math.max(0, -c) * 0.58 * strafeNorm;

        this.legL.hip.rotation.set(crouchHip + lLift * 0.45, 0.12 * strafeSign, -0.10 + sideSwing);
        this.legL.knee.rotation.set(Math.min(-0.02, crouchKnee - lLift * 0.95), 0, 0);
        this.legR.hip.rotation.set(crouchHip + rLift * 0.45, 0.12 * strafeSign, 0.10 - sideSwing);
        this.legR.knee.rotation.set(Math.min(-0.02, crouchKnee - rLift * 0.95), 0, 0);
      } else if (isBackpedal) {
        // 後退専用足運び：歩幅短め・後ろへ素早く蹴り戻すステップ
        const backNorm = Math.min(1.0, absF / 6.5) * (1 - crouch * 0.35);
        const stride = 0.46 * backNorm;
        const lSwing = -s * stride - 0.08 * backNorm;
        const rSwing = s * stride - 0.08 * backNorm;
        const lLift = Math.max(0, -c) * 0.45 * backNorm;
        const rLift = Math.max(0, c) * 0.45 * backNorm;

        this.legL.hip.rotation.set(crouchHip + lSwing, 0, -0.09);
        this.legL.knee.rotation.set(Math.min(-0.02, crouchKnee - lLift), 0, 0);
        this.legR.hip.rotation.set(crouchHip + rSwing, 0, 0.09);
        this.legR.knee.rotation.set(Math.min(-0.02, crouchKnee - rLift), 0, 0);
      } else {
        // 前進・走り・待機（＋その場旋回踏み替え＆重心移動のわずかな膝曲げ）
        const strideAmp = Math.min(0.92, speedNorm * (0.62 + run * 0.24)) * (1 - crouch * 0.35);
        const strafeAmp = THREE.MathUtils.clamp(a.velR / 8.0, -1, 1) * 0.20;
        const liftMult = 0.82 + run * 0.34;

        const lSwing = s * strideAmp;
        const lLift = Math.max(0, c) * strideAmp * liftMult + turnStepLiftL;
        const rSwing = -s * strideAmp;
        const rLift = Math.max(0, -c) * strideAmp * liftMult + turnStepLiftR;

        // 待機重心移動で乗った側の膝をほんの少し抜く
        const idleKneeL = Math.max(0, idleSwayTilt) * 0.5;
        const idleKneeR = Math.max(0, -idleSwayTilt) * 0.5;

        this.legL.hip.rotation.set(crouchHip + lSwing + turnStepLiftL * 0.5, 0, -0.07 + strafeAmp * s);
        this.legL.knee.rotation.set(Math.min(-0.02, crouchKnee - lLift - idleKneeL), 0, 0);

        this.legR.hip.rotation.set(crouchHip + rSwing + turnStepLiftR * 0.5, 0, 0.07 - strafeAmp * s);
        this.legR.knee.rotation.set(Math.min(-0.02, crouchKnee - rLift - idleKneeR), 0, 0);
      }
    }
  }

  setVisible(visible) {
    this.root.visible = visible;
  }
}

/**
 * 撃破時にペンキが付いたままのフィギュアパーツが弾け飛ぶ物理演出（6方向重力＋アリーナ衝突）＆
 * 重力着地・登場時の足元リングエフェクト管理
 */
export class FigureEffectsManager {
  constructor(scene) {
    this.scene = scene;
    this.debris = [];
    this.magnetRings = [];
    this._ringGeo = new THREE.RingGeometry(0.14, 0.28, 24);
    this._spawnRingOuterGeo = new THREE.RingGeometry(0.28, 0.42, 28);
  }

  _trimRings() {
    while (this.magnetRings.length > FIGURE_ANIM_CFG.DEBRIS.MAX_RINGS) {
      const old = this.magnetRings.shift();
      this.scene.remove(old.mesh);
      old.mat.dispose();
    }
  }

  spawnMagnetLanding(footPos, upVec) {
    const mat = new THREE.MeshBasicMaterial({
      color: 0x25e5ff,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(this._ringGeo, mat);
    ring.position.copy(footPos).addScaledVector(upVec, 0.04);
    ring.quaternion.setFromUnitVectors(_axisZ, upVec);
    this.scene.add(ring);

    this.magnetRings.push({ mesh: ring, mat, life: 0.38, maxLife: 0.38, maxScale: 3.6, baseOpacity: 0.85 });
    this._trimRings();
  }

  /**
   * 登場（リスポーン）時のパステルカラー二重リング（重力アップ軸基準）
   */
  spawnSpawnRing(footPos, upVec, colorHex = 0x72e8b7) {
    const dur = FIGURE_ANIM_CFG.SPAWN.RING_DURATION;
    for (let layer = 0; layer < 2; layer++) {
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: layer === 0 ? 0.92 : 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const geo = layer === 0 ? this._spawnRingOuterGeo : this._ringGeo;
      const ring = new THREE.Mesh(geo, mat);
      ring.position.copy(footPos).addScaledVector(upVec, 0.05 + layer * 0.06);
      ring.quaternion.setFromUnitVectors(_axisZ, upVec);
      this.scene.add(ring);

      this.magnetRings.push({
        mesh: ring,
        mat,
        life: dur * (layer === 0 ? 1.0 : 0.82),
        maxLife: dur * (layer === 0 ? 1.0 : 0.82),
        maxScale: layer === 0 ? 4.4 : 2.8,
        baseOpacity: layer === 0 ? 0.92 : 0.65,
      });
    }
    this._trimRings();
  }

  spawnShatter(figure, gravityDown = new THREE.Vector3(0, -1, 0)) {
    figure.root.updateMatrixWorld(true);
    const center = _v1;
    figure.pelvis.getWorldPosition(center);
    const downDir = gravityDown.clone().normalize();
    if (downDir.lengthSq() < 0.1) downDir.set(0, -1, 0);

    for (const srcMesh of figure.hitboxMeshes) {
      const clone = new THREE.Mesh(srcMesh.geometry, srcMesh.material);
      srcMesh.getWorldPosition(clone.position);
      srcMesh.getWorldQuaternion(clone.quaternion);
      srcMesh.getWorldScale(clone.scale);
      clone.castShadow = true;

      // パーツ表面に付着しているペンキデカール・液滴もそのまま一緒に複製して飛ばす
      for (const child of srcMesh.children) {
        if (child.userData?.isPaintDecal) {
          const decalClone = new THREE.Mesh(child.geometry, child.material);
          decalClone.position.copy(child.position);
          decalClone.quaternion.copy(child.quaternion);
          decalClone.scale.copy(child.scale);
          clone.add(decalClone);
        }
      }

      const outDir = clone.position.clone().sub(center);
      if (outDir.lengthSq() < 0.001) outDir.set(Math.random() - 0.5, 0.5, Math.random() - 0.5);
      outDir.normalize();
      const vel = outDir
        .multiplyScalar(3.4 + Math.random() * 5.0)
        .addScaledVector(downDir, -3.6 - Math.random() * 2.4);

      const angVel = new THREE.Vector3(
        (Math.random() - 0.5) * 11.5,
        (Math.random() - 0.5) * 11.5,
        (Math.random() - 0.5) * 11.5
      );

      this.scene.add(clone);
      this.debris.push({
        mesh: clone,
        baseScale: clone.scale.clone(),
        vel,
        angVel,
        downDir: downDir.clone(),
        gravity: downDir.clone().multiplyScalar(FIGURE_ANIM_CFG.DEBRIS.GRAVITY_ACCEL),
        life: 2.4 + Math.random() * 0.65,
        resting: false,
        bounces: 0,
        radius: srcMesh.userData?.hitbox?.zone === 'head' ? 0.32 : FIGURE_ANIM_CFG.DEBRIS.PART_RADIUS,
      });
    }

    while (this.debris.length > FIGURE_ANIM_CFG.DEBRIS.MAX_COUNT) {
      const old = this.debris.shift();
      this.scene.remove(old.mesh);
    }
  }

  /**
   * 破片のアリーナ境界フォールバッククランプ（6方向重力すべてに対応）
   */
  _clampDebrisToArena(d) {
    const cfg = FIGURE_ANIM_CFG.DEBRIS;
    const r = d.radius;
    const halfW = ARENA.WIDTH * 0.5 - r;
    const halfD = ARENA.DEPTH * 0.5 - r;
    const maxY = ARENA.HEIGHT - r;
    const pos = d.mesh.position;
    let bounced = false;

    if (pos.y < r) {
      pos.y = r;
      if (d.vel.y < 0) { d.vel.y = -d.vel.y * cfg.RESTITUTION; bounced = true; }
    } else if (pos.y > maxY) {
      pos.y = maxY;
      if (d.vel.y > 0) { d.vel.y = -d.vel.y * cfg.RESTITUTION; bounced = true; }
    }
    if (pos.x < -halfW) {
      pos.x = -halfW;
      if (d.vel.x < 0) { d.vel.x = -d.vel.x * cfg.RESTITUTION; bounced = true; }
    } else if (pos.x > halfW) {
      pos.x = halfW;
      if (d.vel.x > 0) { d.vel.x = -d.vel.x * cfg.RESTITUTION; bounced = true; }
    }
    if (pos.z < -halfD) {
      pos.z = -halfD;
      if (d.vel.z < 0) { d.vel.z = -d.vel.z * cfg.RESTITUTION; bounced = true; }
    } else if (pos.z > halfD) {
      pos.z = halfD;
      if (d.vel.z > 0) { d.vel.z = -d.vel.z * cfg.RESTITUTION; bounced = true; }
    }

    if (bounced) {
      // 重力軸に直交する成分に摩擦を掛け、回転も減衰
      const vDown = d.vel.dot(d.downDir);
      _v3.copy(d.vel).addScaledVector(d.downDir, -vDown).multiplyScalar(cfg.TANGENT_FRICTION);
      d.vel.copy(_v3).addScaledVector(d.downDir, vDown);
      d.angVel.multiplyScalar(cfg.ANGULAR_DAMP_BOUNCE);
      d.bounces++;
    }
    return bounced;
  }

  update(dt, arenaMeshes = null) {
    const cfg = FIGURE_ANIM_CFG.DEBRIS;

    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      if (d.life <= 0) {
        this.scene.remove(d.mesh);
        this.debris.splice(i, 1);
        continue;
      }

      if (!d.resting) {
        d.vel.addScaledVector(d.gravity, dt);
        const stepVec = _v1.copy(d.vel).multiplyScalar(dt);
        const stepDist = stepVec.length();

        let hitSurface = false;
        if (arenaMeshes && stepDist > 1e-4) {
          const dir = _v2.copy(stepVec).divideScalar(stepDist);
          _ray.set(d.mesh.position, dir);
          _ray.near = 0.0;
          _ray.far = stepDist + d.radius;
          const hits = _ray.intersectObjects(arenaMeshes, false);
          if (hits.length > 0) {
            const hit = hits[0];
            // ヒット面法線をワールド座標で取得
            if (hit.face) {
              _v3.copy(hit.face.normal).transformDirection(hit.object.matrixWorld).normalize();
            } else {
              _v3.copy(d.downDir).negate();
            }
            if (_v3.dot(dir) > 0) _v3.negate();

            // 表面から半径ぶん押し出して反射＋摩擦減衰
            d.mesh.position.copy(hit.point).addScaledVector(_v3, d.radius + 0.005);
            const vn = d.vel.dot(_v3);
            if (vn < 0) {
              // 法線方向反射 ＋ 接線方向摩擦
              _v4.copy(d.vel).addScaledVector(_v3, -vn).multiplyScalar(cfg.TANGENT_FRICTION);
              const bounceSpeed = -vn * cfg.RESTITUTION;
              d.vel.copy(_v4).addScaledVector(_v3, bounceSpeed > 0.55 ? bounceSpeed : 0);
              d.angVel.multiplyScalar(cfg.ANGULAR_DAMP_BOUNCE);
              d.bounces++;
            }
            hitSurface = true;
          }
        }

        if (!hitSurface) {
          d.mesh.position.add(stepVec);
        }

        this._clampDebrisToArena(d);

        // 跳ね返った後はコロンと転がりながら滑らかに減速して停止
        if (d.bounces > 0) {
          const damp = Math.exp(-cfg.ROLL_FRICTION * dt);
          d.angVel.multiplyScalar(damp);
          // 重力に直交する平面速度も転がり摩擦で減衰
          const vDown = d.vel.dot(d.downDir);
          if (Math.abs(vDown) < 0.75) {
            _v3.copy(d.vel).addScaledVector(d.downDir, -vDown).multiplyScalar(damp);
            d.vel.copy(_v3).addScaledVector(d.downDir, vDown);
          }
          if (d.vel.lengthSq() < 0.08 && d.angVel.lengthSq() < 0.12 && d.bounces >= 2) {
            d.vel.set(0, 0, 0);
            d.angVel.set(0, 0, 0);
            d.resting = true;
          }
        }

        d.mesh.rotation.x += d.angVel.x * dt;
        d.mesh.rotation.y += d.angVel.y * dt;
        d.mesh.rotation.z += d.angVel.z * dt;
      }

      // 消滅演出：縮小ではなく「0.3秒の点滅 → ポンッと膨らんでポップ消滅」
      if (d.life <= cfg.POP_DURATION) {
        d.mesh.visible = true;
        const popT = 1 - d.life / cfg.POP_DURATION;
        const s = 1 + Math.sin(popT * Math.PI * 0.75) * (cfg.POP_SCALE - 1);
        d.mesh.scale.copy(d.baseScale).multiplyScalar(s);
      } else if (d.life <= cfg.BLINK_DURATION + cfg.POP_DURATION) {
        const blinkElapsed = (cfg.BLINK_DURATION + cfg.POP_DURATION) - d.life;
        // 終わりに近づくほど点滅間隔を速くしてポップの予兆を作る
        const freq = 18 + (blinkElapsed / cfg.BLINK_DURATION) * 26;
        d.mesh.visible = Math.sin(blinkElapsed * freq) >= 0;
      }
    }

    for (let i = this.magnetRings.length - 1; i >= 0; i--) {
      const r = this.magnetRings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        r.mat.dispose();
        this.magnetRings.splice(i, 1);
      } else {
        const p = 1 - r.life / r.maxLife;
        const ease = 1 - (1 - p) * (1 - p);
        r.mesh.scale.setScalar(1 + ease * (r.maxScale || 3.6));
        r.mat.opacity = (1 - p) * (r.baseOpacity || 0.85);
      }
    }
  }

  /**
   * タイトル復帰・リマッチ・ステージ切替時に残存エフェクトをすべてクリーンアップ
   */
  clearAll() {
    for (const d of this.debris) {
      this.scene.remove(d.mesh);
    }
    this.debris.length = 0;

    for (const r of this.magnetRings) {
      this.scene.remove(r.mesh);
      r.mat.dispose();
    }
    this.magnetRings.length = 0;
  }
}
