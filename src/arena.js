import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { STAGES, setActiveArenaBounds } from './constants.js';
import {
  createFloorTextures,
  createWallpaperTexture,
  createWoodBlockTexture,
  createRubiksFaceTexture,
  createBoardGameTexture,
  createBookCoverTexture,
  createBookPagesTexture,
  createPosterTexture,
  createRugTexture,
  createDreamFloorTextures,
  createDreamSkyWallTexture,
  createDreamCeilingTexture,
  createDiceFaceTexture,
  createStripedToyTexture,
} from './textures.js';

let _sharedEnvTex = null;

function ensureEnvironment(scene, renderer, bgColorHex, intensity = 0.68) {
  if (!_sharedEnvTex) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    _sharedEnvTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
  }
  scene.environment = _sharedEnvTex;
  scene.environmentIntensity = intensity;
  scene.background = new THREE.Color(bgColorHex);
}

function makePlasticMat(colorHex, roughness = 0.22) {
  return new THREE.MeshPhysicalMaterial({
    color: colorHex,
    roughness,
    metalness: 0.02,
    clearcoat: 0.78,
    clearcoatRoughness: 0.15,
    reflectivity: 0.82,
  });
}

function createArenaBuilderHelpers(arenaGroup, colliders, raycastMeshes, bounceSurfaces) {
  function addBoxObstacle(w, h, d, x, y, z, material, opts = {}) {
    const geo = new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = opts.castShadow ?? true;
    mesh.receiveShadow = opts.receiveShadow ?? true;
    mesh.userData = {
      isArena: true,
      gravityAllowed: opts.gravityAllowed ?? true,
      surfaceName: opts.surfaceName || 'TOY BLOCK',
      isMirror: false,
    };
    arenaGroup.add(mesh);

    if (opts.collide !== false) {
      const box = new THREE.Box3().setFromCenterAndSize(
        new THREE.Vector3(x, y, z),
        new THREE.Vector3(w, h, d)
      );
      colliders.push({ box, label: opts.surfaceName || 'TOY BLOCK' });
    }
    if (opts.raycast !== false) {
      raycastMeshes.push(mesh);
    }
    if (opts.registerBounce !== false && Math.max(w, h, d) >= 3.2) {
      const faces = [
        [new THREE.Vector3(x + w / 2, y, z), new THREE.Vector3(1, 0, 0)],
        [new THREE.Vector3(x - w / 2, y, z), new THREE.Vector3(-1, 0, 0)],
        [new THREE.Vector3(x, y + h / 2, z), new THREE.Vector3(0, 1, 0)],
        [new THREE.Vector3(x, y - h / 2, z), new THREE.Vector3(0, -1, 0)],
        [new THREE.Vector3(x, y, z + d / 2), new THREE.Vector3(0, 0, 1)],
        [new THREE.Vector3(x, y, z - d / 2), new THREE.Vector3(0, 0, -1)],
      ];
      for (const [pt, n] of faces) {
        bounceSurfaces.push({ point: pt, normal: n, name: opts.surfaceName || 'BLOCK' });
      }
    }
    return mesh;
  }

  function addPlasticBrick(w, h, d, x, y, z, colorHex, name = 'PLASTIC BLOCK') {
    const mat = makePlasticMat(colorHex, 0.22);
    addBoxObstacle(w, h, d, x, y, z, mat, { surfaceName: name });

    const studR = 0.44;
    const studH = 0.3;
    const cols = Math.max(1, Math.min(6, Math.floor(w / 1.65)));
    const rows = Math.max(1, Math.min(6, Math.floor(d / 1.65)));
    const studGeo = new THREE.CylinderGeometry(studR, studR, studH, 14);
    const stepX = Math.min(1.6, w / Math.max(1, cols));
    const stepZ = Math.min(1.6, d / Math.max(1, rows));

    for (let cx = 0; cx < cols; cx++) {
      for (let cz = 0; cz < rows; cz++) {
        const sx = x - ((cols - 1) * stepX) / 2 + cx * stepX;
        const sz = z - ((rows - 1) * stepZ) / 2 + cz * stepZ;
        const stud = new THREE.Mesh(studGeo, mat);
        stud.position.set(sx, y + h / 2 + studH / 2, sz);
        stud.castShadow = true;
        stud.receiveShadow = true;
        arenaGroup.add(stud);
      }
    }
  }

  function addRubiksCube(size, x, y, z) {
    const faceColors = ['#ff8fa3', '#ffb978', '#fffaf0', '#ffe66d', '#7ae5a8', '#80ccff'];
    const mats = faceColors.map((col) => new THREE.MeshPhysicalMaterial({
      map: createRubiksFaceTexture(col),
      roughness: 0.2,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
    }));
    addBoxObstacle(size, size, size, x, y, z, mats, { surfaceName: 'PUZZLE CUBE' });
  }

  function addMirror(m, mirrorFrameMat, mirrorMat) {
    const group = new THREE.Group();
    group.position.set(m.x, m.y, m.z);
    group.rotation.order = 'YXZ';
    group.rotation.y = m.rotY || 0;
    group.rotation.x = m.rotX || 0;

    const frame = new THREE.Mesh(new THREE.BoxGeometry(m.w + 0.55, m.h + 0.55, 0.45), mirrorFrameMat);
    frame.castShadow = true;
    frame.receiveShadow = true;
    frame.userData = {
      isArena: true,
      gravityAllowed: false,
      surfaceName: '45° MIRROR',
      isMirror: true,
    };

    const glass = new THREE.Mesh(new THREE.BoxGeometry(m.w, m.h, 0.52), mirrorMat);
    glass.castShadow = true;
    glass.receiveShadow = true;
    glass.userData = {
      isArena: true,
      gravityAllowed: false,
      surfaceName: '45° MIRROR',
      isMirror: true,
    };

    group.add(frame, glass);
    arenaGroup.add(group);
    group.updateMatrixWorld(true);
    raycastMeshes.push(glass, frame);

    const box = new THREE.Box3().setFromObject(frame);
    box.expandByScalar(-0.25);
    colliders.push({ box, label: '45° MIRROR' });

    const nFront = new THREE.Vector3(0, 0, 1).applyEuler(group.rotation).normalize();
    bounceSurfaces.push({
      point: new THREE.Vector3(m.x, m.y, m.z),
      normal: nFront,
      name: '45° MIRROR',
    });
  }

  return { addBoxObstacle, addPlasticBrick, addRubiksCube, addMirror };
}

/**
 * =========================================================================
 * 新ステージ：DREAM TOYLAND（夢のおもちゃ王国・84 x 34 x 84 超広大フィールド）
 * ナワバリバトルに最適な約3.6倍の面積＋おもちゃのお城・7色レインボーブリッジ・
 * ブロック機関車・巨大サイコロ・絵本タワー・空中雲プラットフォーム・45度ドリームミラー
 * =========================================================================
 */
export function buildDreamToylandArena(scene, renderer) {
  const st = setActiveArenaBounds('dreamland');
  const W = st.width;   // 84
  const H = st.height;  // 34
  const D = st.depth;   // 84
  const hw = W / 2;     // 42
  const hd = D / 2;     // 42

  const arenaGroup = new THREE.Group();
  arenaGroup.name = 'DreamToylandArena';
  scene.add(arenaGroup);

  ensureEnvironment(scene, renderer, 0xd8f0ff, 0.72);

  const colliders = [];
  const raycastMeshes = [];
  const bounceSurfaces = [];
  const { addBoxObstacle, addPlasticBrick, addRubiksCube, addMirror } =
    createArenaBuilderHelpers(arenaGroup, colliders, raycastMeshes, bounceSurfaces);

  // ===== 夢の柔らかな太陽光＆ドリーミーライティング =====
  const hemi = new THREE.HemisphereLight(0xfff8f0, 0xd8c3b0, 0.95);
  hemi.position.set(0, H, 0);
  arenaGroup.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff2d6, 2.05);
  sun.position.set(-40, 36, -28);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 6;
  sun.shadow.camera.far = 140;
  sun.shadow.camera.left = -52;
  sun.shadow.camera.right = 52;
  sun.shadow.camera.top = 52;
  sun.shadow.camera.bottom = -52;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.03;
  arenaGroup.add(sun);
  arenaGroup.add(sun.target);

  const pastelBounce = new THREE.DirectionalLight(0xffe1f0, 0.55);
  pastelBounce.position.set(38, 16, 32);
  arenaGroup.add(pastelBounce);

  const skyGlow = new THREE.PointLight(0xfff7dc, 85, 95, 1.2);
  skyGlow.position.set(0, H - 3.0, 0);
  arenaGroup.add(skyGlow);

  // ===== マテリアル =====
  const floorTex = createDreamFloorTextures();
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex.map,
    roughnessMap: floorTex.roughnessMap,
    roughness: 0.38,
    metalness: 0.02,
  });

  const skyWallMat = new THREE.MeshStandardMaterial({
    map: createDreamSkyWallTexture(),
    roughness: 0.84,
  });

  const ceilingMat = new THREE.MeshStandardMaterial({
    map: createDreamCeilingTexture(),
    roughness: 0.86,
  });

  const woodMapleMat = new THREE.MeshStandardMaterial({
    map: createWoodBlockTexture('#eed5aa'),
    roughness: 0.48,
    metalness: 0.02,
  });

  const woodWarmMat = new THREE.MeshStandardMaterial({
    map: createWoodBlockTexture('#e3bd8a'),
    roughness: 0.5,
    metalness: 0.02,
  });

  const cloudMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.42,
    clearcoat: 0.25,
    sheen: 0.4,
    sheenColor: new THREE.Color(0xfff4f8),
  });

  const goldMat = new THREE.MeshPhysicalMaterial({
    color: 0xffe066,
    roughness: 0.2,
    metalness: 0.35,
    clearcoat: 0.9,
  });

  const mirrorMat = new THREE.MeshPhysicalMaterial({
    color: 0xf0f9ff,
    roughness: 0.04,
    metalness: 0.92,
    clearcoat: 1.0,
    reflectivity: 1.0,
  });

  const pagesMat = new THREE.MeshStandardMaterial({
    map: createBookPagesTexture(),
    roughness: 0.78,
  });

  // ===== 1. 広大フィールド外殻（床・空の壁・雲の天井） =====
  const wallT = 1.2;
  addBoxObstacle(W + 2, wallT, D + 2, 0, -wallT / 2, 0, floorMat, { castShadow: false, surfaceName: 'FLOOR', registerBounce: false });
  addBoxObstacle(W + 2, wallT, D + 2, 0, H + wallT / 2, 0, ceilingMat, { castShadow: false, surfaceName: 'CEILING', registerBounce: false });
  addBoxObstacle(W + 2, H + 2, wallT, 0, H / 2, -hd - wallT / 2, skyWallMat, { castShadow: false, surfaceName: 'NORTH WALL', registerBounce: false });
  addBoxObstacle(W + 2, H + 2, wallT, 0, H / 2, hd + wallT / 2, skyWallMat, { castShadow: false, surfaceName: 'SOUTH WALL', registerBounce: false });
  addBoxObstacle(wallT, H + 2, D + 2, -hw - wallT / 2, H / 2, 0, skyWallMat, { castShadow: false, surfaceName: 'WEST WALL', registerBounce: false });
  addBoxObstacle(wallT, H + 2, D + 2, hw + wallT / 2, H / 2, 0, skyWallMat, { castShadow: false, surfaceName: 'EAST WALL', registerBounce: false });

  bounceSurfaces.push(
    { point: new THREE.Vector3(0, 0, 0), normal: new THREE.Vector3(0, 1, 0), name: 'FLOOR' },
    { point: new THREE.Vector3(0, H, 0), normal: new THREE.Vector3(0, -1, 0), name: 'CEILING' },
    { point: new THREE.Vector3(0, H / 2, -hd), normal: new THREE.Vector3(0, 0, 1), name: 'NORTH WALL' },
    { point: new THREE.Vector3(0, H / 2, hd), normal: new THREE.Vector3(0, 0, -1), name: 'SOUTH WALL' },
    { point: new THREE.Vector3(-hw, H / 2, 0), normal: new THREE.Vector3(1, 0, 0), name: 'WEST WALL' },
    { point: new THREE.Vector3(hw, H / 2, 0), normal: new THREE.Vector3(-1, 0, 0), name: 'EAST WALL' }
  );

  // 天井中央：輝くおもちゃの三日月＆お星さまシャンデリア（装飾）
  const chandelier = new THREE.Group();
  chandelier.position.set(0, H - 2.6, 0);
  const starCore = new THREE.Mesh(
    new THREE.OctahedronGeometry(2.8, 0),
    new THREE.MeshStandardMaterial({
      color: 0xfff3a1,
      emissive: 0xffe066,
      emissiveIntensity: 1.4,
      roughness: 0.2,
    })
  );
  const starRing = new THREE.Mesh(
    new THREE.TorusGeometry(4.8, 0.32, 12, 36),
    makePlasticMat(0xffb5d0, 0.2)
  );
  starRing.rotation.x = Math.PI / 2;
  chandelier.add(starCore, starRing);
  arenaGroup.add(chandelier);

  // 周囲の白い木製トイフェンス風巾木（装飾）
  const trimMat = makePlasticMat(0xfff9ef, 0.35);
  addBoxObstacle(W, 1.2, 0.3, 0, 0.6, -hd + 0.15, trimMat, { collide: false, raycast: false, registerBounce: false });
  addBoxObstacle(W, 1.2, 0.3, 0, 0.6, hd - 0.15, trimMat, { collide: false, raycast: false, registerBounce: false });
  addBoxObstacle(0.3, 1.2, D, -hw + 0.15, 0.6, 0, trimMat, { collide: false, raycast: false, registerBounce: false });
  addBoxObstacle(0.3, 1.2, D, hw - 0.15, 0.6, 0, trimMat, { collide: false, raycast: false, registerBounce: false });

  // ===== 2. 中央ランドマーク：ドリーム・トイキャッスル＆7色レインボーアーチ =====
  // 中央テラス台座（4方向から登れる階段付き）
  addPlasticBrick(13.0, 2.2, 13.0, 0, 1.1, 0, 0xfff3c4, 'CASTLE TERRACE');
  addBoxObstacle(5.2, 1.1, 2.4, 0, 0.55, -7.7, makePlasticMat(0xffc2d4), { surfaceName: 'CASTLE STEP' });
  addBoxObstacle(5.2, 1.1, 2.4, 0, 0.55, 7.7, makePlasticMat(0xa8e6cf), { surfaceName: 'CASTLE STEP' });
  addBoxObstacle(2.4, 1.1, 5.2, -7.7, 0.55, 0, makePlasticMat(0xa8d8ff), { surfaceName: 'CASTLE STEP' });
  addBoxObstacle(2.4, 1.1, 5.2, 7.7, 0.55, 0, makePlasticMat(0xd7c0ff), { surfaceName: 'CASTLE STEP' });

  // お城の4隅のパステル角塔（本体は全面塗装＆重力登り可能＋上部に可愛いとんがり円錐屋根）
  const towerSpecs = [
    { x: -8.8, z: -8.8, stripe: '#ffc4d6', roof: 0xff8fab },
    { x: 8.8,  z: -8.8, stripe: '#b8e8fc', roof: 0x6cc4ff },
    { x: -8.8, z: 8.8,  stripe: '#b8f2d4', roof: 0x5cd69a },
    { x: 8.8,  z: 8.8,  stripe: '#dcc6ff', roof: 0xb185ff },
  ];
  for (const t of towerSpecs) {
    const towerMat = new THREE.MeshPhysicalMaterial({
      map: createStripedToyTexture(t.stripe, '#fffaf2'),
      roughness: 0.28,
      clearcoat: 0.65,
    });
    addBoxObstacle(3.8, 11.4, 3.8, t.x, 5.7, t.z, towerMat, { surfaceName: 'CASTLE TOWER' });
    // とんがり屋根＋頂上の丸玉（装飾）
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(2.9, 4.4, 20),
      makePlasticMat(t.roof, 0.22)
    );
    cone.position.set(t.x, 13.6, t.z);
    cone.castShadow = true;
    const finial = new THREE.Mesh(new THREE.SphereGeometry(0.55, 14, 12), goldMat);
    finial.position.set(t.x, 16.0, t.z);
    arenaGroup.add(cone, finial);
  }

  // お城の4辺を繋ぐ空中キャッスル回廊（y = 8.4）
  addBoxObstacle(13.8, 1.4, 2.8, 0, 8.4, -8.8, woodMapleMat, { surfaceName: 'CASTLE BRIDGE' });
  addBoxObstacle(13.8, 1.4, 2.8, 0, 8.4, 8.8, woodMapleMat, { surfaceName: 'CASTLE BRIDGE' });
  addBoxObstacle(2.8, 1.4, 13.8, -8.8, 8.4, 0, woodMapleMat, { surfaceName: 'CASTLE BRIDGE' });
  addBoxObstacle(2.8, 1.4, 13.8, 8.8, 8.4, 0, woodMapleMat, { surfaceName: 'CASTLE BRIDGE' });

  // 大空を跨ぐ「7色パステル・レインボーアーチ橋」（X = -24 .. +24、アーチ状）
  const rainbowCols = [0xff9eb5, 0xffbe88, 0xffe878, 0x8be8bc, 0x8ad8ff, 0xb8b5ff, 0xf7a8e8];
  const archXs = [-21, -14, -7, 0, 7, 14, 21];
  const archYs = [11.2, 14.0, 16.0, 17.0, 16.0, 14.0, 11.2];
  for (let i = 0; i < 7; i++) {
    addPlasticBrick(6.8, 1.5, 4.2, archXs[i], archYs[i], 0, rainbowCols[i], 'RAINBOW BRIDGE');
  }

  // ===== 3. 北西 ＆ 南東：おもちゃのドリームトレイン（ブロック機関車）＆巨大サイコロ =====
  function addToyTrain(cx, cz, dirSign) {
    // 機関車ボイラー＋運転室＋客車（クリーンなボックス構成で全面ペイント＆跳弾＆乗れる！）
    addPlasticBrick(7.6, 3.6, 4.4, cx, 2.3, cz, 0x7fd4ff, 'TOY TRAIN');
    addPlasticBrick(4.2, 5.4, 4.6, cx - dirSign * 4.8, 3.2, cz, 0xff9eb5, 'TRAIN CAB');
    addPlasticBrick(7.2, 3.2, 4.2, cx - dirSign * 11.4, 2.1, cz, 0xffe873, 'TRAIN CAR');

    // 煙突＆もくもく雲＆カラフル車輪（装飾）
    const chimney = new THREE.Mesh(
      new THREE.CylinderGeometry(0.75, 0.55, 2.2, 16),
      makePlasticMat(0xffba82, 0.22)
    );
    chimney.position.set(cx + dirSign * 2.2, 5.1, cz);
    chimney.castShadow = true;
    arenaGroup.add(chimney);

    for (let p = 0; p < 3; p++) {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.95 + p * 0.35, 14, 12), cloudMat);
      puff.position.set(cx + dirSign * (2.0 - p * 1.4), 6.8 + p * 1.15, cz);
      arenaGroup.add(puff);
    }

    const wheelGeo = new THREE.CylinderGeometry(1.05, 1.05, 0.5, 18);
    const wheelMat = makePlasticMat(0xff7a90, 0.25);
    const wheelXs = [cx + dirSign * 2.2, cx - dirSign * 1.8, cx - dirSign * 5.0, cx - dirSign * 9.5, cx - dirSign * 13.3];
    for (const wx of wheelXs) {
      for (const side of [-2.35, 2.35]) {
        const wh = new THREE.Mesh(wheelGeo, wheelMat);
        wh.rotation.x = Math.PI / 2;
        wh.position.set(wx, 1.05, cz + side);
        wh.castShadow = true;
        arenaGroup.add(wh);
      }
    }
  }

  addToyTrain(-21, -21, 1);
  addToyTrain(21, 21, -1);

  // 巨大おもちゃサイコロ（1〜6面ドット付き）
  function addToyDice(size, x, y, z, dotColor) {
    const mats = [1, 6, 2, 5, 3, 4].map((n) => new THREE.MeshPhysicalMaterial({
      map: createDiceFaceTexture(n, dotColor),
      roughness: 0.22,
      clearcoat: 0.75,
    }));
    addBoxObstacle(size, size, size, x, y, z, mats, { surfaceName: 'GIANT DICE' });
  }

  addToyDice(5.4, -14, 2.7, -31, '#ff7a90');
  addToyDice(3.2, -14, 7.0, -31, '#6cc4ff');
  addToyDice(5.4, 14, 2.7, 31, '#5cd69a');
  addToyDice(3.2, 14, 7.0, 31, '#b185ff');

  // ===== 4. 北東 ＆ 南西：パステルレゴ要塞＆巨大絵本タワー＆ルービックキューブ =====
  // パステルレゴ要塞（階段＆遮蔽＆高台）
  addPlasticBrick(9.0, 3.4, 4.4, 23, 1.7, -21, 0x8be8bc, 'MINT FORT');
  addPlasticBrick(4.4, 5.2, 9.0, 28, 2.6, -15, 0xc7a6ff, 'LAVENDER FORT');
  addPlasticBrick(6.0, 2.4, 4.4, 16, 1.2, -16, 0xffe878, 'LEMON STEP');

  addPlasticBrick(9.0, 3.4, 4.4, -23, 1.7, 21, 0xff9eb5, 'PEACH FORT');
  addPlasticBrick(4.4, 5.2, 9.0, -28, 2.6, 15, 0x8ad8ff, 'SKY FORT');
  addPlasticBrick(6.0, 2.4, 4.4, -16, 1.2, 16, 0xffbe88, 'APRICOT STEP');

  // 夢の絵本タワー（3段階段）
  function addDreamBook(w, h, d, x, y, z, coverHex, stripeHex, label) {
    const coverMat = new THREE.MeshStandardMaterial({
      map: createBookCoverTexture(coverHex, stripeHex, label),
      roughness: 0.58,
    });
    addBoxObstacle(w, h, d, x, y, z, [pagesMat, coverMat, coverMat, coverMat, pagesMat, pagesMat], {
      surfaceName: 'STORY BOOK',
    });
  }

  addDreamBook(8.6, 1.8, 6.4, -33, 0.9, -31, '#5c7cfa', '#ffe066', 'DREAM LAND');
  addDreamBook(7.2, 1.7, 5.4, -33.5, 2.65, -31.5, '#f06595', '#fff3bf', 'STAR CASTLE');
  addDreamBook(5.8, 1.6, 4.4, -34, 4.3, -32, '#20c997', '#ffd43b', 'CLOUD GARDEN');

  addDreamBook(8.6, 1.8, 6.4, 33, 0.9, 31, '#845ef7', '#ffe066', 'TOY KINGDOM');
  addDreamBook(7.2, 1.7, 5.4, 33.5, 2.65, 31.5, '#ff922b', '#fff3bf', 'RAINBOW SKY');
  addDreamBook(5.8, 1.6, 4.4, 34, 4.3, 32, '#339af0', '#ffd43b', 'MAGIC BOX');

  // 巨大ルービックキューブ＆ボードゲーム箱
  addRubiksCube(5.0, -15, 2.5, 31);
  addRubiksCube(5.0, 15, 2.5, -31);

  function addBoardGame(w, h, d, x, y, z, title, c1, c2, acc) {
    const topMat = new THREE.MeshStandardMaterial({
      map: createBoardGameTexture(title, c1, c2, acc),
      roughness: 0.34,
    });
    const sideMat = new THREE.MeshStandardMaterial({ color: c2, roughness: 0.4 });
    addBoxObstacle(w, h, d, x, y, z, [sideMat, sideMat, topMat, sideMat, sideMat, sideMat], {
      surfaceName: 'GAME STAGE',
    });
  }
  addBoardGame(7.6, 2.6, 6.2, -31, 1.3, 0, 'DREAM QUEST', '#ff758f', '#c9184a', '#ffe66d');
  addBoardGame(7.6, 2.6, 6.2, 31, 1.3, 0, 'STAR PARADE', '#4895ef', '#3f37c9', '#72efdd');

  // ===== 5. 中盤のナチュラルウッド積み木＆低カバー（跳弾・遮蔽・塗りポイント） =====
  addBoxObstacle(5.4, 1.8, 1.8, -14, 0.9, -4, woodMapleMat, { surfaceName: 'WOOD BLOCK' });
  addBoxObstacle(5.4, 1.8, 1.8, 14, 0.9, 4, woodMapleMat, { surfaceName: 'WOOD BLOCK' });
  addBoxObstacle(1.8, 1.8, 5.4, 4, 0.9, -15, woodWarmMat, { surfaceName: 'WOOD BLOCK' });
  addBoxObstacle(1.8, 1.8, 5.4, -4, 0.9, 15, woodWarmMat, { surfaceName: 'WOOD BLOCK' });

  // 積み木アーチ門（南北の広い通路）
  for (const zSign of [-1, 1]) {
    const z = zSign * 24;
    addBoxObstacle(2.6, 9.6, 2.6, -5.5, 4.8, z, woodMapleMat, { surfaceName: 'WOOD PILLAR' });
    addBoxObstacle(2.6, 9.6, 2.6, 5.5, 4.8, z, woodMapleMat, { surfaceName: 'WOOD PILLAR' });
    addBoxObstacle(14.5, 2.0, 3.0, 0, 10.6, z, woodWarmMat, { surfaceName: 'WOOD GATE' });
  }

  // ===== 6. 空中に浮かぶ「ふわふわ雲のおもちゃ足場」＆ 4方壁の巨大シェルフ =====
  function addCloudPlatform(w, d, x, y, z) {
    addBoxObstacle(w, 1.6, d, x, y, z, cloudMat, { surfaceName: 'CLOUD ISLAND' });
    // 縁にふわふわの雲ボール装飾（当たり判定なし）
    const puffGeo = new THREE.SphereGeometry(1.5, 14, 12);
    const offsets = [
      [-w * 0.45, -0.2, -d * 0.35],
      [w * 0.45, -0.2, -d * 0.35],
      [-w * 0.45, -0.2, d * 0.35],
      [w * 0.45, -0.2, d * 0.35],
      [0, -0.45, 0],
    ];
    for (const [ox, oy, oz] of offsets) {
      const p = new THREE.Mesh(puffGeo, cloudMat);
      p.position.set(x + ox, y + oy, z + oz);
      p.scale.set(1.25, 0.85, 1.25);
      arenaGroup.add(p);
    }
  }

  addCloudPlatform(9.5, 6.5, -24, 15.5, -10);
  addCloudPlatform(9.5, 6.5, 24, 15.5, 10);
  addCloudPlatform(9.5, 6.5, 22, 16.5, -14);
  addCloudPlatform(9.5, 6.5, -22, 16.5, 14);
  addCloudPlatform(10.0, 10.0, 0, 22.5, 0);

  // 4方壁の高所おもちゃシェルフ（壁走り＆重力移動ルート）
  addBoxObstacle(24, 1.2, 4.8, 0, 15.5, -hd + 2.4, makePlasticMat(0xfff4d6), { surfaceName: 'NORTH SHELF' });
  addBoxObstacle(24, 1.2, 4.8, 0, 15.5, hd - 2.4, makePlasticMat(0xfff4d6), { surfaceName: 'SOUTH SHELF' });
  addBoxObstacle(4.8, 1.2, 24, -hw + 2.4, 15.5, 0, makePlasticMat(0xe8f6ff), { surfaceName: 'WEST SHELF' });
  addBoxObstacle(4.8, 1.2, 24, hw - 2.4, 15.5, 0, makePlasticMat(0xe8f6ff), { surfaceName: 'EAST SHELF' });

  // ===== 7. パステル枠の45度ドリームミラー（8基） =====
  const mirrorFramePink = makePlasticMat(0xff9eb5, 0.24);
  const mirrorFrameMint = makePlasticMat(0x7ae5a8, 0.24);
  const dreamMirrors = [
    { x: -37.2, y: 4.5, z: -37.2, rotY: Math.PI / 4, w: 6.8, h: 7.6, frame: mirrorFramePink },
    { x: 37.2,  y: 4.5, z: 37.2,  rotY: -3 * Math.PI / 4, w: 6.8, h: 7.6, frame: mirrorFramePink },
    { x: 37.2,  y: 4.5, z: -37.2, rotY: -Math.PI / 4, w: 6.8, h: 7.6, frame: mirrorFrameMint },
    { x: -37.2, y: 4.5, z: 37.2,  rotY: 3 * Math.PI / 4, w: 6.8, h: 7.6, frame: mirrorFrameMint },
    // 上空バンクミラー（虹のアーチ横）
    { x: -24, y: 21.5, z: 0, rotY: Math.PI / 2, rotX: Math.PI / 4, w: 7.5, h: 5.2, frame: mirrorFramePink },
    { x: 24,  y: 21.5, z: 0, rotY: -Math.PI / 2, rotX: Math.PI / 4, w: 7.5, h: 5.2, frame: mirrorFrameMint },
  ];
  for (const m of dreamMirrors) {
    addMirror(m, m.frame, mirrorMat);
  }

  arenaGroup.updateMatrixWorld(true);

  const spawnPoints = [
    { position: new THREE.Vector3(-28, 0.05, -28), yaw: -Math.PI * 0.75, up: new THREE.Vector3(0, 1, 0) },
    { position: new THREE.Vector3(28, 0.05, 28),   yaw: Math.PI * 0.25,  up: new THREE.Vector3(0, 1, 0) },
    { position: new THREE.Vector3(-28, 0.05, 28),  yaw: -Math.PI * 0.25, up: new THREE.Vector3(0, 1, 0) },
    { position: new THREE.Vector3(28, 0.05, -28),  yaw: Math.PI * 0.75,  up: new THREE.Vector3(0, 1, 0) },
  ];

  // 練習モードでの絶景スタート位置＆ダミー位置（中央のお城と虹のアーチが目の前に見える！）
  const practiceSetup = {
    playerSpawn: {
      position: new THREE.Vector3(-19.5, 0.05, -14.5),
      yaw: -Math.PI * 0.68,
      up: new THREE.Vector3(0, 1, 0),
    },
    dummyPos: new THREE.Vector3(-14.2, 0.0, -10.8),
    dummyYaw: Math.PI * 0.32,
  };

  return {
    stageId: 'dreamland',
    stageCfg: st,
    arenaGroup,
    colliders,
    raycastMeshes,
    bounceSurfaces,
    spawnPoints,
    practiceSetup,
  };
}

/**
 * =========================================================================
 * クラシックステージ：TOYBOX ROOM（巨大子供部屋アリーナ・44 x 24 x 44）
 * =========================================================================
 */
export function buildToyboxArena(scene, renderer) {
  const st = setActiveArenaBounds('toybox');
  const W = st.width;
  const H = st.height;
  const D = st.depth;
  const hw = W / 2;
  const hd = D / 2;

  const arenaGroup = new THREE.Group();
  arenaGroup.name = 'ToyboxArena';
  scene.add(arenaGroup);

  ensureEnvironment(scene, renderer, 0xcce2f4, 0.65);

  const colliders = [];
  const raycastMeshes = [];
  const bounceSurfaces = [];
  const { addBoxObstacle, addPlasticBrick, addRubiksCube, addMirror } =
    createArenaBuilderHelpers(arenaGroup, colliders, raycastMeshes, bounceSurfaces);

  // ライティング
  const hemi = new THREE.HemisphereLight(0xfffaf0, 0xb08b64, 0.85);
  hemi.position.set(0, H, 0);
  arenaGroup.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff1d6, 2.1);
  sun.position.set(-28, 22, -16);
  sun.target.position.set(4, 0, 4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 4;
  sun.shadow.camera.far = 80;
  sun.shadow.camera.left = -30;
  sun.shadow.camera.right = 30;
  sun.shadow.camera.top = 28;
  sun.shadow.camera.bottom = -28;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.025;
  arenaGroup.add(sun);
  arenaGroup.add(sun.target);

  const ceilingLight = new THREE.PointLight(0xfff5e4, 48, 55, 1.35);
  ceilingLight.position.set(0, H - 2.2, 0);
  arenaGroup.add(ceilingLight);

  const windowBounce = new THREE.DirectionalLight(0xd9efff, 0.55);
  windowBounce.position.set(22, 10, 18);
  arenaGroup.add(windowBounce);

  const floorTex = createFloorTextures();
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex.map,
    roughnessMap: floorTex.roughnessMap,
    roughness: 0.42,
    metalness: 0.04,
  });
  const wallMat = new THREE.MeshStandardMaterial({ map: createWallpaperTexture(), roughness: 0.82 });
  const ceilingMat = new THREE.MeshStandardMaterial({ color: 0xf7f5ef, roughness: 0.88 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.45, metalness: 0.02 });
  const woodLightMat = new THREE.MeshStandardMaterial({ map: createWoodBlockTexture('#e7c794'), roughness: 0.52 });
  const woodWarmMat = new THREE.MeshStandardMaterial({ map: createWoodBlockTexture('#d9ab73'), roughness: 0.55 });
  const pagesMat = new THREE.MeshStandardMaterial({ map: createBookPagesTexture(), roughness: 0.78 });
  const mirrorMat = new THREE.MeshPhysicalMaterial({
    color: 0xeaf7ff,
    roughness: 0.04,
    metalness: 0.92,
    clearcoat: 1.0,
    reflectivity: 1.0,
  });

  const wallT = 1.0;
  addBoxObstacle(W + 2, wallT, D + 2, 0, -wallT / 2, 0, floorMat, { castShadow: false, surfaceName: 'FLOOR', registerBounce: false });
  addBoxObstacle(W + 2, wallT, D + 2, 0, H + wallT / 2, 0, ceilingMat, { castShadow: false, surfaceName: 'CEILING', registerBounce: false });
  addBoxObstacle(W + 2, H + 2, wallT, 0, H / 2, -hd - wallT / 2, wallMat, { castShadow: false, surfaceName: 'NORTH WALL', registerBounce: false });
  addBoxObstacle(W + 2, H + 2, wallT, 0, H / 2, hd + wallT / 2, wallMat, { castShadow: false, surfaceName: 'SOUTH WALL', registerBounce: false });
  addBoxObstacle(wallT, H + 2, D + 2, -hw - wallT / 2, H / 2, 0, wallMat, { castShadow: false, surfaceName: 'WEST WALL', registerBounce: false });
  addBoxObstacle(wallT, H + 2, D + 2, hw + wallT / 2, H / 2, 0, wallMat, { castShadow: false, surfaceName: 'EAST WALL', registerBounce: false });

  bounceSurfaces.push(
    { point: new THREE.Vector3(0, 0, 0), normal: new THREE.Vector3(0, 1, 0), name: 'FLOOR' },
    { point: new THREE.Vector3(0, H, 0), normal: new THREE.Vector3(0, -1, 0), name: 'CEILING' },
    { point: new THREE.Vector3(0, H / 2, -hd), normal: new THREE.Vector3(0, 0, 1), name: 'NORTH WALL' },
    { point: new THREE.Vector3(0, H / 2, hd), normal: new THREE.Vector3(0, 0, -1), name: 'SOUTH WALL' },
    { point: new THREE.Vector3(-hw, H / 2, 0), normal: new THREE.Vector3(1, 0, 0), name: 'WEST WALL' },
    { point: new THREE.Vector3(hw, H / 2, 0), normal: new THREE.Vector3(-1, 0, 0), name: 'EAST WALL' }
  );

  const baseH = 1.1;
  const baseD = 0.25;
  addBoxObstacle(W, baseH, baseD, 0, baseH / 2, -hd + baseD / 2, trimMat, { collide: false, raycast: false, registerBounce: false });
  addBoxObstacle(W, baseH, baseD, 0, baseH / 2, hd - baseD / 2, trimMat, { collide: false, raycast: false, registerBounce: false });
  addBoxObstacle(baseD, baseH, D, -hw + baseD / 2, baseH / 2, 0, trimMat, { collide: false, raycast: false, registerBounce: false });
  addBoxObstacle(baseD, baseH, D, hw - baseD / 2, baseH / 2, 0, trimMat, { collide: false, raycast: false, registerBounce: false });

  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 14),
    new THREE.MeshStandardMaterial({ map: createRugTexture(), roughness: 0.92 })
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(0, 0.02, 0);
  rug.receiveShadow = true;
  arenaGroup.add(rug);

  const lightFixtureGroup = new THREE.Group();
  lightFixtureGroup.position.set(0, H - 0.35, 0);
  const fixtureRim = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.4, 0.45, 32), trimMat);
  const fixtureDome = new THREE.Mesh(
    new THREE.CylinderGeometry(2.8, 2.8, 0.38, 32),
    new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3d1, emissiveIntensity: 1.5, roughness: 0.3 })
  );
  fixtureDome.position.y = -0.15;
  lightFixtureGroup.add(fixtureRim, fixtureDome);
  arenaGroup.add(lightFixtureGroup);

  const winGroup = new THREE.Group();
  winGroup.position.set(-hw + 0.08, 14.5, -5);
  const winGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(13, 9.5),
    new THREE.MeshStandardMaterial({ color: 0xdff5ff, emissive: 0xfff5db, emissiveIntensity: 1.35, roughness: 0.1 })
  );
  winGlass.rotation.y = Math.PI / 2;
  winGroup.add(winGlass);
  const frameBars = [
    [0.45, 10.4, 0.65, 0, 0, -6.7],
    [0.45, 10.4, 0.65, 0, 0, 6.7],
    [0.45, 0.65, 14.0, 0, 5.0, 0],
    [0.45, 0.85, 14.4, 0.15, -5.0, 0],
    [0.35, 9.8, 0.35, 0.05, 0, 0],
    [0.35, 0.35, 13.4, 0.05, 0.2, 0],
  ];
  for (const [fw, fh, fd, fx, fy, fz] of frameBars) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(fw, fh, fd), trimMat);
    bar.position.set(fx, fy, fz);
    winGroup.add(bar);
  }
  arenaGroup.add(winGroup);

  const poster1 = new THREE.Mesh(
    new THREE.PlaneGeometry(6.5, 8.8),
    new THREE.MeshStandardMaterial({ map: createPosterTexture('space'), roughness: 0.45 })
  );
  poster1.position.set(-9, 14.5, -hd + 0.08);
  arenaGroup.add(poster1);

  const poster2 = new THREE.Mesh(
    new THREE.PlaneGeometry(6.5, 8.8),
    new THREE.MeshStandardMaterial({ map: createPosterTexture('mech'), roughness: 0.45 })
  );
  poster2.position.set(hw - 0.08, 14.5, 7);
  poster2.rotation.y = -Math.PI / 2;
  arenaGroup.add(poster2);

  addBoxObstacle(13, 0.75, 3.8, 8, 13.2, -hd + 1.9, trimMat, { surfaceName: 'WALL SHELF' });
  addBoxObstacle(3.8, 0.75, 12, hw - 1.9, 11.8, -8, trimMat, { surfaceName: 'WALL SHELF' });
  addBoxObstacle(12, 0.75, 3.8, -7, 12.6, hd - 1.9, trimMat, { surfaceName: 'WALL SHELF' });

  addPlasticBrick(6.0, 3.2, 3.0, 0, 1.6, 0, 0xe63946, 'RED BLOCK');
  addPlasticBrick(3.0, 2.4, 3.0, 0, 4.4, 0, 0xffca3a, 'YELLOW BLOCK');
  addPlasticBrick(3.2, 4.6, 6.2, -9.5, 2.3, -4.5, 0x2563eb, 'BLUE BLOCK');
  addPlasticBrick(3.2, 4.6, 6.2, 9.5, 2.3, 4.5, 0x16a34a, 'GREEN BLOCK');
  addPlasticBrick(5.8, 2.6, 2.8, -5.5, 1.3, 10.5, 0xf97316, 'ORANGE BLOCK');
  addPlasticBrick(5.8, 2.6, 2.8, 5.5, 1.3, -10.5, 0x0ea5e9, 'CYAN BLOCK');

  addBoxObstacle(2.2, 8.8, 2.2, -5.2, 4.4, -7.2, woodLightMat, { surfaceName: 'WOOD PILLAR' });
  addBoxObstacle(2.2, 8.8, 2.2, 5.2, 4.4, 7.2, woodLightMat, { surfaceName: 'WOOD PILLAR' });
  addBoxObstacle(2.4, 8.8, 2.4, -13.5, 4.4, 8.5, woodWarmMat, { surfaceName: 'WOOD PILLAR' });
  addBoxObstacle(2.4, 8.8, 2.4, 13.5, 4.4, -8.5, woodWarmMat, { surfaceName: 'WOOD PILLAR' });
  addBoxObstacle(12.5, 1.4, 2.8, -9.5, 9.5, -4.5, woodWarmMat, { surfaceName: 'WOOD BRIDGE' });
  addBoxObstacle(12.5, 1.4, 2.8, 9.5, 9.5, 4.5, woodWarmMat, { surfaceName: 'WOOD BRIDGE' });
  addBoxObstacle(2.8, 1.4, 12.0, 0, 11.4, 0, woodLightMat, { surfaceName: 'HIGH BEAM' });

  addBoxObstacle(3.6, 1.55, 1.4, -4.5, 0.775, 3.8, woodLightMat, { surfaceName: 'WOOD BLOCK' });
  addBoxObstacle(3.6, 1.55, 1.4, 4.5, 0.775, -3.8, woodLightMat, { surfaceName: 'WOOD BLOCK' });
  addBoxObstacle(1.5, 1.6, 4.2, -14.0, 0.8, -1.5, woodWarmMat, { surfaceName: 'WOOD BLOCK' });
  addBoxObstacle(1.5, 1.6, 4.2, 14.0, 0.8, 1.5, woodWarmMat, { surfaceName: 'WOOD BLOCK' });

  function addHardcoverBook(w, h, d, x, y, z, coverHex, stripeHex, label) {
    const coverMat = new THREE.MeshStandardMaterial({
      map: createBookCoverTexture(coverHex, stripeHex, label),
      roughness: 0.62,
    });
    addBoxObstacle(w, h, d, x, y, z, [pagesMat, coverMat, coverMat, coverMat, pagesMat, pagesMat], { surfaceName: 'HARDCOVER BOOK' });
  }
  addHardcoverBook(6.8, 1.6, 5.2, -15.5, 0.8, -13.5, '#1d4e89', '#f4d35e', 'ATLAS');
  addHardcoverBook(5.8, 1.5, 4.6, -15.9, 2.35, -13.8, '#8d2b2b', '#ffd166', 'FAIRY TALES');
  addHardcoverBook(4.8, 1.4, 4.0, -16.3, 3.8, -14.1, '#2a6f4e', '#e9c46a', 'DINOSAURS');
  addHardcoverBook(6.8, 1.6, 5.2, 15.5, 0.8, 13.5, '#5a3d8a', '#ffd166', 'SPACE');
  addHardcoverBook(5.8, 1.5, 4.6, 15.9, 2.35, 13.8, '#c8553d', '#fff3b0', 'ROBOTS');
  addHardcoverBook(4.8, 1.4, 4.0, 16.3, 3.8, 14.1, '#264653', '#2a9d8f', 'ORIGAMI');

  function addBoardGameBox(w, h, d, x, y, z, title, bg1, bg2, accent) {
    const topMat = new THREE.MeshStandardMaterial({ map: createBoardGameTexture(title, bg1, bg2, accent), roughness: 0.36 });
    const sideMat = new THREE.MeshStandardMaterial({ color: bg2, roughness: 0.42 });
    addBoxObstacle(w, h, d, x, y, z, [sideMat, sideMat, topMat, sideMat, sideMat, sideMat], { surfaceName: 'GAME BOX' });
  }
  addBoardGameBox(6.2, 2.2, 5.0, -13.5, 1.1, 14.5, 'TOY QUEST', '#e63946', '#9b2226', '#ffd166');
  addBoardGameBox(6.2, 2.2, 5.0, 13.5, 1.1, -14.5, 'ASTRO RACE', '#1d3557', '#457b9d', '#ffbe0b');
  addBoardGameBox(1.5, 6.4, 6.4, -17.5, 3.2, 2.5, 'BLOCK PARTY', '#f77f00', '#d62828', '#fcbf49');
  addBoardGameBox(1.5, 6.4, 6.4, 17.5, 3.2, -2.5, 'GALAXY LAB', '#3a0ca3', '#4361ee', '#4cc9f0');

  addRubiksCube(3.6, -7.2, 1.8, -15.0);
  addRubiksCube(3.6, 7.2, 1.8, 15.0);
  addRubiksCube(2.6, 11.0, 14.88, -hd + 1.9);

  const toyChestMat = makePlasticMat(0xf59e0b, 0.32);
  const toyChestLidMat = makePlasticMat(0x2563eb, 0.28);
  addBoxObstacle(8.2, 4.2, 4.6, -2.5, 2.1, hd - 2.6, toyChestMat, { surfaceName: 'TOY CHEST' });
  addBoxObstacle(8.6, 0.65, 5.0, -2.5, 4.5, hd - 2.6, toyChestLidMat, { surfaceName: 'TOY CHEST LID' });
  addBoxObstacle(8.2, 4.2, 4.6, 2.5, 2.1, -hd + 2.6, toyChestMat, { surfaceName: 'TOY CHEST' });
  addBoxObstacle(8.6, 0.65, 5.0, 2.5, 4.5, -hd + 2.6, toyChestLidMat, { surfaceName: 'TOY CHEST LID' });

  const mirrorFrameMat = makePlasticMat(0xff5ca8, 0.26);
  const mirrorSpecs = [
    { x: -18.2, y: 3.4, z: -18.2, rotY: Math.PI / 4, w: 5.4, h: 6.2 },
    { x: 18.2,  y: 3.4, z: 18.2,  rotY: -3 * Math.PI / 4, w: 5.4, h: 6.2 },
    { x: 18.2,  y: 3.4, z: -18.2, rotY: -Math.PI / 4, w: 5.4, h: 6.2 },
    { x: -18.2, y: 3.4, z: 18.2,  rotY: 3 * Math.PI / 4, w: 5.4, h: 6.2 },
    { x: -11.5, y: 15.2, z: 0, rotY: Math.PI / 2, rotX: Math.PI / 4, w: 6.5, h: 4.5 },
    { x: 11.5,  y: 15.2, z: 0, rotY: -Math.PI / 2, rotX: Math.PI / 4, w: 6.5, h: 4.5 },
  ];
  for (const m of mirrorSpecs) addMirror(m, mirrorFrameMat, mirrorMat);

  arenaGroup.updateMatrixWorld(true);

  const spawnPoints = [
    { position: new THREE.Vector3(-12, 0.05, -16), yaw: Math.PI * 0.85, up: new THREE.Vector3(0, 1, 0) },
    { position: new THREE.Vector3(12, 0.05, 16),   yaw: -Math.PI * 0.15, up: new THREE.Vector3(0, 1, 0) },
    { position: new THREE.Vector3(-16, 0.05, 11),  yaw: Math.PI * 0.35, up: new THREE.Vector3(0, 1, 0) },
    { position: new THREE.Vector3(16, 0.05, -11),  yaw: -Math.PI * 0.65, up: new THREE.Vector3(0, 1, 0) },
  ];

  const practiceSetup = {
    playerSpawn: {
      position: new THREE.Vector3(-10.5, 0.05, -13.5),
      yaw: -Math.PI * 0.8,
      up: new THREE.Vector3(0, 1, 0),
    },
    dummyPos: new THREE.Vector3(-7.2, 0, -9.2),
    dummyYaw: Math.PI * 0.18,
  };

  return {
    stageId: 'toybox',
    stageCfg: st,
    arenaGroup,
    colliders,
    raycastMeshes,
    bounceSurfaces,
    spawnPoints,
    practiceSetup,
  };
}

/**
 * ステージIDに応じてアリーナを構築（既存グループがある場合は安全に差し替え）
 */
export function buildArena(scene, renderer, stageId = 'dreamland') {
  if (stageId === 'toybox') {
    return buildToyboxArena(scene, renderer);
  }
  return buildDreamToylandArena(scene, renderer);
}
