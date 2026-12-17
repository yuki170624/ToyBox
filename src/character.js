import * as THREE from 'three';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';
import { buildToyGunMesh } from './weapons.js';
import { getPaintSplatVariant } from './textures.js';

const _dummyObj = new THREE.Object3D();
const _invMat = new THREE.Matrix4();
const _splatGeoBlob = new THREE.SphereGeometry(0.032, 10, 8);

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
  // 前後をほんの少しスリムにして画像のぷっくり立体シルエットに一致させる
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
 * 添付リファレンス画像忠実な「真っ白で丸みのあるソフトビニール人形」キャラクター
 * - 大きなまん丸い頭＋なだらかな丸肩Aライン胴体＋ぷっくり丸いカプセル手足
 * - 階層ボーンで歩き・走り・しゃがみ・エイム上下・重力反転・着地吸収が滑らかに稼働
 * - 全パーツが厳密一致ヒットボックス（head / body）を持ち、ダメージ被弾箇所にリアルなペンキが付着する
 */
export class ActionFigure {
  constructor(ownerId, bodyColorHex = 0x72e8b7) {
    this.ownerId = ownerId;
    this.bodyColorHex = typeof bodyColorHex === 'number' ? bodyColorHex : 0x72e8b7;
    this.root = new THREE.Group();
    this.root.name = `VinylFigure_${ownerId}`;
    this.hitboxMeshes = [];
    this.paintNodes = []; // リスポーン時にクリアする付着ペンキ一覧
    this._splatSeed = 0;
    this._layer = 0;

    this.vinylMat = makePastelVinylMaterial(this.bodyColorHex);

    // アニメーション内部状態（滑らか補間用）
    this.anim = {
      walkPhase: 0,
      crouch: 0,
      pitch: 0,
      velF: 0,
      velR: 0,
      grounded: true,
      wasGrounded: true,
      landImpact: 0,
      recoil: 0,
      airTime: 0,
      dodge: 0,
      dodgeX: 0,
      dodgeZ: 0,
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
    // 全体身長 約 1.82u（大きな丸頭 直径 0.72u ≒ 約2.5〜2.6頭身の愛らしい純白フィギュア）
    // 骨盤（立ち姿勢で床から 0.62u）
    this.pelvis = new THREE.Group();
    this.pelvis.position.set(0, 0.62, 0);
    this.root.add(this.pelvis);

    // 下腹部〜股の滑らかな丸み（胴体とシームレスに繋がる球面）
    this._addPart(
      this.pelvis,
      new THREE.SphereGeometry(0.225, 24, 18),
      this.vinylMat,
      'body',
      [0, 0.02, 0],
      [0, 0, 0],
      [1.03, 0.85, 0.88]
    );

    // 腰→胸（なだらかな丸肩Aラインのワンピース白胴体）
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

    // 首 → 大きくてまん丸い純白の頭（顔なし・ツルンとした球体）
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

    // ===== 両腕（丸い肩からぷっくり太く伸びる白いカプセル腕） =====
    const buildArm = (side) => {
      const s = side === 'L' ? -1 : 1;
      const shoulder = new THREE.Group();
      shoulder.position.set(s * 0.195, 0.31, 0);
      this.chest.add(shoulder);

      // 上腕（ぷっくりカプセル）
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

      // 前腕〜まん丸い手先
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

    // ===== 両脚（少しハの字に開いたぷっくり丸い白い脚） =====
    const buildLeg = (side) => {
      const s = side === 'L' ? -1 : 1;
      const hip = new THREE.Group();
      hip.position.set(s * 0.125, -0.03, 0);
      this.pelvis.add(hip);

      // 太もも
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

      // すね〜丸くぷっくりした足先（床 y=0 にぴったり接地）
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
   * 体の色をインクの色と全く同じパステルカラーへ更新
   */
  setBodyColor(colorHex) {
    this.bodyColorHex = colorHex;
    this.vinylMat.color.setHex(colorHex);
    this.vinylMat.needsUpdate = true;
    // 装備中のトイガンのタンク液色も揃える
    if (this.weaponMesh) {
      const wid = this.currentWeaponId;
      this.currentWeaponId = null;
      this.setWeapon(wid);
    }
  }

  /**
   * ダメージを受けた時だけ、弾が当たった部位の表面にスプラトゥーン風のリアルな濡れペンキを付着させる
   */
  applyPaintSplat({ hitMesh, point, normal, colorHex }) {
    const targetMesh = (hitMesh && this.hitboxMeshes.includes(hitMesh))
      ? hitMesh
      : this.findClosestHitboxMesh(point);
    if (!targetMesh) return;

    this.root.updateMatrixWorld(true);
    targetMesh.updateWorldMatrix(true, false);

    const variantIdx = this._splatSeed++;
    const paintMat = createWetPaintMaterial(colorHex, variantIdx);

    // 法線方向へ向けてランダムロール回転を与えた投影姿勢を作る
    _dummyObj.position.copy(point);
    const lookTarget = point.clone().add(normal);
    _dummyObj.lookAt(lookTarget);
    _dummyObj.rotateZ(Math.random() * Math.PI * 2);

    const isHead = targetMesh.userData?.hitbox?.zone === 'head';
    // インクの量を少し増やして見栄えよく豪快に染める
    const splatDiameter = isHead
      ? 0.46 + Math.random() * 0.14
      : 0.35 + Math.random() * 0.12;
    const decalSize = new THREE.Vector3(splatDiameter, splatDiameter, splatDiameter * 0.9);

    try {
      const decalGeo = new DecalGeometry(targetMesh, point, _dummyObj.rotation, decalSize);
      if (decalGeo.attributes.position && decalGeo.attributes.position.count > 0) {
        // ワールド空間で切り出されたデカール頂点を targetMesh のローカル座標系へ変換し、ボーン運動に完全追従させる
        _invMat.copy(targetMesh.matrixWorld).invert();
        decalGeo.applyMatrix4(_invMat);

        const decalMesh = new THREE.Mesh(decalGeo, paintMat);
        decalMesh.layers.mask = targetMesh.layers.mask;
        decalMesh.userData.isPaintDecal = true;
        targetMesh.add(decalMesh);
        this.paintNodes.push({ parent: targetMesh, mesh: decalMesh, geo: decalGeo, mat: paintMat });
      } else {
        decalGeo.dispose();
      }
    } catch {
      // ignore rare degenerate decal clipping edge case
    }

    // ぷっくり盛り上がった立体ペンキ液滴（表面張力の艶玉）を2〜3粒添えて立体感をさらに引き立てる
    const dropMat = new THREE.MeshPhysicalMaterial({
      color: colorHex,
      roughness: 0.04,
      metalness: 0.02,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
    });
    _invMat.copy(targetMesh.matrixWorld).invert();
    const localNormal = normal.clone().transformDirection(_invMat).normalize();

    const dropCount = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < dropCount; i++) {
      const jitter = new THREE.Vector3(
        (Math.random() - 0.5) * splatDiameter * 0.38,
        (Math.random() - 0.5) * splatDiameter * 0.38,
        (Math.random() - 0.5) * splatDiameter * 0.38
      );
      jitter.addScaledVector(normal, -jitter.dot(normal));
      const worldDropPos = point.clone().add(jitter).addScaledVector(normal, 0.004);
      const localDropPos = worldDropPos.applyMatrix4(_invMat);

      const dropMesh = new THREE.Mesh(_splatGeoBlob, dropMat);
      dropMesh.position.copy(localDropPos);
      dropMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), localNormal);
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

    // 古いデカールが増えすぎないよう上限管理（最大28ノード）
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
    const c = new THREE.Vector3();
    for (const m of this.hitboxMeshes) {
      m.getWorldPosition(c);
      const d = c.distanceToSquared(worldPoint);
      if (d < bestDist) {
        bestDist = d;
        best = m;
      }
    }
    return best;
  }

  /**
   * リスポーン時に付着したペンキをすべて洗い流して真っ白な素体に戻す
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
   * 毎フレームのプロシージャル全身アニメーション更新（滑らか lerp 補間）
   */
  updateAnimation(state) {
    const dt = Math.min(state.dt || 0.016, 0.05);
    const k = 1 - Math.exp(-14 * dt);

    const a = this.anim;
    a.crouch = THREE.MathUtils.lerp(a.crouch, state.crouchTarget ? 1 : 0, 1 - Math.exp(-12 * dt));
    a.pitch = THREE.MathUtils.lerp(a.pitch, state.pitch || 0, 1 - Math.exp(-18 * dt));
    a.velF = THREE.MathUtils.lerp(a.velF, state.velF || 0, k);
    a.velR = THREE.MathUtils.lerp(a.velR, state.velR || 0, k);
    a.recoil = Math.max(0, a.recoil - dt * 2.2);
    a.dodge = THREE.MathUtils.lerp(a.dodge, state.dodgeAmount || 0, 1 - Math.exp(-22 * dt));
    a.dodgeX = THREE.MathUtils.lerp(a.dodgeX, state.dodgeDirX || 0, 1 - Math.exp(-18 * dt));
    a.dodgeZ = THREE.MathUtils.lerp(a.dodgeZ, state.dodgeDirZ || 0, 1 - Math.exp(-18 * dt));

    const grounded = state.grounded !== false;
    if (grounded && !a.wasGrounded && a.airTime > 0.14) {
      a.landImpact = Math.min(1.0, 0.45 + a.airTime * 0.75);
      if (state.onLand) state.onLand();
    }
    if (!grounded) {
      a.airTime += dt;
    } else {
      a.airTime = 0;
    }
    a.wasGrounded = grounded;
    a.grounded = grounded;
    a.landImpact = THREE.MathUtils.lerp(a.landImpact, 0, 1 - Math.exp(-10 * dt));

    const horizSpeed = Math.hypot(a.velF, a.velR);
    const speedNorm = Math.min(1.35, horizSpeed / 8.0);
    if (grounded && horizSpeed > 0.2) {
      a.walkPhase += dt * (5.2 + horizSpeed * 0.98);
    }

    const crouch = a.crouch;
    const land = a.landImpact;
    const dodge = a.dodge;

    // 1. 骨盤高さ（しゃがみ＋着地衝撃＋弾よけ時の素早い低い身をかがめ姿勢）
    const walkBob = grounded ? Math.abs(Math.sin(a.walkPhase)) * 0.05 * Math.min(1, speedNorm) : 0;
    const basePelvisY = 0.62 - crouch * 0.26 - land * 0.14 - dodge * 0.24 + walkBob * (1 - dodge);
    this.pelvis.position.y = basePelvisY;
    this.pelvis.position.z = crouch * 0.05 - dodge * a.dodgeZ * 0.14;

    // 移動傾き＋弾よけのダイナミックな横っ飛び／前傾ダイブ傾斜
    const tiltForward = THREE.MathUtils.clamp(-a.velF * 0.02, -0.2, 0.2)
      - crouch * 0.24
      - land * 0.14
      - dodge * a.dodgeZ * 0.62;
    const tiltSide = THREE.MathUtils.clamp(-a.velR * 0.024, -0.16, 0.16)
      - dodge * a.dodgeX * 0.72;
    this.pelvis.rotation.z = tiltSide * 0.72;
    this.pelvis.rotation.x = land * 0.1 - dodge * a.dodgeZ * 0.35;

    // 2. 腰・胸・大きな丸頭（エイムPitch連動＋弾よけ時の頭を伏せる回避モーション）
    const aimPitch = THREE.MathUtils.clamp(a.pitch, -1.2, 1.2);
    this.waist.rotation.x = tiltForward * 0.65 + aimPitch * 0.2;
    this.waist.rotation.z = tiltSide * 0.48;

    this.chest.rotation.x = aimPitch * 0.34 + a.recoil * 0.16 - dodge * 0.24;
    this.chest.rotation.y = THREE.MathUtils.lerp(this.chest.rotation.y, 0.12 + dodge * a.dodgeX * 0.35, k);

    this.neck.rotation.x = aimPitch * 0.36 - tiltForward * 0.3 + dodge * 0.22;
    this.neck.rotation.y = -0.12 - dodge * a.dodgeX * 0.25;

    // 3. ぷっくり丸い両腕（トイガンを構える＋弾よけ時の素早いバランス振り）
    const armAimX = Math.PI * 0.42 + aimPitch * 0.45 + a.recoil * 0.42 - dodge * 0.18;
    this.armR.shoulder.rotation.set(armAimX, -0.06, -0.14 - dodge * a.dodgeX * 0.28);
    this.armR.elbow.rotation.set(0.22 - a.recoil * 0.25 + dodge * 0.35, 0, 0);
    this.armR.wrist.rotation.set(-0.1, 0, 0);

    this.armL.shoulder.rotation.set(armAimX - 0.16, 0.36, -0.28 - dodge * a.dodgeX * 0.45);
    this.armL.elbow.rotation.set(0.45 + dodge * 0.35, -0.15, 0);
    this.armL.wrist.rotation.set(0, 0, 0);

    // 4. ぷっくり両脚（弾よけ横っ飛び／スライディングステップ・空中・歩行・しゃがみ）
    if (dodge > 0.25) {
      // 弾よけ高速ステップ：踏み込み脚を大きく曲げ、蹴り脚を伸ばすダイナミックな回避ポーズ
      const sideSign = Math.abs(a.dodgeX) > 0.1 ? Math.sign(a.dodgeX) : 1;
      this.legL.hip.rotation.set(0.68 - a.dodgeZ * 0.45, 0, -0.35 * sideSign - 0.12);
      this.legL.knee.rotation.set(-1.15 * (sideSign < 0 ? 1.0 : 0.45), 0, 0);
      this.legR.hip.rotation.set(0.68 + a.dodgeZ * 0.45, 0, -0.35 * sideSign + 0.12);
      this.legR.knee.rotation.set(-1.15 * (sideSign > 0 ? 1.0 : 0.45), 0, 0);
    } else if (!grounded) {
      this.legL.hip.rotation.set(0.48, 0, -0.1);
      this.legL.knee.rotation.set(-0.75, 0, 0);
      this.legR.hip.rotation.set(0.22, 0, 0.1);
      this.legR.knee.rotation.set(-0.45, 0, 0);
    } else {
      const s = Math.sin(a.walkPhase);
      const c = Math.cos(a.walkPhase);
      const strideAmp = Math.min(0.78, speedNorm * 0.62) * (1 - crouch * 0.35);
      const dirSign = a.velF >= -0.2 ? 1 : -1;
      const strafeAmp = THREE.MathUtils.clamp(a.velR / 8.0, -1, 1) * 0.18;

      const crouchHip = crouch * 0.85 + land * 0.48;
      const crouchKnee = -(crouch * 1.38 + land * 0.82);

      const lSwing = s * strideAmp * dirSign;
      const lLift = Math.max(0, c) * strideAmp * 0.82;
      this.legL.hip.rotation.set(crouchHip + lSwing, 0, -0.07 + strafeAmp * s);
      this.legL.knee.rotation.set(Math.min(-0.02, crouchKnee - lLift), 0, 0);

      const rSwing = -s * strideAmp * dirSign;
      const rLift = Math.max(0, -c) * strideAmp * 0.82;
      this.legR.hip.rotation.set(crouchHip + rSwing, 0, 0.07 - strafeAmp * s);
      this.legR.knee.rotation.set(Math.min(-0.02, crouchKnee - rLift), 0, 0);
    }
  }

  setVisible(visible) {
    this.root.visible = visible;
  }
}

/**
 * 撃破時にペンキが付いたままの白いフィギュアパーツが弾け飛ぶ物理演出＆
 * 重力着地時の足元マグネットリングエフェクト管理
 */
export class FigureEffectsManager {
  constructor(scene) {
    this.scene = scene;
    this.debris = [];
    this.magnetRings = [];
    this._ringGeo = new THREE.RingGeometry(0.14, 0.28, 24);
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
    ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), upVec);
    this.scene.add(ring);

    this.magnetRings.push({ mesh: ring, mat, life: 0.38, maxLife: 0.38 });
  }

  spawnShatter(figure, gravityDown = new THREE.Vector3(0, -1, 0)) {
    figure.root.updateMatrixWorld(true);
    const center = new THREE.Vector3();
    figure.pelvis.getWorldPosition(center);

    for (const srcMesh of figure.hitboxMeshes) {
      const clone = new THREE.Mesh(srcMesh.geometry, srcMesh.material);
      srcMesh.getWorldPosition(clone.position);
      srcMesh.getWorldQuaternion(clone.quaternion);
      srcMesh.getWorldScale(clone.scale);
      clone.castShadow = true;

      // パーツ表面に付着しているペンキデカール・液滴もそのまま一緒に複製して飛ばす！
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
        .multiplyScalar(3.5 + Math.random() * 5.2)
        .addScaledVector(gravityDown, -3.5 - Math.random() * 2.5);

      const angVel = new THREE.Vector3(
        (Math.random() - 0.5) * 12,
        (Math.random() - 0.5) * 12,
        (Math.random() - 0.5) * 12
      );

      this.scene.add(clone);
      this.debris.push({
        mesh: clone,
        vel,
        angVel,
        gravity: gravityDown.clone().multiplyScalar(19.0),
        life: 2.3 + Math.random() * 0.7,
      });
    }
  }

  update(dt) {
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      if (d.life <= 0) {
        this.scene.remove(d.mesh);
        this.debris.splice(i, 1);
        continue;
      }
      d.vel.addScaledVector(d.gravity, dt);
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.angVel.x * dt;
      d.mesh.rotation.y += d.angVel.y * dt;
      d.mesh.rotation.z += d.angVel.z * dt;

      if (d.mesh.position.y < 0.12) {
        d.mesh.position.y = 0.12;
        d.vel.y = Math.abs(d.vel.y) * 0.48;
        d.vel.x *= 0.82;
        d.vel.z *= 0.82;
      }
      if (d.life < 0.5) {
        d.mesh.scale.multiplyScalar(Math.max(0.01, 1 - dt * 2.5));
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
        r.mesh.scale.setScalar(1 + p * 3.6);
        r.mat.opacity = (1 - p) * 0.85;
      }
    }
  }
}
