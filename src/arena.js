import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ARENA } from './constants.js';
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
} from './textures.js';

/**
 * 巨大子供部屋アリーナ（RICOCHET // TOYBOX）
 * - colliders: キャラクター衝突用の直交AABB配列
 * - raycastMeshes: 跳弾＆重力ターゲット用メッシュ配列（userData.gravityAllowed, userData.surfaceName, userData.isMirror等）
 * - mirrorPlanes / bouncePlanes: NPC跳弾探索用の主要反射面キャッシュ
 */
export function buildToyboxArena(scene, renderer) {
  const arenaGroup = new THREE.Group();
  arenaGroup.name = 'ToyboxArena';
  scene.add(arenaGroup);

  // プラスチック光沢・鏡面反射を写実的に見せる室内環境マップ
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.65;
  scene.background = new THREE.Color(0xcce2f4);
  pmrem.dispose();

  const colliders = [];     // { box: THREE.Box3, label: string }
  const raycastMeshes = []; // 跳弾・重力判定対象
  const bounceSurfaces = []; // NPC探索用 { point: Vector3, normal: Vector3, halfExtents: Vector3, name: string }

  const W = ARENA.WIDTH;
  const H = ARENA.HEIGHT;
  const D = ARENA.DEPTH;
  const hw = W / 2;
  const hd = D / 2;

  // ===== ライティング（窓からの自然な太陽光＋柔らかい室内光） =====
  const hemi = new THREE.HemisphereLight(0xfffaf0, 0xb08b64, 0.85);
  hemi.position.set(0, H, 0);
  arenaGroup.add(hemi);

  // 窓から斜めに差し込む太陽光（影付き）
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

  // シーリングライト（天井中央の柔らかい暖色光）
  const ceilingLight = new THREE.PointLight(0xfff5e4, 48, 55, 1.35);
  ceilingLight.position.set(0, H - 2.2, 0);
  arenaGroup.add(ceilingLight);

  // 補助の窓側バウンス光
  const windowBounce = new THREE.DirectionalLight(0xd9efff, 0.55);
  windowBounce.position.set(22, 10, 18);
  arenaGroup.add(windowBounce);

  // ===== 共通マテリアル =====
  const floorTex = createFloorTextures();
  const floorMat = new THREE.MeshStandardMaterial({
    map: floorTex.map,
    roughnessMap: floorTex.roughnessMap,
    roughness: 0.42,
    metalness: 0.04,
  });

  const wallMat = new THREE.MeshStandardMaterial({
    map: createWallpaperTexture(),
    roughness: 0.82,
    metalness: 0.0,
  });

  const ceilingMat = new THREE.MeshStandardMaterial({
    color: 0xf7f5ef,
    roughness: 0.88,
    metalness: 0.0,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xf4efe6,
    roughness: 0.45,
    metalness: 0.02,
  });

  const woodLightMat = new THREE.MeshStandardMaterial({
    map: createWoodBlockTexture('#e7c794'),
    roughness: 0.52,
    metalness: 0.02,
  });

  const woodWarmMat = new THREE.MeshStandardMaterial({
    map: createWoodBlockTexture('#d9ab73'),
    roughness: 0.55,
    metalness: 0.02,
  });

  const pagesMat = new THREE.MeshStandardMaterial({
    map: createBookPagesTexture(),
    roughness: 0.78,
  });

  // プラスチック光沢マテリアル（MeshPhysicalMaterial でクリアコート付き）
  function makePlasticMat(colorHex, roughness = 0.24) {
    return new THREE.MeshPhysicalMaterial({
      color: colorHex,
      roughness,
      metalness: 0.02,
      clearcoat: 0.75,
      clearcoatRoughness: 0.16,
      reflectivity: 0.8,
    });
  }

  const mirrorMat = new THREE.MeshPhysicalMaterial({
    color: 0xeaf7ff,
    roughness: 0.04,
    metalness: 0.92,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    reflectivity: 1.0,
  });

  // 登録ヘルパー（直交ボックス障害物）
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
    if (opts.registerBounce !== false && Math.max(w, h, d) >= 3.0) {
      // NPC反射探索用に6面の代表点を登録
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

  // ===== 1. 部屋の外殻（床・天井・4方の壁） =====
  const wallT = 1.0;
  // 床
  addBoxObstacle(W + 2, wallT, D + 2, 0, -wallT / 2, 0, floorMat, {
    castShadow: false,
    surfaceName: 'FLOOR',
    registerBounce: false,
  });
  // 天井
  addBoxObstacle(W + 2, wallT, D + 2, 0, H + wallT / 2, 0, ceilingMat, {
    castShadow: false,
    surfaceName: 'CEILING',
    registerBounce: false,
  });
  // 北壁 (Z = -hd)
  addBoxObstacle(W + 2, H + 2, wallT, 0, H / 2, -hd - wallT / 2, wallMat, {
    castShadow: false,
    surfaceName: 'NORTH WALL',
    registerBounce: false,
  });
  // 南壁 (Z = +hd)
  addBoxObstacle(W + 2, H + 2, wallT, 0, H / 2, hd + wallT / 2, wallMat, {
    castShadow: false,
    surfaceName: 'SOUTH WALL',
    registerBounce: false,
  });
  // 西壁 (X = -hw)
  addBoxObstacle(wallT, H + 2, D + 2, -hw - wallT / 2, H / 2, 0, wallMat, {
    castShadow: false,
    surfaceName: 'WEST WALL',
    registerBounce: false,
  });
  // 東壁 (X = +hw)
  addBoxObstacle(wallT, H + 2, D + 2, hw + wallT / 2, H / 2, 0, wallMat, {
    castShadow: false,
    surfaceName: 'EAST WALL',
    registerBounce: false,
  });

  // 部屋の6面をNPC反射探索に登録
  bounceSurfaces.push(
    { point: new THREE.Vector3(0, 0, 0), normal: new THREE.Vector3(0, 1, 0), name: 'FLOOR' },
    { point: new THREE.Vector3(0, H, 0), normal: new THREE.Vector3(0, -1, 0), name: 'CEILING' },
    { point: new THREE.Vector3(0, H / 2, -hd), normal: new THREE.Vector3(0, 0, 1), name: 'NORTH WALL' },
    { point: new THREE.Vector3(0, H / 2, hd), normal: new THREE.Vector3(0, 0, -1), name: 'SOUTH WALL' },
    { point: new THREE.Vector3(-hw, H / 2, 0), normal: new THREE.Vector3(1, 0, 0), name: 'WEST WALL' },
    { point: new THREE.Vector3(hw, H / 2, 0), normal: new THREE.Vector3(-1, 0, 0), name: 'EAST WALL' },
  );

  // ===== 2. 子供部屋の建築ディテール（巾木・シーリングライト・窓・ポスター・壁棚・ラグ） =====
  // 白い巾木（部屋の4辺）
  const baseH = 1.1;
  const baseD = 0.25;
  addBoxObstacle(W, baseH, baseD, 0, baseH / 2, -hd + baseD / 2, trimMat, { collide: false, raycast: false, registerBounce: false });
  addBoxObstacle(W, baseH, baseD, 0, baseH / 2, hd - baseD / 2, trimMat, { collide: false, raycast: false, registerBounce: false });
  addBoxObstacle(baseD, baseH, D, -hw + baseD / 2, baseH / 2, 0, trimMat, { collide: false, raycast: false, registerBounce: false });
  addBoxObstacle(baseD, baseH, D, hw - baseD / 2, baseH / 2, 0, trimMat, { collide: false, raycast: false, registerBounce: false });

  // 中央のラグ（装飾）
  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 14),
    new THREE.MeshStandardMaterial({ map: createRugTexture(), roughness: 0.92 })
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(0, 0.02, 0);
  rug.receiveShadow = true;
  arenaGroup.add(rug);

  // 天井のシーリングライト器具
  const lightFixtureGroup = new THREE.Group();
  lightFixtureGroup.position.set(0, H - 0.35, 0);
  const fixtureRim = new THREE.Mesh(
    new THREE.CylinderGeometry(3.2, 3.4, 0.45, 32),
    trimMat
  );
  const fixtureDome = new THREE.Mesh(
    new THREE.CylinderGeometry(2.8, 2.8, 0.38, 32),
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfff3d1,
      emissiveIntensity: 1.5,
      roughness: 0.3,
    })
  );
  fixtureDome.position.y = -0.15;
  lightFixtureGroup.add(fixtureRim, fixtureDome);
  arenaGroup.add(lightFixtureGroup);

  // 西壁の大きな子供部屋の窓（太陽光の出どころ）
  const winGroup = new THREE.Group();
  winGroup.position.set(-hw + 0.08, 14.5, -5);
  const winGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(13, 9.5),
    new THREE.MeshStandardMaterial({
      color: 0xdff5ff,
      emissive: 0xfff5db,
      emissiveIntensity: 1.35,
      roughness: 0.1,
    })
  );
  winGlass.rotation.y = Math.PI / 2;
  winGroup.add(winGlass);
  // 窓枠＆十字桟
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

  // 窓から差し込む柔らかい太陽光ビーム（半透明ボリューム感）
  const sunBeamMat = new THREE.MeshBasicMaterial({
    color: 0xfff4cf,
    transparent: true,
    opacity: 0.065,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const sunBeam = new THREE.Mesh(new THREE.PlaneGeometry(16, 26), sunBeamMat);
  sunBeam.position.set(-12, 9.5, -3);
  sunBeam.rotation.y = Math.PI / 5;
  sunBeam.rotation.z = -0.58;
  arenaGroup.add(sunBeam);

  // 壁ポスター（北壁＆東壁）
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

  // 壁掛けシェルフ（重力移動で乗れる高所足場にもなる！）
  addBoxObstacle(13, 0.75, 3.8, 8, 13.2, -hd + 1.9, trimMat, { surfaceName: 'WALL SHELF' });
  addBoxObstacle(3.8, 0.75, 12, hw - 1.9, 11.8, -8, trimMat, { surfaceName: 'WALL SHELF' });
  addBoxObstacle(12, 0.75, 3.8, -7, 12.6, hd - 1.9, trimMat, { surfaceName: 'WALL SHELF' });

  // ===== 3. 大型プラスチックブロック（レゴ／デュプロ風の光沢＋上部の装飾スタッド） =====
  function addPlasticBrick(w, h, d, x, y, z, colorHex, name = 'PLASTIC BLOCK') {
    const mat = makePlasticMat(colorHex, 0.22);
    addBoxObstacle(w, h, d, x, y, z, mat, { surfaceName: name });

    // 上面スタッド（当たり判定なし・見た目のリアルなおもちゃ感）
    const studR = 0.42;
    const studH = 0.28;
    const cols = Math.max(1, Math.floor(w / 1.5));
    const rows = Math.max(1, Math.floor(d / 1.5));
    const studGeo = new THREE.CylinderGeometry(studR, studR, studH, 16);
    for (let cx = 0; cx < cols; cx++) {
      for (let cz = 0; cz < rows; cz++) {
        const sx = x - ((cols - 1) * 1.4) / 2 + cx * 1.4;
        const sz = z - ((rows - 1) * 1.4) / 2 + cz * 1.4;
        const stud = new THREE.Mesh(studGeo, mat);
        stud.position.set(sx, y + h / 2 + studH / 2, sz);
        stud.castShadow = true;
        stud.receiveShadow = true;
        arenaGroup.add(stud);
      }
    }
  }

  // 中央エリアの象徴的な大型ブロック群（左右対称性を保ちつつ立体配置）
  addPlasticBrick(6.0, 3.2, 3.0, 0, 1.6, 0, 0xe63946, 'RED BLOCK');
  addPlasticBrick(3.0, 2.4, 3.0, 0, 4.4, 0, 0xffca3a, 'YELLOW BLOCK');

  addPlasticBrick(3.2, 4.6, 6.2, -9.5, 2.3, -4.5, 0x2563eb, 'BLUE BLOCK');
  addPlasticBrick(3.2, 4.6, 6.2, 9.5, 2.3, 4.5, 0x16a34a, 'GREEN BLOCK');

  addPlasticBrick(5.8, 2.6, 2.8, -5.5, 1.3, 10.5, 0xf97316, 'ORANGE BLOCK');
  addPlasticBrick(5.8, 2.6, 2.8, 5.5, 1.3, -10.5, 0x0ea5e9, 'CYAN BLOCK');

  // ===== 4. 木製積み木（ナチュラルウッド：柱・ブリッジ・空中足場・階段） =====
  // 中央上空の積み木ブリッジ（天井や壁からの重力ルート＆跳弾面）
  addBoxObstacle(2.2, 8.8, 2.2, -5.2, 4.4, -7.2, woodLightMat, { surfaceName: 'WOOD PILLAR' });
  addBoxObstacle(2.2, 8.8, 2.2, 5.2, 4.4, 7.2, woodLightMat, { surfaceName: 'WOOD PILLAR' });
  addBoxObstacle(2.4, 8.8, 2.4, -13.5, 4.4, 8.5, woodWarmMat, { surfaceName: 'WOOD PILLAR' });
  addBoxObstacle(2.4, 8.8, 2.4, 13.5, 4.4, -8.5, woodWarmMat, { surfaceName: 'WOOD PILLAR' });

  // 空中積み木アーチ・梁
  addBoxObstacle(12.5, 1.4, 2.8, -9.5, 9.5, -4.5, woodWarmMat, { surfaceName: 'WOOD BRIDGE' });
  addBoxObstacle(12.5, 1.4, 2.8, 9.5, 9.5, 4.5, woodWarmMat, { surfaceName: 'WOOD BRIDGE' });
  addBoxObstacle(2.8, 1.4, 12.0, 0, 11.4, 0, woodLightMat, { surfaceName: 'HIGH BEAM' });

  // 低めの積み木カバー（しゃがみ隠れ用）
  addBoxObstacle(3.6, 1.55, 1.4, -4.5, 0.775, 3.8, woodLightMat, { surfaceName: 'WOOD BLOCK' });
  addBoxObstacle(3.6, 1.55, 1.4, 4.5, 0.775, -3.8, woodLightMat, { surfaceName: 'WOOD BLOCK' });
  addBoxObstacle(1.5, 1.6, 4.2, -14.0, 0.8, -1.5, woodWarmMat, { surfaceName: 'WOOD BLOCK' });
  addBoxObstacle(1.5, 1.6, 4.2, 14.0, 0.8, 1.5, woodWarmMat, { surfaceName: 'WOOD BLOCK' });

  // ===== 5. 積み上げたハードカバー本（階段状・高台プラットフォーム） =====
  function addHardcoverBook(w, h, d, x, y, z, coverHex, stripeHex, label) {
    const coverMat = new THREE.MeshStandardMaterial({
      map: createBookCoverTexture(coverHex, stripeHex, label),
      roughness: 0.62,
      metalness: 0.03,
    });
    const mats = [
      pagesMat, // +x
      coverMat, // -x (背表紙)
      coverMat, // +y (表紙)
      coverMat, // -y
      pagesMat, // +z
      pagesMat, // -z
    ];
    addBoxObstacle(w, h, d, x, y, z, mats, { surfaceName: 'HARDCOVER BOOK' });
  }

  // 北西コーナーの本の階段タワー
  addHardcoverBook(6.8, 1.6, 5.2, -15.5, 0.8, -13.5, '#1d4e89', '#f4d35e', 'ATLAS');
  addHardcoverBook(5.8, 1.5, 4.6, -15.9, 2.35, -13.8, '#8d2b2b', '#ffd166', 'FAIRY TALES');
  addHardcoverBook(4.8, 1.4, 4.0, -16.3, 3.8, -14.1, '#2a6f4e', '#e9c46a', 'DINOSAURS');

  // 南東コーナーの本の階段タワー
  addHardcoverBook(6.8, 1.6, 5.2, 15.5, 0.8, 13.5, '#5a3d8a', '#ffd166', 'SPACE');
  addHardcoverBook(5.8, 1.5, 4.6, 15.9, 2.35, 13.8, '#c8553d', '#fff3b0', 'ROBOTS');
  addHardcoverBook(4.8, 1.4, 4.0, 16.3, 3.8, 14.1, '#264653', '#2a9d8f', 'ORIGAMI');

  // ===== 6. ボードゲームの箱 =====
  function addBoardGameBox(w, h, d, x, y, z, title, bg1, bg2, accent) {
    const topMat = new THREE.MeshStandardMaterial({
      map: createBoardGameTexture(title, bg1, bg2, accent),
      roughness: 0.36,
      metalness: 0.02,
    });
    const sideMat = new THREE.MeshStandardMaterial({ color: bg2, roughness: 0.42 });
    addBoxObstacle(w, h, d, x, y, z, [sideMat, sideMat, topMat, sideMat, sideMat, sideMat], {
      surfaceName: 'GAME BOX',
    });
  }

  // 立掛け／平置きのボードゲーム箱
  addBoardGameBox(6.2, 2.2, 5.0, -13.5, 1.1, 14.5, 'TOY QUEST', '#e63946', '#9b2226', '#ffd166');
  addBoardGameBox(6.2, 2.2, 5.0, 13.5, 1.1, -14.5, 'ASTRO RACE', '#1d3557', '#457b9d', '#ffbe0b');
  // 立てた大型ボードゲーム箱（高い遮蔽壁＋反射壁）
  addBoardGameBox(1.5, 6.4, 6.4, -17.5, 3.2, 2.5, 'BLOCK PARTY', '#f77f00', '#d62828', '#fcbf49');
  addBoardGameBox(1.5, 6.4, 6.4, 17.5, 3.2, -2.5, 'GALAXY LAB', '#3a0ca3', '#4361ee', '#4cc9f0');

  // ===== 7. ルービックキューブ風キューブ =====
  function addRubiksCube(size, x, y, z) {
    const faceColors = ['#e63946', '#ff8c00', '#f8fafc', '#ffd60a', '#16a34a', '#2563eb'];
    const mats = faceColors.map((col) => new THREE.MeshPhysicalMaterial({
      map: createRubiksFaceTexture(col),
      roughness: 0.2,
      clearcoat: 0.85,
      clearcoatRoughness: 0.12,
    }));
    addBoxObstacle(size, size, size, x, y, z, mats, { surfaceName: 'PUZZLE CUBE' });
  }

  addRubiksCube(3.6, -7.2, 1.8, -15.0);
  addRubiksCube(3.6, 7.2, 1.8, 15.0);
  // 棚の上にも配置
  addRubiksCube(2.6, 11.0, 14.88, -hd + 1.9);

  // ===== 8. おもちゃ箱（壁際の大型遮蔽物） =====
  const toyChestMat = makePlasticMat(0xf59e0b, 0.32);
  const toyChestLidMat = makePlasticMat(0x2563eb, 0.28);
  // 南西側おもちゃ箱
  addBoxObstacle(8.2, 4.2, 4.6, -2.5, 2.1, hd - 2.6, toyChestMat, { surfaceName: 'TOY CHEST' });
  addBoxObstacle(8.6, 0.65, 5.0, -2.5, 4.5, hd - 2.6, toyChestLidMat, { surfaceName: 'TOY CHEST LID' });
  // 北東側おもちゃ箱
  addBoxObstacle(8.2, 4.2, 4.6, 2.5, 2.1, -hd + 2.6, toyChestMat, { surfaceName: 'TOY CHEST' });
  addBoxObstacle(8.6, 0.65, 5.0, 2.5, 4.5, -hd + 2.6, toyChestLidMat, { surfaceName: 'TOY CHEST LID' });

  // ===== 9. 斜めに置かれた45度手鏡／プラスチック反射板（バンクショット用） =====
  const mirrorFrameMat = makePlasticMat(0xff5ca8, 0.26);
  const mirrorSpecs = [
    // 四隅付近＆中央サイドに45度反射鏡を配置
    { x: -18.2, y: 3.4, z: -18.2, rotY: Math.PI / 4, w: 5.4, h: 6.2 },
    { x: 18.2, y: 3.4, z: 18.2, rotY: -3 * Math.PI / 4, w: 5.4, h: 6.2 },
    { x: 18.2, y: 3.4, z: -18.2, rotY: -Math.PI / 4, w: 5.4, h: 6.2 },
    { x: -18.2, y: 3.4, z: 18.2, rotY: 3 * Math.PI / 4, w: 5.4, h: 6.2 },
    // 中央サイドの上空斜め反射パネル（天井/床バンク用にも使える）
    { x: -11.5, y: 15.2, z: 0, rotY: Math.PI / 2, rotX: Math.PI / 4, w: 6.5, h: 4.5 },
    { x: 11.5, y: 15.2, z: 0, rotY: -Math.PI / 2, rotX: Math.PI / 4, w: 6.5, h: 4.5 },
  ];

  for (const m of mirrorSpecs) {
    const group = new THREE.Group();
    group.position.set(m.x, m.y, m.z);
    group.rotation.order = 'YXZ';
    group.rotation.y = m.rotY || 0;
    group.rotation.x = m.rotX || 0;

    // プラスチックの枠
    const frame = new THREE.Mesh(new THREE.BoxGeometry(m.w + 0.5, m.h + 0.5, 0.42), mirrorFrameMat);
    frame.castShadow = true;
    frame.receiveShadow = true;
    frame.userData = {
      isArena: true,
      gravityAllowed: false,
      surfaceName: '45° MIRROR',
      isMirror: true,
    };

    // 鏡面（表裏に配置）
    const glass = new THREE.Mesh(new THREE.BoxGeometry(m.w, m.h, 0.48), mirrorMat);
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

    // 45度鏡の衝突用AABB（少し控えめにして周囲を通りやすく）
    const box = new THREE.Box3().setFromObject(frame);
    box.expandByScalar(-0.25);
    colliders.push({ box, label: '45° MIRROR' });

    // NPC探索用反射面
    const nFront = new THREE.Vector3(0, 0, 1).applyEuler(group.rotation).normalize();
    bounceSurfaces.push({
      point: new THREE.Vector3(m.x, m.y, m.z),
      normal: nFront,
      name: '45° MIRROR',
    });
  }

  // 全メッシュのワールド行列を確定
  arenaGroup.updateMatrixWorld(true);

  // スポーン地点（青：北西寄り、赤：南東寄り、いずれも安全な床）
  const spawnPoints = [
    { position: new THREE.Vector3(-12, 0.05, -16), yaw: Math.PI * 0.85, up: new THREE.Vector3(0, 1, 0) },
    { position: new THREE.Vector3(12, 0.05, 16), yaw: -Math.PI * 0.15, up: new THREE.Vector3(0, 1, 0) },
    { position: new THREE.Vector3(-16, 0.05, 11), yaw: Math.PI * 0.35, up: new THREE.Vector3(0, 1, 0) },
    { position: new THREE.Vector3(16, 0.05, -11), yaw: -Math.PI * 0.65, up: new THREE.Vector3(0, 1, 0) },
  ];

  return {
    arenaGroup,
    colliders,
    raycastMeshes,
    bounceSurfaces,
    spawnPoints,
  };
}
