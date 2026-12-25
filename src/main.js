import * as THREE from 'three';
import { buildArena, applyArenaQuality, disposeArena } from './arena.js';
import { PostProcessManager } from './postprocess.js';
import { ArenaPaintManager } from './paint.js';
import { ProjectileManager, computeWeaponShotDirections } from './weapons.js';
import { ActionFigure, FigureEffectsManager } from './character.js';
import { PlayerController } from './player.js';
import { NpcFighter } from './ai.js';
import { PeerNetwork, normalizeRoomCode } from './network.js';
import { HudManager } from './hud.js';
import { sound, AUDIO_VFX_CFG } from './audio.js';
import { detectStandingMaterial } from './physics.js';
import { keybinds, KEYBIND_META } from './keybinds.js';
import { HitStop, JUICE_CFG, prefersReducedMotion } from './juice.js';
import { WeaponPreviewStage, computeWeaponStatBars } from './ui_preview.js';
import {
  PLAYER_CFG,
  TURF_CFG,
  DIFFICULTIES,
  WEAPONS,
  LOADOUT_SIZE,
  DEFAULT_LOADOUT,
  WEAPON_ICON_MAP,
  getWeaponById,
  PASTEL_PALETTE,
  pickDistinctPastelPair,
  getPastelById,
} from './constants.js';

export const MATCH_INTRO_CFG = {
  FLYTHROUGH_DURATION: 2.0,    // ステージ紹介2秒フライスルー（スキップ可）
  FLYTHROUGH_SKIP_GUARD: 0.16, // 開始直後の誤クリック連打スキップ防止（秒）
  VS_DURATION: 1.2,            // VSカード表示時間（秒）
  CAMERA_ZOOM_DURATION: 0.72,  // 俯瞰→自視点カメラ寄せ時間（秒）
  COUNT_STEP_DURATION: 0.60,   // 3・2・1 各カウント時間（秒）
  GO_DISPLAY_DURATION: 0.64,   // GO! 表示時間（秒・表示と同時に操作解禁）

  PRACTICE_FLYTHROUGH_DURATION: 1.5,
  PRACTICE_VS_DURATION: 0.88,
  PRACTICE_ZOOM_DURATION: 0.48,
  PRACTICE_COUNT_STEP: 0.44,
};

const STAGE_SHOWCASE_CFG = {
  dreamland: {
    // タイトル背景：メニューパネルの左右両脇に2体が対称に大きく映るフロント・ジオラマ配置
    titlePPos: [-4.8, 2.21, 5.1],
    titlePYaw: -Math.PI * 0.80,   // 正面(-Z)をカメラ(+Z)寄り中央向きに
    titleEPos: [4.8, 2.21, 5.1],
    titleEYaw: Math.PI * 0.80,
    titleCamCenter: [0, 3.15, 5.1],
    titleCamRadius: 10.7,
    titleCamHeight: 4.85,
    // リザルト画面：画面上半分のど真ん中に2体が正面向きで大きく映る構図
    resultPPos: [-1.55, 2.21, 5.1],
    resultPYaw: -Math.PI * 0.90,
    resultEPos: [1.55, 2.21, 5.1],
    resultEYaw: Math.PI * 0.90,
    resultLook: [0, 2.55, 5.1],
    resultCamBase: [0, 3.48, 9.75],
  },
  toybox: {
    titlePPos: [-3.35, 0.03, 5.5],
    titlePYaw: -Math.PI * 0.80,
    titleEPos: [3.35, 0.03, 5.5],
    titleEYaw: Math.PI * 0.80,
    titleCamCenter: [0, 1.25, 5.5],
    titleCamRadius: 8.2,
    titleCamHeight: 2.95,
    resultPPos: [-1.45, 0.03, 5.5],
    resultPYaw: -Math.PI * 0.90,
    resultEPos: [1.45, 0.03, 5.5],
    resultEYaw: Math.PI * 0.90,
    resultLook: [0, 0.55, 5.5],
    resultCamBase: [0, 1.52, 9.85],
  },
};

// ===== レンダラー＆シーン初期化 =====
const container = document.getElementById('game-container');
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.08, 260);
scene.add(camera);

let arena = buildArena(scene, renderer, 'dreamland');
const postProcess = new PostProcessManager(renderer, scene, camera, {
  initialMode: keybinds.getGraphicsQuality(),
});
applyArenaQuality(arena, postProcess.getPreset());
const arenaPaint = new ArenaPaintManager(scene);
arenaPaint.paintScale = arena.stageCfg.paintScale;
const projectiles = new ProjectileManager(scene);
const figEffects = new FigureEffectsManager(scene);
const hitStop = new HitStop();
const hud = new HudManager();
const net = new PeerNetwork();

const player = new PlayerController(camera, scene, renderer.domElement);
const _tmpMuzzlePos = new THREE.Vector3();
const _tmpGravDown = new THREE.Vector3(0, -1, 0);
const _tmpUpDefault = new THREE.Vector3(0, 1, 0);
const _tmpHitDir = new THREE.Vector3();
const _tmpInDir = new THREE.Vector3();
const _tmpEnemyCenter = new THREE.Vector3();
const _tmpPlayerCenter = new THREE.Vector3();
const _introStartPos = new THREE.Vector3();
const _introEndPos = new THREE.Vector3();
const _introStartQuat = new THREE.Quaternion();
const _introEndQuat = new THREE.Quaternion();
const _introLookTarget = new THREE.Vector3();
const _introBackDir = new THREE.Vector3();
const _introLookMat = new THREE.Matrix4();
const _introRay = new THREE.Raycaster();
const _introRayDir = new THREE.Vector3();
const _flyCamPos = new THREE.Vector3();
const _flyLookPos = new THREE.Vector3();
const _resultLookTarget = new THREE.Vector3();
const _showcaseUp = new THREE.Vector3(0, 1, 0);

/**
 * 2次ベジェ曲線補間（毎フレーム new ゼロ・ステージ紹介フライスルー用）
 */
function evalQuadBezier(p0, p1, p2, t, out) {
  const u = 1 - t;
  const uu = u * u;
  const twoUT = 2 * u * t;
  const tt = t * t;
  out.set(
    uu * p0.x + twoUT * p1.x + tt * p2.x,
    uu * p0.y + twoUT * p1.y + tt * p2.y,
    uu * p0.z + twoUT * p1.z + tt * p2.z
  );
  return out;
}

/**
 * 上下浮遊する雲足場（movingPlatforms）に乗っているキャラを滑らかに追従させる
 */
function applyMovingPlatformCarry(entity, platforms, radius) {
  if (!entity || !entity.alive || !entity.grounded || !platforms || platforms.length === 0) return;
  const onTop = entity.up.y > 0.7;
  const onBottom = entity.up.y < -0.7;
  if (!onTop && !onBottom) return;
  const fx = entity.footPos.x;
  const fy = entity.footPos.y;
  const fz = entity.footPos.z;
  const pad = radius + 0.08;
  for (let i = 0; i < platforms.length; i++) {
    const mp = platforms[i];
    if (Math.abs(mp.deltaY) < 1e-6 || !mp.collider) continue;
    const b = mp.collider.box;
    if (fx + pad > b.min.x && fx - pad < b.max.x && fz + pad > b.min.z && fz - pad < b.max.z) {
      const contactY = onTop ? (mp.prevY + mp.halfH) : (mp.prevY - mp.halfH);
      if (Math.abs(fy - contactY) <= 0.28) {
        entity.footPos.y += mp.deltaY;
        return;
      }
    }
  }
}

// ロードアウト 3D 武器回転プレビュー
const weaponPreview = new WeaponPreviewStage(document.getElementById('loadout-preview-canvas'));

// プレイヤー自身の厳密ヒットボックス用フィギュア（レイヤー1に配置し一人称カメラには非表示）
const playerFigure = new ActionFigure('player', PASTEL_PALETTE[0].hex);
playerFigure.setLayer(1);
scene.add(playerFigure.root);

// 対戦相手（NPC / オンライン相手 / 練習ターゲット）のフィギュア
let enemyFigure = new ActionFigure('enemy', PASTEL_PALETTE[1].hex);
scene.add(enemyFigure.root);
enemyFigure.setVisible(false);

const npc = new NpcFighter(enemyFigure, 'normal');

// ===== ゲーム状態 =====
const state = {
  mode: 'title',            // 'title' | 'npc' | 'online' | 'practice'
  selectedStage: 'dreamland', // 'dreamland' | 'toybox'
  selectedRule: 'turf',     // タイトル画面で選択中のルール: 'kill' | 'turf'
  rule: 'turf',             // 現在の試合ルール: 'kill' | 'turf'
  difficulty: 'normal',
  paused: false,
  matchOver: false,
  playerScore: 0,
  enemyScore: 0,
  turfTimeLeft: TURF_CFG.DURATION,
  playerColor: PASTEL_PALETTE[0],
  enemyColor: PASTEL_PALETTE[1],
  localRole: 'host',        // オンライン時: 'host' | 'guest'
  playerRespawnTimer: 0,
  enemyRespawnTimer: 0,
  practiceEnemyHp: PLAYER_CFG.MAX_HP,
  netSendAccum: 0,
  turfSyncAccum: 0,
  resultTime: 0,
  resultShowcaseActive: false,
};

// ===== 試合開始演出（2秒フライスルー → VSカード → 自視点カメラ寄せ → 3・2・1・GO!） =====
const matchIntro = {
  active: false,
  phase: 'idle', // 'idle' | 'flythrough' | 'vs' | 'zoom' | 'count' | 'go'
  timer: 0,
  flyDur: MATCH_INTRO_CFG.FLYTHROUGH_DURATION,
  vsDur: MATCH_INTRO_CFG.VS_DURATION,
  zoomDur: MATCH_INTRO_CFG.CAMERA_ZOOM_DURATION,
  stepDur: MATCH_INTRO_CFG.COUNT_STEP_DURATION,
  countNum: 3,
  enemyName: 'NPC',
  vsPayload: null,
};

// ===== 試合統計＆ベストショット =====
const matchStats = {
  shotsFired: 0,
  validHits: 0,
  totalHitBounces: 0,
  maxBounceKill: 0,
  headshots: 0,
  zeroBounceBlocks: 0,
  bestShot: null, // { bounces, zone, weaponId, weaponName, damage }
};

function resetMatchStats() {
  matchStats.shotsFired = 0;
  matchStats.validHits = 0;
  matchStats.totalHitBounces = 0;
  matchStats.maxBounceKill = 0;
  matchStats.headshots = 0;
  matchStats.zeroBounceBlocks = 0;
  matchStats.bestShot = null;
}

function recordKillBestShot({ bounces, zone, weaponId, weaponName, damage }) {
  if (bounces > matchStats.maxBounceKill) {
    matchStats.maxBounceKill = bounces;
  }
  const cur = matchStats.bestShot;
  const better =
    !cur ||
    bounces > cur.bounces ||
    (bounces === cur.bounces && zone === 'head' && cur.zone !== 'head') ||
    (bounces === cur.bounces && zone === cur.zone && damage > cur.damage);
  if (better) {
    matchStats.bestShot = {
      bounces,
      zone,
      weaponId: weaponId || player.getWeapon().id,
      weaponName: weaponName || player.getWeapon().name,
      damage: Math.round(damage || 0),
    };
  }
}

function buildResultStatsPayload() {
  const turf = arenaPaint.getTurfStats();
  const accuracyPct = matchStats.shotsFired > 0
    ? Math.min(100, (matchStats.validHits / matchStats.shotsFired) * 100)
    : 0;
  const avgBounces = matchStats.validHits > 0
    ? matchStats.totalHitBounces / matchStats.validHits
    : 0;
  return {
    accuracyPct,
    avgBounces,
    maxBounceKill: matchStats.maxBounceKill,
    headshots: matchStats.headshots,
    turfPct: turf.playerPct || 0,
    zeroBounceBlocks: matchStats.zeroBounceBlocks,
    bestShot: matchStats.bestShot ? { ...matchStats.bestShot } : null,
  };
}

function getShowcaseCfg() {
  return STAGE_SHOWCASE_CFG[arena.stageId] || STAGE_SHOWCASE_CFG.dreamland;
}

/**
 * タイトル画面用：アリーナ中央に2体のパステル人形を並べて待機アニメを再生する
 */
function stageTitleDiorama() {
  const cfg = getShowcaseCfg();
  state.resultShowcaseActive = false;
  // タイトル画面では一人称の手持ちビューモデル・弾道ガイドを確実に非表示
  player.vmRoot.visible = false;
  if (player.bounceGuideLine) player.bounceGuideLine.visible = false;
  if (player.bounceGuideRing) player.bounceGuideRing.visible = false;

  playerFigure.setLayer(0);
  playerFigure.setVisible(true);
  playerFigure.clearPaint();
  playerFigure.playPose(null);
  playerFigure.root.position.set(cfg.titlePPos[0], cfg.titlePPos[1], cfg.titlePPos[2]);
  playerFigure.root.quaternion.setFromAxisAngle(_showcaseUp, cfg.titlePYaw);
  const firstGun = typeof loadoutState !== 'undefined' && loadoutState.selected[0] ? loadoutState.selected[0] : 'ar';
  playerFigure.setWeapon(firstGun);

  enemyFigure.setVisible(true);
  enemyFigure.clearPaint();
  enemyFigure.playPose(null);
  enemyFigure.root.position.set(cfg.titleEPos[0], cfg.titleEPos[1], cfg.titleEPos[2]);
  enemyFigure.root.quaternion.setFromAxisAngle(_showcaseUp, cfg.titleEYaw);
  enemyFigure.setWeapon('disc');
}

/**
 * リザルト画面用：勝者 victory・敗者 defeat ポーズで2体をステージ正面に配置
 */
function stageResultDiorama(playerWon) {
  const cfg = getShowcaseCfg();
  state.resultTime = 0;
  state.resultShowcaseActive = true;

  playerFigure.setLayer(0);
  playerFigure.setVisible(true);
  playerFigure.root.position.set(cfg.resultPPos[0], cfg.resultPPos[1], cfg.resultPPos[2]);
  playerFigure.root.quaternion.setFromAxisAngle(_showcaseUp, cfg.resultPYaw);
  playerFigure.playPose(playerWon ? 'victory' : 'defeat');
  playerFigure.updateAnimation({ dt: 0.016 });

  enemyFigure.setVisible(true);
  enemyFigure.root.position.set(cfg.resultEPos[0], cfg.resultEPos[1], cfg.resultEPos[2]);
  enemyFigure.root.quaternion.setFromAxisAngle(_showcaseUp, cfg.resultEYaw);
  enemyFigure.playPose(playerWon ? 'defeat' : 'victory');
  enemyFigure.updateAnimation({ dt: 0.016 });

  player.vmRoot.visible = false;
  if (player.bounceGuideLine) player.bounceGuideLine.visible = false;
  if (player.bounceGuideRing) player.bounceGuideRing.visible = false;
}

function cancelMatchIntro() {
  matchIntro.active = false;
  matchIntro.phase = 'idle';
  matchIntro.timer = 0;
  matchIntro.vsPayload = null;
  hud.hideIntroOverlay();
  hud.setHudFaded(false);
}

function transitionFlythroughToVs(skipped = false) {
  if (!matchIntro.active || matchIntro.phase !== 'flythrough') return;
  const remainingFly = Math.max(0, matchIntro.flyDur - matchIntro.timer);
  hud.hideIntroFlythrough();
  matchIntro.phase = 'vs';
  matchIntro.timer = 0;
  // オンライン対戦時はスキップしても GO! タイミングが相手とズレないよう残り秒数をVSカードへ補償
  if (skipped && state.mode === 'online' && remainingFly > 0.02) {
    matchIntro.vsDur += remainingFly;
  }
  camera.position.copy(_introStartPos);
  camera.quaternion.copy(_introStartQuat);
  if (matchIntro.vsPayload) {
    hud.showIntroVsCard(matchIntro.vsPayload);
  }
}

function skipMatchFlythrough() {
  if (!matchIntro.active || matchIntro.phase !== 'flythrough') return false;
  if (state.paused || state.matchOver) return false;
  if (matchIntro.timer < MATCH_INTRO_CFG.FLYTHROUGH_SKIP_GUARD) return false;
  sound.playUiClick('toggle');
  transitionFlythroughToVs(true);
  return true;
}

function beginMatchIntro({ enemyName = 'NPC', isPractice = false }) {
  cancelMatchIntro();
  state.resultShowcaseActive = false;
  const reduced = prefersReducedMotion();
  const timeMult = reduced ? 0.65 : 1.0;

  matchIntro.active = true;
  matchIntro.phase = arena.flythrough ? 'flythrough' : 'vs';
  matchIntro.timer = 0;
  matchIntro.flyDur = (isPractice ? MATCH_INTRO_CFG.PRACTICE_FLYTHROUGH_DURATION : MATCH_INTRO_CFG.FLYTHROUGH_DURATION) * (reduced ? 0.5 : 1.0);
  matchIntro.vsDur = (isPractice ? MATCH_INTRO_CFG.PRACTICE_VS_DURATION : MATCH_INTRO_CFG.VS_DURATION) * timeMult;
  matchIntro.zoomDur = (isPractice ? MATCH_INTRO_CFG.PRACTICE_ZOOM_DURATION : MATCH_INTRO_CFG.CAMERA_ZOOM_DURATION) * timeMult;
  matchIntro.stepDur = (isPractice ? MATCH_INTRO_CFG.PRACTICE_COUNT_STEP : MATCH_INTRO_CFG.COUNT_STEP_DURATION) * timeMult;
  matchIntro.countNum = 3;
  matchIntro.enemyName = enemyName;

  // フライスルー・VSカード・ズーム中は戦闘HUDを隠して見栄えをクリーンにし、カウントダウン開始時にフェードイン
  hud.setHudFaded(true);

  // カウントダウン中は移動・射撃不可（GO! の瞬間に解禁）
  player.enabled = false;
  player.setScoping(false);
  player.vmRoot.visible = false;
  if (player.bounceGuideLine) player.bounceGuideLine.visible = false;
  if (player.bounceGuideRing) player.bounceGuideRing.visible = false;

  // ゴールとなる自視点のカメラ位置＆姿勢を取得
  player.syncCamera(1.0, 0);
  _introEndPos.copy(camera.position);
  _introEndQuat.copy(camera.quaternion);

  // 俯瞰スタート位置（プレイヤーの背後上空からアリーナ方向を見下ろし、障害物レイキャストで貫通を完全防止）
  _introBackDir.set(0, 0, 1).applyQuaternion(_introEndQuat).normalize();
  const backDist = arena.stageId === 'dreamland' ? 9.5 : 5.6;
  const liftY = arena.stageId === 'dreamland' ? 6.4 : 4.8;
  const halfW = arena.stageCfg.width * 0.5 - 2.4;
  const halfD = arena.stageCfg.depth * 0.5 - 2.4;
  _introStartPos.copy(_introEndPos)
    .addScaledVector(_introBackDir, backDist)
    .addScaledVector(_showcaseUp, liftY);
  _introStartPos.x = THREE.MathUtils.clamp(_introStartPos.x, -halfW, halfW);
  _introStartPos.z = THREE.MathUtils.clamp(_introStartPos.z, -halfD, halfD);
  _introStartPos.y = Math.min(arena.stageCfg.height - 2.2, _introStartPos.y);

  // 自視点 → 俯瞰スタート位置への視線上に障害物（本・積み木・壁）があれば手前に安全クランプ
  _introRayDir.copy(_introStartPos).sub(_introEndPos);
  const rayDist = _introRayDir.length();
  if (rayDist > 0.5 && arena.raycastMeshes && arena.raycastMeshes.length > 0) {
    _introRayDir.divideScalar(rayDist);
    _introRay.set(_introEndPos, _introRayDir);
    _introRay.near = 0.2;
    _introRay.far = rayDist;
    const hits = _introRay.intersectObjects(arena.raycastMeshes, false);
    if (hits.length > 0) {
      const safeDist = Math.max(1.2, hits[0].distance - 1.1);
      _introStartPos.copy(_introEndPos).addScaledVector(_introRayDir, safeDist);
    }
  }

  _introLookTarget.copy(_introEndPos).addScaledVector(_introBackDir, -6.0);
  _introLookTarget.y = Math.max(1.2, _introEndPos.y - 0.35);
  _introLookMat.lookAt(_introStartPos, _introLookTarget, _showcaseUp);
  _introStartQuat.setFromRotationMatrix(_introLookMat);

  const ruleText = state.rule === 'turf'
    ? `TURF WAR // ${TURF_CFG.DURATION}s`
    : `KILL BATTLE // FIRST TO ${PLAYER_CFG.WIN_SCORE}`;
  matchIntro.vsPayload = {
    stageName: arena.stageCfg.name,
    ruleText: isPractice ? `PRACTICE // ${arena.stageCfg.name}` : ruleText,
    playerName: state.mode === 'online' ? (state.localRole === 'host' ? 'HOST (YOU)' : 'GUEST (YOU)') : 'YOU',
    playerCol: state.playerColor,
    enemyName,
    enemyCol: state.enemyColor,
  };

  if (matchIntro.phase === 'flythrough' && arena.flythrough) {
    camera.position.copy(arena.flythrough.p0);
    camera.lookAt(arena.flythrough.l0);
    hud.showIntroFlythrough({
      stageName: arena.stageCfg.name,
      subText: isPractice ? 'PRACTICE // STAGE TOUR' : ruleText,
      isOnline: state.mode === 'online',
    });
  } else {
    camera.position.copy(_introStartPos);
    camera.quaternion.copy(_introStartQuat);
    hud.showIntroVsCard(matchIntro.vsPayload);
  }
}

function updateMatchIntro(dt) {
  if (!matchIntro.active) return;
  matchIntro.timer += dt;

  if (matchIntro.phase === 'flythrough') {
    const ft = arena.flythrough;
    const p = Math.min(1, matchIntro.timer / Math.max(0.01, matchIntro.flyDur));
    // 滑らかなシネマティックイージング（easeInOutSine）でステージ全景をなめる
    const ease = prefersReducedMotion()
      ? p * 0.45 + 0.25
      : 0.5 - 0.5 * Math.cos(p * Math.PI);
    if (ft) {
      evalQuadBezier(ft.p0, ft.p1, ft.p2, ease, _flyCamPos);
      evalQuadBezier(ft.l0, ft.l1, ft.l2, ease, _flyLookPos);
      camera.position.copy(_flyCamPos);
      camera.lookAt(_flyLookPos);
    }
    hud.setIntroFlythroughProgress(p);

    if (p >= 1) {
      transitionFlythroughToVs(false);
    }
  } else if (matchIntro.phase === 'vs') {
    // VS カード表示中：俯瞰アングルでゆっくり横パン
    const p = Math.min(1, matchIntro.timer / Math.max(0.01, matchIntro.vsDur));
    camera.position.copy(_introStartPos);
    camera.position.y += Math.sin(p * Math.PI) * 0.35;
    camera.quaternion.copy(_introStartQuat);

    if (matchIntro.timer >= matchIntro.vsDur) {
      matchIntro.phase = 'zoom';
      matchIntro.timer = 0;
      hud.hideIntroVsCard();
    }
  } else if (matchIntro.phase === 'zoom') {
    // 自視点へカメラを滑らかに寄せる（easeOutCubic）
    const p = Math.min(1, matchIntro.timer / Math.max(0.01, matchIntro.zoomDur));
    const ease = 1 - Math.pow(1 - p, 3);
    camera.position.lerpVectors(_introStartPos, _introEndPos, ease);
    camera.quaternion.slerpQuaternions(_introStartQuat, _introEndQuat, ease);

    if (p >= 1) {
      matchIntro.phase = 'count';
      matchIntro.timer = 0;
      matchIntro.countNum = 3;
      player.vmRoot.visible = true;
      hud.setHudFaded(false);
      camera.position.copy(_introEndPos);
      camera.quaternion.copy(_introEndQuat);
      hud.showIntroCountdown('3', false);
      sound.playCountdownTick(3);
    }
  } else if (matchIntro.phase === 'count') {
    // 3 → 2 → 1 カウント中（カメラは自視点で固定・移動/射撃不可）
    camera.position.copy(_introEndPos);
    camera.quaternion.copy(_introEndQuat);

    if (matchIntro.timer >= matchIntro.stepDur) {
      matchIntro.timer -= matchIntro.stepDur;
      matchIntro.countNum -= 1;
      if (matchIntro.countNum >= 1) {
        hud.showIntroCountdown(String(matchIntro.countNum), false);
        sound.playCountdownTick(matchIntro.countNum);
      } else {
        // GO! 画面一瞬明るく＋戦闘解禁！
        matchIntro.phase = 'go';
        matchIntro.timer = 0;
        player.enabled = true;
        player.vmRoot.visible = true;
        hud.showIntroCountdown('GO!', true);
        sound.playCountdownTick(0);
        sound.setBgmState({ mode: 'battle', intensity: computeBattleBgmIntensity(), paused: false, restartBeat: true });
      }
    }
  } else if (matchIntro.phase === 'go') {
    if (matchIntro.timer >= MATCH_INTRO_CFG.GO_DISPLAY_DURATION) {
      matchIntro.active = false;
      matchIntro.phase = 'idle';
      hud.hideIntroOverlay();
    }
  }
}

// オンライン相手の滑らか補間状態
const remote = {
  targetPos: new THREE.Vector3(12, 0.05, 16),
  targetQuat: new THREE.Quaternion(),
  up: new THREE.Vector3(0, 1, 0),
  velF: 0,
  velR: 0,
  crouch: false,
  pitch: 0,
  grounded: true,
  dodge: 0,
  dodgeX: 0,
  dodgeZ: 0,
  stepTimer: 0.12,
  weaponId: 'ar',
  hp: PLAYER_CFG.MAX_HP,
  alive: true,
  hasData: false,
};

function computeBattleBgmIntensity() {
  if (state.mode === 'practice') return 0.32;
  if (state.rule === 'turf') {
    const progress = 1 - Math.max(0, state.turfTimeLeft) / Math.max(1, TURF_CFG.DURATION);
    return THREE.MathUtils.clamp(0.22 + progress * 0.92, 0.22, 1.0);
  }
  const topScore = Math.max(state.playerScore, state.enemyScore);
  const denom = Math.max(1, PLAYER_CFG.WIN_SCORE - 1);
  return THREE.MathUtils.clamp(0.24 + (topScore / denom) * 0.76, 0.24, 1.0);
}

function switchStage(stageId) {
  const nextId = stageId === 'toybox' ? 'toybox' : 'dreamland';
  state.selectedStage = nextId;
  document.querySelectorAll('.btn-stage').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-stage') === nextId);
  });
  if (arena.stageId === nextId) return;
  // 浮遊雲足場にぶら下がったペイントメッシュを先に安全撤去してからステージGPUリソースを解放
  arenaPaint.clear();
  projectiles.clearAll();
  figEffects.clearAll();
  scene.remove(arena.arenaGroup);
  disposeArena(arena);
  arena = buildArena(scene, renderer, nextId);
  applyArenaQuality(arena, postProcess.getPreset());
  arenaPaint.paintScale = arena.stageCfg.paintScale;
  if (state.mode === 'title') {
    stageTitleDiorama();
  }
  if (window.__TOYBOX__) window.__TOYBOX__.arena = arena;
}

function applyMatchColors(playerCol, enemyCol) {
  state.playerColor = playerCol;
  state.enemyColor = enemyCol;
  playerFigure.setBodyColor(playerCol.hex);
  enemyFigure.setBodyColor(enemyCol.hex);
  player.setInkColor(playerCol.hex);
  hud.setTeamColors(playerCol, enemyCol);
}

function rebuildEnemyFigure(colorHex) {
  scene.remove(enemyFigure.root);
  enemyFigure = new ActionFigure('enemy', colorHex);
  scene.add(enemyFigure.root);
  npc.figure = enemyFigure;
}

function getSafeSpawn(forEnemy = false) {
  const pts = arena.spawnPoints;
  if (state.mode === 'online') {
    const idx = forEnemy ? (state.localRole === 'host' ? 1 : 0) : (state.localRole === 'host' ? 0 : 1);
    return pts[idx];
  }
  const otherPos = forEnemy ? player.footPos : npc.footPos;
  let best = pts[forEnemy ? 1 : 0];
  let bestDist = -1;
  for (const sp of pts) {
    const d = sp.position.distanceTo(otherPos);
    if (d > bestDist) {
      bestDist = d;
      best = sp;
    }
  }
  return best;
}

function syncPlayerFigure(dt) {
  if (player._justJumped) {
    player._justJumped = false;
    playerFigure.triggerJump();
  }
  playerFigure.root.position.copy(player.footPos);
  playerFigure.root.quaternion.copy(player.getBodyQuaternion());
  playerFigure.setWeapon(player.getWeapon().id);
  playerFigure.updateAnimation({
    velF: player.localVelF,
    velR: player.localVelR,
    upSpeed: player.velocity.dot(player.up),
    crouchTarget: player.crouching,
    pitch: player.pitch,
    grounded: player.grounded,
    dodgeAmount: player.dodgeTimer > 0 ? Math.min(1, player.dodgeTimer / 0.24) : 0,
    dodgeDirX: player.dodgeDirX,
    dodgeDirZ: player.dodgeDirZ,
    dt,
  });
  playerFigure.root.updateMatrixWorld(true);
}

function setSelectedRule(rule) {
  state.selectedRule = rule === 'turf' ? 'turf' : 'kill';
  document.querySelectorAll('.btn-rule').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-rule') === state.selectedRule);
  });
  const homePill = document.getElementById('home-rule-pill');
  const onlineBadge = document.getElementById('online-rule-badge');
  if (state.selectedRule === 'turf') {
    if (homePill) homePill.textContent = '90秒で多く塗った方が勝利！';
    if (onlineBadge) onlineBadge.textContent = 'ナワバリバトル（90秒）';
  } else {
    if (homePill) homePill.textContent = '先に 5 キルで勝利';
    if (onlineBadge) onlineBadge.textContent = '5キル対戦';
  }
}

// ===== 試合前 3武器ロードアウト選択管理 =====
const LOADOUT_STORAGE_KEY = 'ricochet_toybox_loadout_v1';

function loadSavedLoadout() {
  try {
    const raw = localStorage.getItem(LOADOUT_STORAGE_KEY);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        const valid = [...new Set(arr.filter((id) => WEAPONS.some((w) => w.id === id)))].slice(0, LOADOUT_SIZE);
        if (valid.length === LOADOUT_SIZE) return valid;
      }
    }
  } catch {
    // ignore storage errors
  }
  return [...DEFAULT_LOADOUT];
}

function saveLoadout(ids) {
  try {
    localStorage.setItem(LOADOUT_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // ignore storage errors
  }
}

const loadoutState = {
  active: false,
  selected: loadSavedLoadout(),
  focusedWeaponId: 'ar',
  lastSnappedSlot: -1,
  mode: 'npc',       // 'npc' | 'practice' | 'online'
  diff: 'normal',
  role: 'host',
  roomCode: '',
  onlineConfig: null,
  localReady: false,
  remoteReady: false,
};

const loadoutTrayWrapEl = document.getElementById('loadout-tray-wrap');
const loadoutTrayEl = document.getElementById('loadout-tray');
const loadoutGridEl = document.getElementById('loadout-grid');
const loadoutCountBadgeEl = document.getElementById('loadout-count-badge');
const loadoutModePillEl = document.getElementById('loadout-mode-pill');
const loadoutOppStatusEl = document.getElementById('loadout-opp-status');
const loadoutStatusNoteEl = document.getElementById('loadout-status-note');
const btnLoadoutStart = document.getElementById('btn-loadout-start');
const loSpecNameEl = document.getElementById('lo-spec-name');
const loSpecAbilityEl = document.getElementById('lo-spec-ability');
const loSpecDescEl = document.getElementById('lo-spec-desc');
const loStatBars = {
  damage:   { bar: document.getElementById('lo-stat-damage-bar'),   val: document.getElementById('lo-stat-damage-val') },
  fireRate: { bar: document.getElementById('lo-stat-firerate-bar'), val: document.getElementById('lo-stat-firerate-val') },
  bounces:  { bar: document.getElementById('lo-stat-bounces-bar'),  val: document.getElementById('lo-stat-bounces-val') },
  mobility: { bar: document.getElementById('lo-stat-mobility-bar'), val: document.getElementById('lo-stat-mobility-val') },
};

function updateLoadoutShowcase(weaponId, animatePop = true) {
  const w = getWeaponById(weaponId);
  loadoutState.focusedWeaponId = w.id;
  if (loSpecNameEl) loSpecNameEl.textContent = w.name;
  if (loSpecAbilityEl) loSpecAbilityEl.textContent = w.abilityName;
  if (loSpecDescEl) loSpecDescEl.textContent = w.abilityDesc;

  const stats = computeWeaponStatBars(w);
  for (const key of Object.keys(loStatBars)) {
    const entry = loStatBars[key];
    const s = stats[key];
    if (entry.bar && s) entry.bar.style.width = `${s.pct}%`;
    if (entry.val && s) entry.val.textContent = s.label;
  }

  weaponPreview.setInkColor(state.playerColor.hex);
  weaponPreview.setWeapon(w.id, animatePop);

  if (loadoutGridEl) {
    loadoutGridEl.querySelectorAll('.lo-card').forEach((card) => {
      card.classList.toggle('is-focused', card.getAttribute('data-weapon-id') === w.id);
    });
  }
}

function applySelectedLoadoutToGame() {
  const chosen = loadoutState.selected.length === LOADOUT_SIZE
    ? [...loadoutState.selected]
    : [...DEFAULT_LOADOUT];
  saveLoadout(chosen);
  player.setLoadout(chosen);
  hud.setLoadout(chosen);
}

function renderLoadoutUI() {
  const count = loadoutState.selected.length;
  const isOnline = loadoutState.mode === 'online';
  const locked = isOnline && loadoutState.localReady;

  if (loadoutModePillEl) {
    if (loadoutState.mode === 'npc') {
      const ruleTag = state.selectedRule === 'turf' ? 'TURF' : '5KILL';
      loadoutModePillEl.textContent = `VS NPC // ${loadoutState.diff.toUpperCase()} (${ruleTag})`;
    } else if (loadoutState.mode === 'practice') {
      loadoutModePillEl.textContent = state.selectedRule === 'turf' ? 'TURF PRACTICE' : 'FREE PRACTICE';
    } else {
      const ruleTag = (loadoutState.onlineConfig?.rule || state.selectedRule) === 'turf' ? 'TURF' : '5KILL';
      loadoutModePillEl.textContent = `ONLINE 1V1 // ${loadoutState.roomCode} (${ruleTag})`;
    }
  }

  if (loadoutOppStatusEl) {
    loadoutOppStatusEl.classList.toggle('hidden', !isOnline);
    loadoutOppStatusEl.classList.toggle('is-ready', loadoutState.remoteReady);
    loadoutOppStatusEl.textContent = loadoutState.remoteReady ? '相手：READY!' : '相手：武器選択中…';
  }

  if (loadoutCountBadgeEl) {
    loadoutCountBadgeEl.textContent = `${count} / ${LOADOUT_SIZE} 選択済み`;
    loadoutCountBadgeEl.classList.toggle('incomplete', count < LOADOUT_SIZE);
  }

  // 上部 3スロットトレイ描画
  if (loadoutTrayEl) {
    loadoutTrayEl.innerHTML = '';
    for (let i = 0; i < LOADOUT_SIZE; i++) {
      const wId = loadoutState.selected[i];
      const pill = document.createElement('div');
      if (wId) {
        const w = getWeaponById(wId);
        pill.className = `lo-slot-pill${loadoutState.lastSnappedSlot === i ? ' just-snapped' : ''}`;
        pill.title = locked ? '準備完了済み' : 'クリックで外す';
        pill.innerHTML = `
          <span class="lo-slot-num">${i + 1}</span>
          <svg class="lo-slot-svg" viewBox="0 0 124 64" aria-hidden="true">
            <use href="${WEAPON_ICON_MAP[w.id] || '#toy-gun-ar'}"></use>
          </svg>
          <span class="lo-slot-name">${w.shortName}</span>
        `;
        pill.addEventListener('pointerenter', () => {
          updateLoadoutShowcase(w.id, true);
        });
        if (!locked) {
          pill.addEventListener('click', () => {
            loadoutState.selected.splice(i, 1);
            loadoutState.lastSnappedSlot = -1;
            sound.playUiClick('back');
            renderLoadoutUI();
          });
        }
      } else {
        pill.className = 'lo-slot-pill empty';
        pill.textContent = `SLOT ${i + 1}（空き）`;
      }
      loadoutTrayEl.appendChild(pill);
    }
  }

  // 全8種トイガンカード描画
  if (loadoutGridEl) {
    loadoutGridEl.innerHTML = '';
    const isFull = count >= LOADOUT_SIZE;
    for (const w of WEAPONS) {
      const slotPos = loadoutState.selected.indexOf(w.id);
      const isSelected = slotPos !== -1;
      const isFocused = loadoutState.focusedWeaponId === w.id;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `lo-card${isSelected ? ' selected' : ''}${isFull ? ' is-full' : ''}${isFocused ? ' is-focused' : ''}`;
      card.setAttribute('data-weapon-id', w.id);
      card.setAttribute('data-no-generic-click-sfx', '1');
      card.innerHTML = `
        <div class="lo-card-top">
          <span class="lo-bounce-tag">MAX ${w.maxBounces}</span>
          ${isSelected ? `<span class="lo-slot-badge">SLOT ${slotPos + 1}</span>` : ''}
        </div>
        <div class="lo-blister">
          <svg class="lo-gun-svg" viewBox="0 0 124 64" aria-hidden="true">
            <use href="${WEAPON_ICON_MAP[w.id] || '#toy-gun-ar'}"></use>
          </svg>
        </div>
        <span class="lo-name">${w.name}</span>
        <span class="lo-ability">${w.abilityName}</span>
        <span class="lo-desc">${w.abilityDesc}</span>
      `;
      card.addEventListener('pointerenter', () => {
        updateLoadoutShowcase(w.id, true);
      });
      card.addEventListener('focus', () => {
        updateLoadoutShowcase(w.id, true);
      });
      card.addEventListener('click', () => {
        updateLoadoutShowcase(w.id, true);
        if (locked) return;
        const idx = loadoutState.selected.indexOf(w.id);
        let snappedSlot = -1;
        if (idx !== -1) {
          loadoutState.selected.splice(idx, 1);
          sound.playUiClick('back');
        } else if (loadoutState.selected.length < LOADOUT_SIZE) {
          loadoutState.selected.push(w.id);
          snappedSlot = loadoutState.selected.length - 1;
          const nowComplete = loadoutState.selected.length === LOADOUT_SIZE;
          sound.playLoadoutSnap(snappedSlot, nowComplete);
          if (nowComplete && loadoutTrayWrapEl) {
            hud._triggerClassOnce(loadoutTrayWrapEl, 'just-complete', 580);
          }
        } else {
          // 3本満タン時に別の武器を押したら SLOT 3 とスマート入れ替え
          loadoutState.selected[LOADOUT_SIZE - 1] = w.id;
          snappedSlot = LOADOUT_SIZE - 1;
          sound.playLoadoutSnap(snappedSlot, true);
          if (loadoutTrayWrapEl) {
            hud._triggerClassOnce(loadoutTrayWrapEl, 'just-complete', 580);
          }
        }
        loadoutState.lastSnappedSlot = snappedSlot;
        renderLoadoutUI();
      });
      loadoutGridEl.appendChild(card);
    }
  }
  loadoutState.lastSnappedSlot = -1;

  if (btnLoadoutStart) {
    const canGo = count === LOADOUT_SIZE;
    btnLoadoutStart.disabled = !canGo;
    if (!canGo) {
      btnLoadoutStart.textContent = `あと ${LOADOUT_SIZE - count} 本選んでください`;
    } else if (isOnline) {
      btnLoadoutStart.textContent = loadoutState.localReady
        ? '相手の準備を待機中…（クリックで選び直す）'
        : '準備完了！（READY）';
    } else {
      btnLoadoutStart.textContent = 'この3本でバトル開始！';
    }
  }

  if (loadoutStatusNoteEl) {
    if (isOnline) {
      if (loadoutState.localReady && !loadoutState.remoteReady) {
        loadoutStatusNoteEl.innerHTML = 'あなたの準備は完了しました！<strong>相手の武器選択完了を待っています…</strong>';
      } else if (loadoutState.remoteReady && !loadoutState.localReady) {
        loadoutStatusNoteEl.innerHTML = '<strong>相手の準備が完了しています！</strong> 3本選んで「準備完了！」を押すと試合が始まります。';
      } else {
        loadoutStatusNoteEl.innerHTML = 'マッチング完了！全8種から持ち込む<strong>3本</strong>を選んで「準備完了！」を押してください（満タン時に別武器を押すとSLOT 3と入替）。';
      }
    } else {
      loadoutStatusNoteEl.innerHTML = '全8種から試合に持ち込む<strong>3本</strong>を選んでください（満タン時に別武器を押すとSLOT 3と入替）。';
    }
  }
}

function openLoadoutSelect({ mode, diff = 'normal', role = 'host', roomCode = '', config = null }) {
  sound.ensure();
  cancelMatchIntro();
  state.mode = 'title';
  state.paused = false;
  state.matchOver = false;
  player.enabled = false;
  player.setScoping(false);
  player.resetJuice();
  player.exitPointerLock();
  hitStop.reset();
  hud.clearCombatVfx();
  hud.clearKillFeed();
  hud.resetCooldownTrackers();
  sound.resetLowHpAudio();
  postProcess.resetEffects();
  arena.resetLife?.();
  hud.setScope(false);
  hud.setResumeHint(false);
  stageTitleDiorama();

  loadoutState.active = true;
  loadoutState.mode = mode;
  loadoutState.diff = diff;
  loadoutState.role = role;
  loadoutState.roomCode = roomCode;
  loadoutState.onlineConfig = config;
  loadoutState.localReady = false;
  loadoutState.remoteReady = false;
  loadoutState.lastSnappedSlot = -1;
  if (loadoutState.selected.length !== LOADOUT_SIZE) {
    loadoutState.selected = loadSavedLoadout();
  }
  loadoutState.focusedWeaponId = loadoutState.selected[0] || 'ar';

  renderLoadoutUI();
  hud.showScreen('loadout');
  // 画面遷移のレイアウト確定後に3D回転プレビューを起動（即座＆遷移後の二重同期）
  const activatePreview = () => {
    if (!loadoutState.active) return;
    weaponPreview.setActive(true);
    updateLoadoutShowcase(loadoutState.focusedWeaponId, false);
  };
  requestAnimationFrame(activatePreview);
  setTimeout(activatePreview, 200);
}

function launchPendingMatch() {
  if (!loadoutState.active) return;
  loadoutState.active = false;
  weaponPreview.setActive(false);
  applySelectedLoadoutToGame();

  if (loadoutState.mode === 'npc') {
    startNpcMatch(loadoutState.diff);
  } else if (loadoutState.mode === 'practice') {
    startPracticeMode();
  } else if (loadoutState.mode === 'online') {
    startOnlineMatch(loadoutState.role, loadoutState.roomCode, loadoutState.onlineConfig);
  }
}

// ===== マッチ開始・リマッチ =====
function startNpcMatch(diffKey) {
  sound.ensure();
  cancelMatchIntro();
  resetMatchStats();
  net.disconnect();
  state.mode = 'npc';
  state.rule = state.selectedRule;
  state.difficulty = diffKey;
  state.paused = false;
  state.matchOver = false;
  state.playerScore = 0;
  state.enemyScore = 0;
  state.turfTimeLeft = TURF_CFG.DURATION;
  state.playerRespawnTimer = 0;
  state.enemyRespawnTimer = 0;

  const [pCol, eCol] = pickDistinctPastelPair();
  rebuildEnemyFigure(eCol.hex);
  applyMatchColors(pCol, eCol);
  playerFigure.setLayer(1);
  playerFigure.clearPaint();
  arenaPaint.clear();

  npc.setDifficulty(diffKey);
  npc.setGameRule(state.rule);

  projectiles.clearAll();
  figEffects.clearAll();
  hitStop.reset();
  hud.clearCombatVfx();
  hud.clearKillFeed();
  hud.resetCooldownTrackers();
  sound.resetLowHpAudio();
  postProcess.resetEffects();
  arena.resetLife?.();
  player.reset(arena.spawnPoints[0]);
  playerFigure.playPose(null);
  playerFigure.triggerSpawn();
  npc.reset(arena.spawnPoints[1]);
  figEffects.spawnSpawnRing(player.footPos, player.up, state.playerColor.hex);
  figEffects.spawnSpawnRing(npc.footPos, npc.up, state.enemyColor.hex);
  sound.playSpawnPop(0);
  syncPlayerFigure(0.016);

  hud.showScreen('playing');
  hud.setRuleDisplay(state.rule);
  hud.setModeInfo(
    state.rule === 'turf' ? `TURF // ${diffKey.toUpperCase()}` : DIFFICULTIES[diffKey].label,
    'NPC'
  );
  hud.setScores(0, 0);
  hud.setTurfProgress(state.turfTimeLeft, 50, 50, true);
  hud.setHp(player.hp);
  hud.setWeapon(player.weaponIndex);
  hud.setGravity(player.up, 0, PLAYER_CFG.GRAVITY_COOLDOWN, false);
  hud.setDodge(0, 1.4, false);
  hud.setResumeHint(false);
  beginMatchIntro({ enemyName: `NPC (${diffKey.toUpperCase()})`, isPractice: false });
  player.requestPointerLock();
}

function startPracticeMode() {
  sound.ensure();
  cancelMatchIntro();
  resetMatchStats();
  net.disconnect();
  state.mode = 'practice';
  state.rule = state.selectedRule;
  state.paused = false;
  state.matchOver = false;
  state.playerScore = 0;
  state.enemyScore = 0;
  state.turfTimeLeft = TURF_CFG.DURATION;
  state.practiceEnemyHp = PLAYER_CFG.MAX_HP;

  const [pCol, eCol] = pickDistinctPastelPair();
  rebuildEnemyFigure(eCol.hex);
  applyMatchColors(pCol, eCol);
  playerFigure.setLayer(1);
  playerFigure.clearPaint();
  arenaPaint.clear();
  enemyFigure.setVisible(true);
  const ps = arena.practiceSetup;
  enemyFigure.root.position.copy(ps.dummyPos);
  enemyFigure.root.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), ps.dummyYaw);

  projectiles.clearAll();
  figEffects.clearAll();
  hitStop.reset();
  hud.clearCombatVfx();
  hud.clearKillFeed();
  hud.resetCooldownTrackers();
  sound.resetLowHpAudio();
  postProcess.resetEffects();
  arena.resetLife?.();
  player.reset(ps.playerSpawn);
  playerFigure.playPose(null);
  playerFigure.triggerSpawn();
  enemyFigure.playPose(null);
  enemyFigure.triggerSpawn();
  figEffects.spawnSpawnRing(player.footPos, player.up, state.playerColor.hex);
  figEffects.spawnSpawnRing(enemyFigure.root.position, new THREE.Vector3(0, 1, 0), state.enemyColor.hex);
  sound.playSpawnPop(0);
  syncPlayerFigure(0.016);

  hud.showScreen('playing');
  hud.setRuleDisplay(state.rule);
  hud.setModeInfo(state.rule === 'turf' ? 'TURF PRACTICE' : 'PRACTICE', 'DUMMY');
  hud.setScores(0, 0);
  hud.setTurfProgress(state.turfTimeLeft, 50, 50, true);
  hud.setHp(player.hp);
  hud.setWeapon(player.weaponIndex);
  hud.setGravity(player.up, 0, PLAYER_CFG.GRAVITY_COOLDOWN, false);
  hud.setDodge(0, 1.4, false);
  hud.setResumeHint(false);
  beginMatchIntro({ enemyName: 'DUMMY', isPractice: true });
  player.requestPointerLock();
}

function startOnlineMatch(role, roomCode, config = null) {
  sound.ensure();
  cancelMatchIntro();
  resetMatchStats();
  state.mode = 'online';
  state.localRole = role;
  state.paused = false;
  state.matchOver = false;
  state.playerScore = 0;
  state.enemyScore = 0;
  state.turfTimeLeft = TURF_CFG.DURATION;
  state.playerRespawnTimer = 0;
  state.enemyRespawnTimer = 0;
  state.turfSyncAccum = 0;

  let pCol;
  let eCol;
  if (config) {
    if (config.stageId) switchStage(config.stageId);
    state.rule = config.rule === 'turf' ? 'turf' : 'kill';
    const hostCol = getPastelById(config.hostColorId);
    const guestCol = getPastelById(config.guestColorId);
    pCol = role === 'host' ? hostCol : guestCol;
    eCol = role === 'host' ? guestCol : hostCol;
  } else {
    state.rule = state.selectedRule;
    const [c1, c2] = pickDistinctPastelPair();
    pCol = c1;
    eCol = c2;
  }

  rebuildEnemyFigure(eCol.hex);
  applyMatchColors(pCol, eCol);
  playerFigure.setLayer(1);
  playerFigure.clearPaint();
  arenaPaint.clear();
  enemyFigure.setVisible(true);

  const mySpawn = arena.spawnPoints[role === 'host' ? 0 : 1];
  const oppSpawn = arena.spawnPoints[role === 'host' ? 1 : 0];

  projectiles.clearAll();
  figEffects.clearAll();
  hitStop.reset();
  hud.clearCombatVfx();
  hud.clearKillFeed();
  hud.resetCooldownTrackers();
  sound.resetLowHpAudio();
  postProcess.resetEffects();
  arena.resetLife?.();
  player.reset(mySpawn);
  playerFigure.playPose(null);
  playerFigure.triggerSpawn();
  syncPlayerFigure(0.016);

  remote.targetPos.copy(oppSpawn.position);
  remote.targetQuat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), oppSpawn.yaw);
  remote.up.set(0, 1, 0);
  remote.hp = PLAYER_CFG.MAX_HP;
  remote.alive = true;
  remote.hasData = false;
  remote.stepTimer = 0.12;
  enemyFigure.root.position.copy(remote.targetPos);
  enemyFigure.root.quaternion.copy(remote.targetQuat);
  enemyFigure.playPose(null);
  enemyFigure.triggerSpawn();
  figEffects.spawnSpawnRing(player.footPos, player.up, state.playerColor.hex);
  figEffects.spawnSpawnRing(remote.targetPos, remote.up, state.enemyColor.hex);
  sound.playSpawnPop(0);

  const oppName = role === 'host' ? 'GUEST' : 'HOST';
  hud.showScreen('playing');
  hud.setRuleDisplay(state.rule);
  hud.setModeInfo(
    state.rule === 'turf' ? `TURF // ${roomCode}` : `1V1 // ${roomCode}`,
    oppName
  );
  hud.setScores(0, 0);
  hud.setTurfProgress(state.turfTimeLeft, 50, 50, true);
  hud.setHp(player.hp);
  hud.setWeapon(player.weaponIndex);
  hud.setGravity(player.up, 0, PLAYER_CFG.GRAVITY_COOLDOWN, false);
  hud.setDodge(0, 1.4, false);
  hud.setResumeHint(false);
  beginMatchIntro({ enemyName: oppName, isPractice: false });
  player.requestPointerLock();
}

function returnToTitle() {
  net.disconnect();
  cancelMatchIntro();
  loadoutState.active = false;
  loadoutState.localReady = false;
  loadoutState.remoteReady = false;
  weaponPreview.setActive(false);
  state.mode = 'title';
  state.paused = false;
  state.matchOver = false;
  player.enabled = false;
  player.setScoping(false);
  player.resetJuice();
  player.exitPointerLock();
  hitStop.reset();
  projectiles.clearAll();
  figEffects.clearAll();
  arenaPaint.clear();
  hud.clearCombatVfx();
  hud.clearKillFeed();
  hud.resetCooldownTrackers();
  sound.resetLowHpAudio();
  postProcess.resetEffects();
  arena.resetLife?.();
  hud.setScope(false);
  hud.setResumeHint(false);
  stageTitleDiorama();
  hud.showScreen('home');
}

function triggerMatchEnd(playerWon, detail, customScoreText = null) {
  cancelMatchIntro();
  state.matchOver = true;
  player.enabled = false;
  player.setScoping(false);
  player.resetJuice();
  player.exitPointerLock();
  hitStop.reset();
  hud.clearCombatVfx();
  sound.resetLowHpAudio();
  postProcess.resetEffects();
  arena.resetLife?.();
  stageResultDiorama(playerWon);
  hud.setScope(false);
  hud.setResumeHint(false);
  sound.playResultFanfare(playerWon);
  hud.showResult(playerWon, state.playerScore, state.enemyScore, detail, buildResultStatsPayload());
  if (customScoreText && hud.resultScore) {
    hud.resultScore.textContent = customScoreText;
  }
}

function finishTurfMatch() {
  if (state.matchOver) return;
  const stats = arenaPaint.getTurfStats();
  const won = stats.playerCells >= stats.enemyCells;
  hud.showKillBanner('FINISH! TIME UP!', '#ffe873');
  const scoreLabel = `${stats.playerPct.toFixed(1)}% - ${stats.enemyPct.toFixed(1)}%`;
  const detail = won
    ? `ナワバリバトル勝利！ あなたの塗りエリア: ${stats.playerCells} pt / 相手: ${stats.enemyCells} pt（キル ${state.playerScore}-${state.enemyScore}）`
    : `ナワバリバトル敗北… あなたの塗りエリア: ${stats.playerCells} pt / 相手: ${stats.enemyCells} pt（キル ${state.playerScore}-${state.enemyScore}）`;

  state.matchOver = true;
  hitStop.reset();
  setTimeout(() => {
    if (state.mode !== 'title') {
      triggerMatchEnd(won, detail, scoreLabel);
    }
  }, 1100);
}

// ===== キル＆ダメージ処理 =====
function getEnemyDisplayName() {
  if (state.mode === 'online') return state.localRole === 'host' ? 'GUEST' : 'HOST';
  if (state.mode === 'practice') return 'DUMMY';
  return 'NPC';
}

function handlePlayerKilled(bounces, zone, weaponName = '', weaponId = 'ar') {
  if (!player.alive) return;
  player.alive = false;
  player.hp = 0;
  player.setScoping(false);
  hud.setScope(false);
  hud.setHp(0);
  hud.setLowHpState(0, false, false);
  sound.resetLowHpAudio();
  hud.flashDamage();
  postProcess.triggerDamagePulse(1.25);
  player.addTrauma(JUICE_CFG.TRAUMA.KILLED);
  sound.playShatter(null, true);
  figEffects.spawnShatter(playerFigure, player.up.clone().negate());

  if (state.mode === 'npc' || state.mode === 'online') {
    state.enemyScore += 1;
    hud.setScores(state.playerScore, state.enemyScore);
    hud.pushKillFeed({
      killerName: getEnemyDisplayName(),
      killerColorCss: state.enemyColor.css,
      victimName: 'YOU',
      victimColorCss: state.playerColor.css,
      weaponId: weaponId || 'ar',
      bounces,
      zone,
    });
    hud.showKillBanner({
      title: 'SPLATTED!',
      bounces,
      zone,
      weaponName,
      isVictim: true,
      color: state.enemyColor.css,
    });

    if (state.rule === 'kill' && state.enemyScore >= PLAYER_CFG.WIN_SCORE) {
      setTimeout(() => {
        if ((state.mode === 'npc' || state.mode === 'online') && !state.matchOver) {
          triggerMatchEnd(
            false,
            state.mode === 'npc'
              ? `難易度 ${state.difficulty.toUpperCase()} のNPCに敗北しました。`
              : 'オンライン1v1で敗北しました。リマッチに挑戦しよう！'
          );
        }
      }, 1300);
    } else {
      state.playerRespawnTimer = 2.1;
    }
  }
}

function handleEnemyKilled(bounces, zone, weaponName = '', weaponId = 'ar', damage = 0) {
  recordKillBestShot({ bounces, zone, weaponId, weaponName, damage });
  sound.playShatter(enemyFigure.root.position, false);
  sound.playKillConfirm(bounces, zone === 'head');
  player.addTrauma(JUICE_CFG.TRAUMA.KILL);
  hitStop.trigger(JUICE_CFG.HITSTOP.KILL_MS);
  hud.triggerKillSaturationBoost();
  const downVec = state.mode === 'npc' ? npc.up.clone().negate() : remote.up.clone().negate();
  figEffects.spawnShatter(enemyFigure, downVec);
  enemyFigure.setVisible(false);

  hud.pushKillFeed({
    killerName: 'YOU',
    killerColorCss: state.playerColor.css,
    victimName: getEnemyDisplayName(),
    victimColorCss: state.enemyColor.css,
    weaponId: weaponId || player.getWeapon().id,
    bounces,
    zone,
  });
  hud.showKillBanner({
    title: zone === 'head' ? 'HEADSHOT SPLAT!' : bounces >= 2 ? 'BANK SHOT SPLAT!' : 'SPLAT!',
    bounces,
    zone,
    weaponName,
    isVictim: false,
    color: state.playerColor.css,
  });

  if (state.mode === 'npc') {
    npc.alive = false;
    state.playerScore += 1;
    hud.setScores(state.playerScore, state.enemyScore);
    if (state.rule === 'kill' && state.playerScore >= PLAYER_CFG.WIN_SCORE) {
      setTimeout(() => {
        if (state.mode === 'npc' && !state.matchOver) {
          triggerMatchEnd(true, `難易度 ${state.difficulty.toUpperCase()} のNPCに勝利しました！`);
        }
      }, 1300);
    } else {
      state.enemyRespawnTimer = 2.1;
    }
  } else if (state.mode === 'practice') {
    state.playerScore += 1;
    hud.setScores(state.playerScore, 0);
    state.enemyRespawnTimer = 2.0;
  } else if (state.mode === 'online') {
    remote.alive = false;
    state.playerScore += 1;
    hud.setScores(state.playerScore, state.enemyScore);
    if (state.rule === 'kill' && state.playerScore >= PLAYER_CFG.WIN_SCORE) {
      setTimeout(() => {
        if (state.mode === 'online' && !state.matchOver) {
          triggerMatchEnd(true, 'オンライン1v1に勝利しました！');
        }
      }, 1300);
    }
  }
}

// ===== プレイヤーイベント接続 =====
player.setCallbacks({
  onShoot: ({ shots, origin, dir, weaponId }) => {
    hud.pulseCrosshair();
    const list = shots && shots.length > 0 ? shots : [{ origin, dir }];
    matchStats.shotsFired += list.length;
    // マズルフラッシュ（1トリガーにつき1回・ビューモデル銃口位置）
    player.getMuzzleWorldPosition(_tmpMuzzlePos);
    projectiles.spawnMuzzleFlash({
      position: _tmpMuzzlePos,
      dir: list[0].dir,
      weaponId,
      inkColor: state.playerColor.hex,
      isFirstPerson: true,
    });
    for (const s of list) {
      projectiles.spawnShot({
        origin: s.origin,
        dir: s.dir,
        weaponId,
        ownerId: 'player',
        inkColor: state.playerColor.hex,
        isLocalAuthoritative: true,
      });
    }
    if (state.mode === 'online' && net.connected) {
      net.send({
        type: 'shoot',
        shots: list.map((s) => ({
          origin: [s.origin.x, s.origin.y, s.origin.z],
          dir: [s.dir.x, s.dir.y, s.dir.z],
        })),
        origin: [list[0].origin.x, list[0].origin.y, list[0].origin.z],
        dir: [list[0].dir.x, list[0].dir.y, list[0].dir.z],
        weaponId,
        inkColor: state.playerColor.hex,
      });
    }
  },
  onGravity: (newUp) => {
    hud.flashGravity();
    playerFigure.triggerGravityFlip(
      Math.abs(player.localVelR) > Math.abs(player.localVelF) ? 'side' : 'front',
      player.localVelR >= 0 ? 1 : -1
    );
    if (state.mode === 'online' && net.connected) {
      net.send({
        type: 'gravity',
        pos: [player.footPos.x, player.footPos.y, player.footPos.z],
        up: [newUp.x, newUp.y, newUp.z],
      });
    }
  },
  onDodge: (footPos, upVec) => {
    figEffects.spawnMagnetLanding(footPos, upVec);
    projectiles.spawnPaintSplash(
      footPos.clone().addScaledVector(upVec, 0.15),
      upVec,
      state.playerColor.hex,
      10,
      4.6,
      _tmpGravDown.copy(upVec).negate()
    );
  },
  onLand: (footPos, upVec) => {
    figEffects.spawnMagnetLanding(footPos, upVec);
  },
  onWeaponChange: (idx) => {
    hud.setWeapon(idx);
  },
  onPointerLockChange: (locked) => {
    if (state.mode === 'title' || state.matchOver) return;
    if (!locked && !state.paused) {
      hud.setResumeHint(!(matchIntro.active && matchIntro.phase !== 'go'));
    } else if (locked) {
      state.paused = false;
      hud.showScreen('playing');
      hud.setResumeHint(false);
    }
  },
});

// ===== PeerJS ネットワーク受信ハンドラ =====
net.onStatus = (msg, isErr) => {
  hud.setOnlineStatus(msg, isErr);
};

net.onHostReady = (code) => {
  hud.setHostCode(code);
  document.getElementById('btn-copy-link')?.classList.remove('hidden');
};

net.onConnected = (role, code) => {
  state.localRole = role;
  if (role === 'host') {
    const [hostCol, guestCol] = pickDistinctPastelPair();
    const cfg = {
      stageId: state.selectedStage,
      rule: state.selectedRule,
      hostColorId: hostCol.id,
      guestColorId: guestCol.id,
    };
    net.send({ type: 'matchLobby', ...cfg });
    openLoadoutSelect({ mode: 'online', role: 'host', roomCode: code, config: cfg });
  } else {
    // ゲスト：マッチング成立と同時に武器選択画面へ遷移（直後に届く matchLobby でルール等を同期）
    openLoadoutSelect({ mode: 'online', role: 'guest', roomCode: code, config: null });
  }
};

net.onDisconnected = () => {
  if (loadoutState.active && loadoutState.mode === 'online') {
    loadoutState.active = false;
    weaponPreview.setActive(false);
    stageTitleDiorama();
    hud.showScreen('home');
    return;
  }
  if (state.mode === 'online') {
    hud.showKillBanner('OPPONENT DISCONNECTED', '#ff9eb5');
    setTimeout(() => {
      if (state.mode === 'online') returnToTitle();
    }, 1800);
  }
};

net.onMessage = (msg) => {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'matchLobby') {
    if (loadoutState.active && loadoutState.mode === 'online') {
      loadoutState.onlineConfig = msg;
      renderLoadoutUI();
    } else {
      openLoadoutSelect({ mode: 'online', role: state.localRole, roomCode: net.roomCode, config: msg });
    }
  } else if (msg.type === 'loadoutReady') {
    if (!loadoutState.active || loadoutState.mode !== 'online') return;
    loadoutState.remoteReady = Boolean(msg.ready);
    renderLoadoutUI();
    if (loadoutState.localReady && loadoutState.remoteReady) {
      if (loadoutState.role === 'host') {
        net.send({ type: 'battleGo' });
      }
      launchPendingMatch();
    }
  } else if (msg.type === 'battleGo') {
    if (loadoutState.active && loadoutState.mode === 'online') {
      launchPendingMatch();
    }
  } else if (msg.type === 'matchStart') {
    applySelectedLoadoutToGame();
    startOnlineMatch(state.localRole, net.roomCode, msg);
  } else if (msg.type === 'turfSync') {
    if (state.rule === 'turf' && typeof msg.timeLeft === 'number') {
      state.turfTimeLeft = msg.timeLeft;
    }
  } else if (msg.type === 'state') {
    remote.targetPos.set(msg.pos[0], msg.pos[1], msg.pos[2]);
    remote.targetQuat.set(msg.quat[0], msg.quat[1], msg.quat[2], msg.quat[3]);
    remote.up.set(msg.up[0], msg.up[1], msg.up[2]);
    remote.crouch = Boolean(msg.crouch);
    remote.velF = msg.velF || 0;
    remote.velR = msg.velR || 0;
    remote.pitch = msg.pitch || 0;
    remote.grounded = msg.grounded !== false;
    const prevRemoteDodge = remote.dodge;
    remote.dodge = msg.dodge || 0;
    remote.dodgeX = msg.dodgeX || 0;
    remote.dodgeZ = msg.dodgeZ || 0;
    if (remote.hasData && prevRemoteDodge <= 0.1 && remote.dodge > 0.25) {
      sound.playDodge(0, enemyFigure.root.position);
    }
    remote.hp = msg.hp ?? PLAYER_CFG.MAX_HP;
    if (msg.weaponId && msg.weaponId !== remote.weaponId) {
      remote.weaponId = msg.weaponId;
      enemyFigure.setWeapon(msg.weaponId);
    }
    if (msg.alive && !remote.alive) {
      remote.alive = true;
      remote.stepTimer = 0.12;
      enemyFigure.clearPaint();
      enemyFigure.setVisible(true);
      enemyFigure.root.position.copy(remote.targetPos);
      enemyFigure.root.quaternion.copy(remote.targetQuat);
      enemyFigure.triggerSpawn();
      figEffects.spawnSpawnRing(remote.targetPos, remote.up, state.enemyColor.hex);
      sound.playSpawnPop(remote.targetPos.distanceTo(camera.position), remote.targetPos);
    }
    if (!remote.hasData) {
      remote.hasData = true;
      enemyFigure.root.position.copy(remote.targetPos);
      enemyFigure.root.quaternion.copy(remote.targetQuat);
    }
  } else if (msg.type === 'shoot') {
    const rawList = Array.isArray(msg.shots) && msg.shots.length > 0
      ? msg.shots
      : [{ origin: msg.origin, dir: msg.dir }];
    const firstOrigin = new THREE.Vector3(rawList[0].origin[0], rawList[0].origin[1], rawList[0].origin[2]);
    const firstDir = new THREE.Vector3(rawList[0].dir[0], rawList[0].dir[1], rawList[0].dir[2]);
    const dist = firstOrigin.distanceTo(camera.position);
    const inkCol = typeof msg.inkColor === 'number' ? msg.inkColor : state.enemyColor.hex;
    sound.playShoot(msg.weaponId, dist, firstOrigin);
    enemyFigure.triggerRecoil(0.24);
    projectiles.spawnMuzzleFlash({
      position: firstOrigin,
      dir: firstDir,
      weaponId: msg.weaponId,
      inkColor: inkCol,
      isFirstPerson: false,
    });
    for (const s of rawList) {
      const origin = new THREE.Vector3(s.origin[0], s.origin[1], s.origin[2]);
      const dir = new THREE.Vector3(s.dir[0], s.dir[1], s.dir[2]);
      projectiles.spawnShot({
        origin,
        dir,
        weaponId: msg.weaponId,
        ownerId: 'enemy',
        inkColor: inkCol,
        isLocalAuthoritative: false,
      });
    }
  } else if (msg.type === 'hit') {
    if (!player.alive || state.matchOver) return;
    if (msg.bounces === 0) {
      sound.playPlasticDeflect(0);
      playerFigure.triggerHitReaction({ zone: msg.zone, bounces: 0 });
      return;
    }
    const hitDirWorld = msg.inDir
      ? _tmpInDir.set(msg.inDir[0], msg.inDir[1], msg.inDir[2]).normalize()
      : msg.normal
        ? _tmpInDir.set(-msg.normal[0], -msg.normal[1], -msg.normal[2]).normalize()
        : null;
    playerFigure.triggerHitReaction({ zone: msg.zone, hitDirWorld, bounces: msg.bounces });
    if (msg.point && msg.normal) {
      playerFigure.applyPaintSplat({
        hitMesh: null,
        point: new THREE.Vector3(msg.point[0], msg.point[1], msg.point[2]),
        normal: new THREE.Vector3(msg.normal[0], msg.normal[1], msg.normal[2]),
        colorHex: typeof msg.paintColor === 'number' ? msg.paintColor : state.enemyColor.hex,
      });
    }
    sound.playPaintSplat(0);
    player.hp = Math.max(0, player.hp - msg.damage);
    hud.setHp(player.hp);
    hud.flashDamage();
    postProcess.triggerDamagePulse(msg.zone === 'head' ? 1.15 : 0.82);
    if (hitDirWorld) {
      hud.showDamageDirection({
        incomingDirWorld: hitDirWorld,
        colorCss: state.enemyColor.css,
        isHead: msg.zone === 'head',
      });
    }
    player.addTrauma(JUICE_CFG.TRAUMA.DAMAGED);
    sound.playHit(msg.zone === 'head', msg.bounces);
    if (player.hp <= 0) {
      handlePlayerKilled(msg.bounces, msg.zone, msg.weaponName || '', msg.weaponId || remote.weaponId || 'ar');
    }
  } else if (msg.type === 'gravity') {
    const p = new THREE.Vector3(msg.pos[0], msg.pos[1], msg.pos[2]);
    const u = new THREE.Vector3(msg.up[0], msg.up[1], msg.up[2]);
    figEffects.spawnMagnetLanding(p, u);
    enemyFigure.triggerGravityFlip(
      Math.abs(remote.velR) > Math.abs(remote.velF) ? 'side' : 'front',
      remote.velR >= 0 ? 1 : -1
    );
    sound.playGravityShift(p);
  } else if (msg.type === 'rematch') {
    openLoadoutSelect({
      mode: 'online',
      role: state.localRole,
      roomCode: net.roomCode,
      config: msg.config || null,
    });
  }
};

// ===== UI ボタンイベント =====
document.querySelectorAll('.btn-stage').forEach((btn) => {
  btn.addEventListener('click', () => {
    switchStage(btn.getAttribute('data-stage') || 'dreamland');
  });
});

document.querySelectorAll('.btn-rule').forEach((btn) => {
  btn.addEventListener('click', () => {
    setSelectedRule(btn.getAttribute('data-rule') || 'kill');
  });
});

document.querySelectorAll('.btn-diff').forEach((btn) => {
  btn.addEventListener('click', () => {
    const diff = btn.getAttribute('data-diff') || 'normal';
    openLoadoutSelect({ mode: 'npc', diff });
  });
});

document.getElementById('btn-practice')?.addEventListener('click', () => {
  openLoadoutSelect({ mode: 'practice' });
});

// ロードアウト選択画面ボタン
document.getElementById('btn-loadout-random')?.addEventListener('click', () => {
  if (loadoutState.mode === 'online' && loadoutState.localReady) return;
  const ids = WEAPONS.map((w) => w.id);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  loadoutState.selected = ids.slice(0, LOADOUT_SIZE);
  loadoutState.lastSnappedSlot = LOADOUT_SIZE - 1;
  sound.playLoadoutSnap(2, true);
  if (loadoutTrayWrapEl) hud._triggerClassOnce(loadoutTrayWrapEl, 'just-complete', 580);
  renderLoadoutUI();
  updateLoadoutShowcase(loadoutState.selected[0], true);
});

document.getElementById('btn-loadout-back')?.addEventListener('click', () => {
  if (loadoutState.mode === 'online') {
    net.disconnect();
  }
  loadoutState.active = false;
  loadoutState.localReady = false;
  loadoutState.remoteReady = false;
  weaponPreview.setActive(false);
  stageTitleDiorama();
  hud.showScreen('home');
});

btnLoadoutStart?.addEventListener('click', () => {
  if (loadoutState.selected.length !== LOADOUT_SIZE) return;
  if (loadoutState.mode === 'online') {
    loadoutState.localReady = !loadoutState.localReady;
    net.send({ type: 'loadoutReady', ready: loadoutState.localReady });
    renderLoadoutUI();
    if (loadoutState.localReady && loadoutState.remoteReady) {
      if (loadoutState.role === 'host') {
        net.send({ type: 'battleGo' });
      }
      launchPendingMatch();
    }
  } else {
    launchPendingMatch();
  }
});

document.getElementById('btn-open-online')?.addEventListener('click', () => {
  sound.ensure();
  hud.setHostCode(null);
  document.getElementById('btn-copy-link')?.classList.add('hidden');
  hud.setOnlineStatus('部屋を作成するか、相手の部屋コードを入力して参加してください。', false);
  hud.showScreen('online');
});

document.getElementById('btn-online-back')?.addEventListener('click', () => {
  net.disconnect();
  document.getElementById('btn-copy-link')?.classList.add('hidden');
  hud.showScreen('home');
});

document.getElementById('btn-host-room')?.addEventListener('click', () => {
  hud.setHostCode(null);
  document.getElementById('btn-copy-link')?.classList.add('hidden');
  net.hostRoom();
});

document.getElementById('btn-copy-code')?.addEventListener('click', () => {
  const code = net.roomCode;
  if (code && navigator.clipboard) {
    navigator.clipboard.writeText(code).then(() => {
      hud.setOnlineStatus(`部屋コード ${code} をコピーしました！相手に共有してください。`, false);
    }).catch(() => {});
  }
});

document.getElementById('btn-copy-link')?.addEventListener('click', () => {
  const code = net.roomCode;
  if (!code) return;
  const url = `${window.location.origin}${window.location.pathname}?room=${code}`;
  if (navigator.clipboard) {
    navigator.clipboard.writeText(url).then(() => {
      hud.setOnlineStatus('招待URLをコピーしました！（※別PCで開くには GitHub Pages または LAN IP のURLを使用してください）', false);
    }).catch(() => {});
  }
});

hud.joinCodeInput?.addEventListener('input', () => {
  const cleaned = normalizeRoomCode(hud.joinCodeInput.value).slice(0, 6);
  if (hud.joinCodeInput.value !== cleaned) {
    hud.joinCodeInput.value = cleaned;
  }
});

document.getElementById('btn-join-room')?.addEventListener('click', () => {
  const code = normalizeRoomCode(hud.joinCodeInput.value);
  hud.joinCodeInput.value = code.slice(0, 6);
  net.joinRoom(code);
});

hud.joinCodeInput?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const code = normalizeRoomCode(hud.joinCodeInput.value);
    hud.joinCodeInput.value = code.slice(0, 6);
    net.joinRoom(code);
  }
});

// URLに ?room=XXXXXX がある場合はオンラインロビーを自動で開いてコードを入力
(() => {
  const params = new URLSearchParams(window.location.search);
  const invitedRoom = normalizeRoomCode(params.get('room') || '').slice(0, 6);
  if (invitedRoom.length >= 4 && hud.joinCodeInput) {
    hud.joinCodeInput.value = invitedRoom;
    hud.setOnlineStatus(`招待コード ${invitedRoom} を読み込みました。「参加」を押して対戦開始！`, false);
    hud.showScreen('online');
  }
})();

document.getElementById('btn-resume-game')?.addEventListener('click', () => {
  state.paused = false;
  hud.showScreen('playing');
  hud.setResumeHint(false);
  player.requestPointerLock();
});

function doRematch() {
  if (state.mode === 'npc') {
    openLoadoutSelect({ mode: 'npc', diff: state.difficulty });
  } else if (state.mode === 'practice') {
    openLoadoutSelect({ mode: 'practice' });
  } else if (state.mode === 'online' && net.connected) {
    const [hostCol, guestCol] = pickDistinctPastelPair();
    const cfg = {
      stageId: state.selectedStage,
      rule: state.rule,
      hostColorId: hostCol.id,
      guestColorId: guestCol.id,
    };
    net.send({ type: 'rematch', config: cfg });
    openLoadoutSelect({ mode: 'online', role: state.localRole, roomCode: net.roomCode, config: cfg });
  } else {
    returnToTitle();
  }
}

document.getElementById('btn-restart-match')?.addEventListener('click', doRematch);
document.getElementById('btn-result-rematch')?.addEventListener('click', doRematch);
document.getElementById('btn-back-title')?.addEventListener('click', returnToTitle);
document.getElementById('btn-result-title')?.addEventListener('click', returnToTitle);

// ===== キー配置カスタマイズUI =====
let settingsReturnScreen = 'home';
let rebindingAction = null;
const keybindListEl = document.getElementById('keybind-list');
const keybindHintEl = document.getElementById('keybind-hint');
const sensSliderEl = document.getElementById('sens-slider');
const sensValueEl = document.getElementById('sens-value');
const adsSensSliderEl = document.getElementById('ads-sens-slider');
const adsSensValueEl = document.getElementById('ads-sens-value');
const shakeSliderEl = document.getElementById('shake-slider');
const shakeValueEl = document.getElementById('shake-value');
const hudScaleSliderEl = document.getElementById('hud-scale-slider');
const hudScaleValueEl = document.getElementById('hud-scale-value');
const bgmVolSliderEl = document.getElementById('bgm-vol-slider');
const bgmVolValueEl = document.getElementById('bgm-vol-value');
const sfxVolSliderEl = document.getElementById('sfx-vol-slider');
const sfxVolValueEl = document.getElementById('sfx-vol-value');
const uiVolSliderEl = document.getElementById('ui-vol-slider');
const uiVolValueEl = document.getElementById('ui-vol-value');
const qualityStatusBadgeEl = document.getElementById('quality-status-badge');
const qualityButtons = Array.from(document.querySelectorAll('.btn-quality'));

function refreshQualityUiDisplay() {
  const mode = keybinds.getGraphicsQuality();
  for (const btn of qualityButtons) {
    btn.classList.toggle('active', btn.getAttribute('data-quality') === mode);
  }
  if (qualityStatusBadgeEl) {
    qualityStatusBadgeEl.textContent = postProcess.getStatusSummary();
  }
}

function syncQualityUI() {
  postProcess.setQualityMode(keybinds.getGraphicsQuality());
  refreshQualityUiDisplay();
}

postProcess.onQualityApplied = (_effQuality, preset) => {
  applyArenaQuality(arena, preset);
  refreshQualityUiDisplay();
};

for (const btn of qualityButtons) {
  btn.addEventListener('click', () => {
    const q = btn.getAttribute('data-quality') || 'auto';
    keybinds.setGraphicsQuality(q);
  });
}

function syncSensitivityUI() {
  const s = keybinds.getSensitivity();
  const ads = keybinds.getAdsSensitivity();
  const shakePct = Math.round(keybinds.getCameraShake() * 100);
  const hudScale = keybinds.getHudScale();
  const hudPct = Math.round(hudScale * 100);
  const bgmVol = keybinds.getBgmVolume();
  const sfxVol = keybinds.getSfxVolume();
  const uiVol = keybinds.getUiVolume();
  const bgmPct = Math.round(bgmVol * 100);
  const sfxPct = Math.round(sfxVol * 100);
  const uiPct = Math.round(uiVol * 100);

  if (sensSliderEl) sensSliderEl.value = String(s);
  if (sensValueEl) sensValueEl.textContent = s.toFixed(2);
  if (adsSensSliderEl) adsSensSliderEl.value = String(ads);
  if (adsSensValueEl) adsSensValueEl.textContent = `${ads.toFixed(2)}x`;
  if (shakeSliderEl) shakeSliderEl.value = String(shakePct);
  if (shakeValueEl) shakeValueEl.textContent = `${shakePct}%`;
  if (hudScaleSliderEl) hudScaleSliderEl.value = String(hudPct);
  if (hudScaleValueEl) hudScaleValueEl.textContent = `${hudPct}%`;
  if (bgmVolSliderEl) bgmVolSliderEl.value = String(bgmPct);
  if (bgmVolValueEl) bgmVolValueEl.textContent = `${bgmPct}%`;
  if (sfxVolSliderEl) sfxVolSliderEl.value = String(sfxPct);
  if (sfxVolValueEl) sfxVolValueEl.textContent = `${sfxPct}%`;
  if (uiVolSliderEl) uiVolSliderEl.value = String(uiPct);
  if (uiVolValueEl) uiVolValueEl.textContent = `${uiPct}%`;

  hud.setHudScale(hudScale);
  sound.setVolumes({ bgm: bgmVol, sfx: sfxVol, ui: uiVol });
  syncQualityUI();
}

sensSliderEl?.addEventListener('input', () => {
  keybinds.setSensitivity(parseFloat(sensSliderEl.value));
});

adsSensSliderEl?.addEventListener('input', () => {
  keybinds.setAdsSensitivity(parseFloat(adsSensSliderEl.value));
});

shakeSliderEl?.addEventListener('input', () => {
  const pct = parseFloat(shakeSliderEl.value);
  keybinds.setCameraShake(Number.isFinite(pct) ? pct / 100 : 1.0);
});

hudScaleSliderEl?.addEventListener('input', () => {
  const pct = parseFloat(hudScaleSliderEl.value);
  keybinds.setHudScale(Number.isFinite(pct) ? pct / 100 : 1.0);
});

bgmVolSliderEl?.addEventListener('input', () => {
  sound.ensure();
  const pct = parseFloat(bgmVolSliderEl.value);
  keybinds.setBgmVolume(Number.isFinite(pct) ? pct / 100 : 0.65);
});

sfxVolSliderEl?.addEventListener('input', () => {
  sound.ensure();
  const pct = parseFloat(sfxVolSliderEl.value);
  keybinds.setSfxVolume(Number.isFinite(pct) ? pct / 100 : 0.85);
});
sfxVolSliderEl?.addEventListener('change', () => {
  sound.playBounce(1, 0);
});

uiVolSliderEl?.addEventListener('input', () => {
  sound.ensure();
  const pct = parseFloat(uiVolSliderEl.value);
  keybinds.setUiVolume(Number.isFinite(pct) ? pct / 100 : 0.8);
});
uiVolSliderEl?.addEventListener('change', () => {
  sound.playUiClick('confirm');
});

// 初回ユーザー操作で Web Audio を自動解禁し、タイトル画面からおもちゃ箱BGMを滑らかに開始
const _unlockAudioOnce = () => {
  sound.ensure();
};
window.addEventListener('pointerdown', _unlockAudioOnce, { once: true, passive: true });
window.addEventListener('keydown', _unlockAudioOnce, { once: true, passive: true });

// メニュー共通：ホバー音＆クリック音（イベント委任で全ボタンを統一）
const menuOverlayEl = document.getElementById('menu-overlay');
let _lastHoveredBtn = null;
menuOverlayEl?.addEventListener('pointerover', (e) => {
  const target = e.target.closest('button:not(:disabled), .lo-slot-pill:not(.empty)');
  if (!target || target === _lastHoveredBtn) return;
  _lastHoveredBtn = target;
  sound.playUiHover();
});
menuOverlayEl?.addEventListener('pointerout', (e) => {
  if (_lastHoveredBtn && !e.relatedTarget?.closest?.('button, .lo-slot-pill')) {
    _lastHoveredBtn = null;
  }
});
menuOverlayEl?.addEventListener('click', (e) => {
  const btn = e.target.closest('button:not(:disabled)');
  if (!btn || btn.hasAttribute('data-no-generic-click-sfx')) return;
  const id = btn.id || '';
  if (id.includes('back') || id.includes('title') || id.includes('reset')) {
    sound.playUiClick('back');
  } else if (
    btn.classList.contains('btn-stage') ||
    btn.classList.contains('btn-rule') ||
    btn.classList.contains('btn-quality') ||
    id === 'btn-loadout-random'
  ) {
    sound.playUiClick('toggle');
  } else {
    sound.playUiClick('confirm');
  }
}, true);

function renderKeybindList() {
  if (!keybindListEl) return;
  keybindListEl.innerHTML = '';
  for (const item of KEYBIND_META) {
    const row = document.createElement('div');
    row.className = 'kb-row';

    const col = document.createElement('div');
    col.className = 'kb-label-col';
    col.innerHTML = `<span class="kb-group">${item.group}</span><span class="kb-name">${item.label}</span>`;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-ghost btn-bind';
    btn.dataset.action = item.action;
    if (rebindingAction === item.action) {
      btn.classList.add('listening');
      btn.textContent = 'キーを入力…';
    } else {
      btn.textContent = keybinds.getLabel(item.action);
    }

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      rebindingAction = item.action;
      if (keybindHintEl) {
        keybindHintEl.textContent = `「${item.label}」に割り当てるキー（またはマウスボタン）を押してください。ESC でキャンセルします。`;
      }
      renderKeybindList();
    });

    row.append(col, btn);
    keybindListEl.appendChild(row);
  }
}

function openSettings(fromScreen) {
  settingsReturnScreen = fromScreen;
  rebindingAction = null;
  if (keybindHintEl) {
    keybindHintEl.textContent = '変更したいボタンをクリックしてから、割り当てたいキー（またはマウスボタン）を押してください。重複キーは自動で入れ替わります。';
  }
  renderKeybindList();
  syncSensitivityUI();
  hud.showScreen('settings');
}

document.getElementById('btn-open-settings')?.addEventListener('click', () => openSettings('home'));
document.getElementById('btn-pause-settings')?.addEventListener('click', () => openSettings('pause'));
document.getElementById('btn-settings-back')?.addEventListener('click', () => {
  rebindingAction = null;
  hud.showScreen(settingsReturnScreen);
});
document.getElementById('btn-reset-keybinds')?.addEventListener('click', () => {
  rebindingAction = null;
  keybinds.resetDefaults();
  if (keybindHintEl) keybindHintEl.textContent = '初期のキー配置にリセットしました！';
});

// キー＆マウスボタンのキャプチャ（リバインド待機中のみ）
window.addEventListener('keydown', (e) => {
  if (!rebindingAction) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.code === 'Escape') {
    rebindingAction = null;
    if (keybindHintEl) keybindHintEl.textContent = '変更をキャンセルしました。';
    renderKeybindList();
    return;
  }
  const target = rebindingAction;
  rebindingAction = null;
  keybinds.set(target, e.code);
  if (keybindHintEl) keybindHintEl.textContent = `キー配置を保存しました！（${keybinds.getLabel(target)}）`;
}, true);

window.addEventListener('mousedown', (e) => {
  if (!rebindingAction) return;
  if (e.button === 0) return; // 左クリックは射撃・UI操作専用
  e.preventDefault();
  e.stopImmediatePropagation();
  const target = rebindingAction;
  rebindingAction = null;
  keybinds.set(target, `Mouse${e.button}`);
  if (keybindHintEl) keybindHintEl.textContent = `マウスボタンを保存しました！（${keybinds.getLabel(target)}）`;
}, true);

keybinds.onChange(() => {
  hud.refreshKeybindLabels(keybinds);
  renderKeybindList();
  syncSensitivityUI();
});
hud.refreshKeybindLabels(keybinds);
syncSensitivityUI();

// ポーズ切替・フライスルースキップ・テスト射撃ショートカット
window.addEventListener('keydown', (e) => {
  if (rebindingAction) return;
  if (state.mode === 'title' || state.matchOver) return;
  if (matchIntro.active && matchIntro.phase === 'flythrough' && !state.paused) {
    if (e.code === 'Space' || e.code === 'Enter') {
      if (skipMatchFlythrough()) {
        e.preventDefault();
        return;
      }
    }
  }
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (!state.paused) {
      state.paused = true;
      hitStop.reset();
      hud.setLowHpState(player.hp, player.alive, false);
      sound.resetLowHpAudio();
      player.setScoping(false);
      player.exitPointerLock();
      hud.setScope(false);
      hud.setResumeHint(false);
      hud.showScreen('pause');
    } else if (e.code === 'KeyP') {
      state.paused = false;
      hud.showScreen('playing');
      player.requestPointerLock();
    }
  }
  if (e.code === 'KeyF' && !state.paused && !matchIntro.active && player.alive && !player.isLocked) {
    const baseDir = new THREE.Vector3();
    camera.getWorldDirection(baseDir);
    const wCfg = player.getWeapon();
    const dirs = computeWeaponShotDirections(baseDir, player.visualUp, wCfg, 1.0);
    matchStats.shotsFired += dirs.length;
    player.applyWeaponRecoil(wCfg);
    hud.pulseCrosshair();
    sound.playShoot(wCfg.id, 0);
    player.getMuzzleWorldPosition(_tmpMuzzlePos);
    projectiles.spawnMuzzleFlash({
      position: _tmpMuzzlePos,
      dir: dirs[0],
      weaponId: wCfg.id,
      inkColor: state.playerColor.hex,
      isFirstPerson: true,
    });
    for (const d of dirs) {
      projectiles.spawnShot({
        origin: camera.position.clone().addScaledVector(d, 0.52),
        dir: d,
        weaponId: wCfg.id,
        ownerId: 'player',
        inkColor: state.playerColor.hex,
        isLocalAuthoritative: true,
      });
    }
  }
});

renderer.domElement.addEventListener('click', () => {
  if (state.mode !== 'title' && !state.paused && !state.matchOver) {
    if (matchIntro.active && matchIntro.phase === 'flythrough') {
      skipMatchFlythrough();
    }
    if (!player.isLocked) {
      player.requestPointerLock();
    }
  }
});

// PointerLock 中でも左クリックでフライスルーを確実にスキップ可能にする
window.addEventListener('mousedown', (e) => {
  if (e.button !== 0 || rebindingAction) return;
  if (state.mode !== 'title' && !state.paused && !state.matchOver && matchIntro.active && matchIntro.phase === 'flythrough') {
    skipMatchFlythrough();
  }
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  postProcess.setSize(window.innerWidth, window.innerHeight);
  applyArenaQuality(arena, postProcess.getPreset());
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    postProcess.notifyVisibilityResume();
  }
});

window.__TOYBOX__ = {
  scene,
  camera,
  arena,
  arenaPaint,
  player,
  npc,
  playerFigure,
  enemyFigure,
  projectiles,
  postProcess,
  hitStop,
  net,
  state,
  WEAPONS,
};

// ===== メインゲームループ =====
stageTitleDiorama();
const clock = new THREE.Clock();
let elapsed = 0;
let qualityBadgeAccum = 0;

function renderLookFrame(dt, { tiltShift = false, lowHpActive = false, lowHpIntensity = 0 } = {}) {
  const reduced = prefersReducedMotion();
  arena.updateAtmosphere?.(elapsed, reduced);
  const compHue = typeof state.playerColor?.hue === 'number'
    ? (state.playerColor.hue + 180) % 360
    : 0;
  postProcess.update(dt, {
    tiltShiftActive: tiltShift,
    lowHpActive,
    lowHpIntensity,
    lowHpCompHue: compHue,
    reducedMotion: reduced,
  });
  postProcess.render();
}

function animate() {
  requestAnimationFrame(animate);
  const rawDt = clock.getDelta();
  postProcess.recordFrame(rawDt, !document.hidden);
  const realDt = Math.min(rawDt, 0.05);
  elapsed += realDt;

  // 設定画面表示中は自動画質ステータスバッジ（現在ランク＆FPS）を0.5秒ごとに更新
  if (hud._currentScreen === 'settings' && qualityStatusBadgeEl) {
    qualityBadgeAccum += realDt;
    if (qualityBadgeAccum >= 0.5) {
      qualityBadgeAccum = 0;
      qualityStatusBadgeEl.textContent = postProcess.getStatusSummary();
    }
  }

  if (state.mode === 'title') {
    hitStop.reset();
    if (player.vmRoot.visible) player.vmRoot.visible = false;
    const cfg = getShowcaseCfg();
    // メニューパネルの左右両脇に2体の人形が対称に映りつつ、背景のおもちゃアリーナをゆったりスイープ
    const sweepSpeed = prefersReducedMotion() ? 0.08 : 0.24;
    const sweepAngle = Math.sin(elapsed * sweepSpeed) * 0.14;
    const r = cfg.titleCamRadius;
    camera.position.set(
      cfg.titleCamCenter[0] + Math.sin(sweepAngle) * r,
      cfg.titleCamHeight + Math.sin(elapsed * 0.35) * 0.25,
      cfg.titleCamCenter[2] + Math.cos(sweepAngle) * r
    );
    camera.lookAt(cfg.titleCamCenter[0], cfg.titleCamCenter[1], cfg.titleCamCenter[2]);
    // タイトル背景でも動く機関車・浮遊雲・時計・旗・カーテン等を生き生き動かす
    arena.updateLife?.(realDt, elapsed, prefersReducedMotion());
    // タイトル背景で2体の人形が待機アニメ（呼吸・重心揺れ・見回し）を再生
    playerFigure.updateAnimation({ dt: realDt });
    enemyFigure.updateAnimation({ dt: realDt });
    if (loadoutState.active) {
      weaponPreview.update(realDt);
    }
    sound.setBgmState({ mode: 'title', intensity: 0.25, paused: false });
    sound.updateListener(camera);
    sound.updateBgm(realDt);
    figEffects.update(realDt, arena.raycastMeshes);
    hud.update(realDt);
    renderLookFrame(realDt, { tiltShift: true });
    return;
  }

  // ヒットストップ：演出用 visualDt と 物理用 physicsDt を分離
  // オンライン時は物理・ネット送信を止めず、ローカル描画・演出のみに適用する
  const visualDt = (!state.paused && !state.matchOver) ? hitStop.update(realDt) : realDt;
  const isOnline = state.mode === 'online';
  const physicsDt = isOnline ? realDt : visualDt;

  // 試合開始イントロ（2秒フライスルー → VSカード → 視点寄せ → 3・2・1）中は移動・射撃・タイマー停止
  const introBlocking = matchIntro.active && matchIntro.phase !== 'go';
  if (!state.paused && !state.matchOver && introBlocking) {
    arena.updateLife?.(realDt, elapsed, prefersReducedMotion());
    updateMatchIntro(realDt);
    sound.setBgmState({ mode: 'intro', intensity: 0.3, paused: false });
    sound.updateListener(camera);
    sound.updateBgm(realDt);
    playerFigure.updateAnimation({ dt: realDt });
    enemyFigure.updateAnimation({ dt: realDt });
    figEffects.update(realDt, arena.raycastMeshes);
    hud.update(realDt, camera);
    renderLookFrame(realDt, { tiltShift: false });
    return;
  }

  if (!state.paused && !state.matchOver) {
    if (matchIntro.active && matchIntro.phase === 'go') {
      updateMatchIntro(realDt);
    }

    // ナワバリバトル：制限時間カウントダウン＆リアルタイム塗りゲージ更新（実時間で進行）
    if (state.rule === 'turf') {
      const stats = arenaPaint.getTurfStats();
      if (state.mode === 'npc' || state.mode === 'online') {
        state.turfTimeLeft = Math.max(0, state.turfTimeLeft - realDt);
        hud.setTurfProgress(state.turfTimeLeft, stats.playerPct, stats.enemyPct);

        if (state.mode === 'online' && state.localRole === 'host' && net.connected) {
          state.turfSyncAccum += realDt;
          if (state.turfSyncAccum >= 1.0) {
            state.turfSyncAccum = 0;
            net.send({ type: 'turfSync', timeLeft: state.turfTimeLeft });
          }
        }

        if (state.turfTimeLeft <= 0) {
          finishTurfMatch();
        }
      } else {
        // Practice モードでもリアルタイム塗りゲージの挙動を確認可能（時間切れなし）
        hud.setTurfProgress(state.turfTimeLeft, stats.playerPct, stats.enemyPct);
      }
    }

    // リスポーンタイマー処理（実時間で進行）
    if (state.playerRespawnTimer > 0) {
      state.playerRespawnTimer -= realDt;
      if (state.playerRespawnTimer <= 0) {
        hitStop.reset();
        postProcess.resetEffects();
        playerFigure.clearPaint();
        player.reset(getSafeSpawn(false));
        playerFigure.triggerSpawn();
        figEffects.spawnSpawnRing(player.footPos, player.up, state.playerColor.hex);
        sound.playSpawnPop(0);
        hud.setHp(player.hp);
        hud.resetCooldownTrackers();
        hud.setGravity(player.up, 0, PLAYER_CFG.GRAVITY_COOLDOWN, false);
        hud.setDodge(0, 1.4, false);
      }
    }
    if (state.enemyRespawnTimer > 0) {
      state.enemyRespawnTimer -= realDt;
      if (state.enemyRespawnTimer <= 0) {
        if (state.mode === 'npc') {
          npc.reset(getSafeSpawn(true));
          figEffects.spawnSpawnRing(npc.footPos, npc.up, state.enemyColor.hex);
          sound.playSpawnPop(npc.footPos.distanceTo(camera.position), npc.footPos);
        } else if (state.mode === 'practice') {
          state.practiceEnemyHp = PLAYER_CFG.MAX_HP;
          enemyFigure.clearPaint();
          enemyFigure.setVisible(true);
          enemyFigure.triggerSpawn();
          figEffects.spawnSpawnRing(enemyFigure.root.position, new THREE.Vector3(0, 1, 0), state.enemyColor.hex);
          sound.playSpawnPop(enemyFigure.root.position.distanceTo(camera.position), enemyFigure.root.position);
        }
      }
    }

    // ステージの動く背景（機関車・上下浮遊する雲足場・被弾揺れ・鏡閃光・時計/カーテン/風車等）を更新
    arena.updateLife?.(physicsDt, elapsed, prefersReducedMotion());
    applyMovingPlatformCarry(player, arena.movingPlatforms, PLAYER_CFG.RADIUS);
    if (state.mode === 'npc') {
      applyMovingPlatformCarry(npc, arena.movingPlatforms, PLAYER_CFG.RADIUS);
    }

    // プレイヤー更新（物理は physicsDt、カメラ・ビューモデル演出は visualDt、シェイク減衰は realDt）
    player.update(physicsDt, arena.colliders, arena.raycastMeshes, visualDt, realDt, arena.stageId);
    syncPlayerFigure(visualDt);
    hud.setGravity(player.up, player.gravityCooldown, PLAYER_CFG.GRAVITY_COOLDOWN, player.alive);
    hud.setDodge(player.dodgeCooldown, 1.4, player.alive);
    hud.setScope(player.isScoping);

    // 対戦相手更新
    if (state.mode === 'npc') {
      const playerCenter = player.footPos
        .clone()
        .addScaledVector(player.up, (player.crouching ? PLAYER_CFG.CROUCH_HEIGHT : PLAYER_CFG.STAND_HEIGHT) * 0.55);

      npc.update(
        physicsDt,
        arena,
        {
          center: playerCenter,
          up: player.up,
          alive: player.alive,
          hitboxes: player.alive ? playerFigure.hitboxMeshes : [],
        },
        ({ shots, origin, dir, weaponId }) => {
          const list = shots && shots.length > 0 ? shots : [{ origin, dir }];
          projectiles.spawnMuzzleFlash({
            position: list[0].origin,
            dir: list[0].dir,
            weaponId,
            inkColor: state.enemyColor.hex,
            isFirstPerson: false,
          });
          for (const s of list) {
            projectiles.spawnShot({
              origin: s.origin,
              dir: s.dir,
              weaponId,
              ownerId: 'enemy',
              inkColor: state.enemyColor.hex,
              isLocalAuthoritative: true,
            });
          }
        },
        (footPos, upVec) => figEffects.spawnMagnetLanding(footPos, upVec),
        (footPos, upVec) => figEffects.spawnMagnetLanding(footPos, upVec),
        projectiles.projectiles
      );
    } else if (state.mode === 'practice') {
      // 練習ダミー：待機（呼吸・見回し）→ 歩き・走り → 横移動 → しゃがみ → 弾よけ横っ飛びを実演！
      const cycle = elapsed % 11.0;
      const idleDemo = cycle < 3.4;
      const runDemo = cycle >= 3.4 && cycle < 6.0;
      const strafeDemo = cycle >= 6.0 && cycle < 8.0;
      const crouchDemo = cycle >= 8.0 && cycle < 9.5;
      const dodgeDemo = cycle >= 9.5 && cycle < 10.0;
      enemyFigure.updateAnimation({
        velF: idleDemo ? 0 : runDemo ? 9.6 : strafeDemo ? 0 : crouchDemo ? 1.8 : 0,
        velR: dodgeDemo ? 12.0 : strafeDemo ? 5.6 : 0,
        crouchTarget: crouchDemo,
        pitch: idleDemo ? 0 : Math.sin(elapsed * 1.3) * 0.3,
        grounded: true,
        dodgeAmount: dodgeDemo ? 1.0 : 0.0,
        dodgeDirX: dodgeDemo ? (Math.floor(elapsed / 11.0) % 2 === 0 ? 1 : -1) : 0,
        dodgeDirZ: 0,
        dt: visualDt,
      });
    } else if (state.mode === 'online') {
      const alpha = 1 - Math.exp(-15 * realDt);
      enemyFigure.root.position.lerp(remote.targetPos, alpha);
      enemyFigure.root.quaternion.slerp(remote.targetQuat, alpha);
      enemyFigure.updateAnimation({
        velF: remote.velF,
        velR: remote.velR,
        crouchTarget: remote.crouch,
        pitch: remote.pitch,
        grounded: remote.grounded,
        dodgeAmount: remote.dodge,
        dodgeDirX: remote.dodgeX,
        dodgeDirZ: remote.dodgeZ,
        dt: visualDt,
        onLand: () => {
          figEffects.spawnMagnetLanding(enemyFigure.root.position, remote.up);
          sound.playMagnetLand(enemyFigure.root.position);
        },
      });
      enemyFigure.root.updateMatrixWorld(true);

      // オンライン相手の足音（既存 state メッセージから導出・HRTF 立体音響）
      const remSpeed = Math.hypot(remote.velF, remote.velR);
      if (remote.alive && remote.hasData && remote.grounded && remote.dodge <= 0.05 && remSpeed > 0.65) {
        const stance = remote.crouch
          ? 'crouch'
          : remSpeed > PLAYER_CFG.WALK_SPEED * 1.15
            ? 'sprint'
            : 'walk';
        const baseInterval =
          stance === 'sprint'
            ? AUDIO_VFX_CFG.FOOTSTEP_INTERVAL_SPRINT
            : stance === 'crouch'
              ? AUDIO_VFX_CFG.FOOTSTEP_INTERVAL_CROUCH
              : AUDIO_VFX_CFG.FOOTSTEP_INTERVAL_WALK;
        const refSpeed =
          stance === 'sprint'
            ? PLAYER_CFG.SPRINT_SPEED
            : stance === 'crouch'
              ? PLAYER_CFG.CROUCH_SPEED
              : PLAYER_CFG.WALK_SPEED;
        const pace = THREE.MathUtils.clamp(remSpeed / Math.max(1, refSpeed), 0.55, 1.35);
        remote.stepTimer -= realDt * pace;
        if (remote.stepTimer <= 0) {
          const material = detectStandingMaterial(
            enemyFigure.root.position,
            remote.up,
            PLAYER_CFG.RADIUS,
            arena.colliders,
            arena.stageId
          );
          sound.playFootstep({ material, stance, position: enemyFigure.root.position, isEnemy: true });
          remote.stepTimer = baseInterval;
        }
      } else {
        remote.stepTimer = Math.min(remote.stepTimer, 0.08);
      }

      state.netSendAccum += realDt;
      if (state.netSendAccum >= 1 / 30 && net.connected) {
        state.netSendAccum = 0;
        const bq = player.getBodyQuaternion();
        net.send({
          type: 'state',
          pos: [player.footPos.x, player.footPos.y, player.footPos.z],
          quat: [bq.x, bq.y, bq.z, bq.w],
          up: [player.up.x, player.up.y, player.up.z],
          crouch: player.crouching,
          velF: player.localVelF,
          velR: player.localVelR,
          pitch: player.pitch,
          grounded: player.grounded,
          dodge: player.dodgeTimer > 0 ? Math.min(1, player.dodgeTimer / 0.24) : 0,
          dodgeX: player.dodgeDirX,
          dodgeZ: player.dodgeDirZ,
          weaponId: player.getWeapon().id,
          hp: player.hp,
          alive: player.alive,
        });
      }
    }

    // 弾丸＆跳弾ヒット判定＋フィールド全面ペイント更新
    _tmpGravDown.copy(player.up).negate();
    projectiles.update(
      physicsDt,
      arena.raycastMeshes,
      (ownerId) => {
        if (ownerId === 'player') {
          const enemyAlive = state.mode === 'npc' ? npc.alive : state.mode === 'online' ? remote.alive : enemyFigure.root.visible;
          return enemyAlive ? enemyFigure.hitboxMeshes : [];
        }
        return player.alive ? playerFigure.hitboxMeshes : [];
      },
      camera.position,
      (hit) => {
        if (hit.ownerId === 'player' && hit.isLocalAuthoritative) {
          const hitDirWorld = hit.incomingDir
            ? _tmpHitDir.copy(hit.incomingDir)
            : hit.normal
              ? _tmpHitDir.copy(hit.normal).negate()
              : null;
          if (hit.bounces === 0) {
            matchStats.zeroBounceBlocks += 1;
            enemyFigure.triggerHitReaction({ zone: hit.zone, hitDirWorld, bounces: 0 });
            hud.showHitMarker('zero', '0 BOUNCE // NO DAMAGE', state.playerColor.css);
            hud.spawnDamageNumber({
              worldPos: hit.point,
              damage: 0,
              bounces: 0,
              zone: hit.zone,
              isKill: false,
              colorCss: '#bfc8d8',
              targetKey: 'enemy_zero',
            });
            if (state.mode === 'online' && net.connected) {
              net.send({ type: 'hit', bounces: 0, damage: 0, zone: hit.zone });
            }
            return;
          }

          matchStats.validHits += 1;
          matchStats.totalHitBounces += hit.bounces;
          if (hit.zone === 'head') matchStats.headshots += 1;

          enemyFigure.triggerHitReaction({ zone: hit.zone, hitDirWorld, bounces: hit.bounces });
          sound.playHit(hit.zone === 'head', hit.bounces);
          // 命中確定ヒットストップ（2反射以上 70ms / 1反射 45ms。キル時は handleEnemyKilled で 110ms に上書き）
          hitStop.trigger(
            hit.bounces >= 2 ? JUICE_CFG.HITSTOP.MULTI_BOUNCE_MS : JUICE_CFG.HITSTOP.HIT_MS
          );

          let didKill = false;
          if (state.mode === 'npc' && npc.alive) {
            npc.hp = Math.max(0, npc.hp - hit.damage);
            npc.notifyDamaged();
            if (npc.hp <= 0) didKill = true;
          } else if (state.mode === 'practice') {
            state.practiceEnemyHp -= hit.damage;
            if (state.practiceEnemyHp <= 0) didKill = true;
          } else if (state.mode === 'online' && remote.alive) {
            net.send({
              type: 'hit',
              bounces: hit.bounces,
              damage: hit.damage,
              zone: hit.zone,
              paintColor: hit.paintColor,
              weaponId: hit.weapon?.id || player.getWeapon().id,
              weaponName: hit.weapon?.name || '',
              point: [hit.point.x, hit.point.y, hit.point.z],
              normal: [hit.normal.x, hit.normal.y, hit.normal.z],
              inDir: hit.incomingDir ? [hit.incomingDir.x, hit.incomingDir.y, hit.incomingDir.z] : null,
            });
            remote.hp = Math.max(0, remote.hp - hit.damage);
            if (remote.hp <= 0) didKill = true;
          }

          const markerType = didKill
            ? 'kill'
            : hit.zone === 'head'
              ? 'head'
              : hit.bounces >= 2
                ? 'multi'
                : 'bounce';
          const tag = hit.zone === 'head'
            ? ' HEADSHOT'
            : hit.zone === 'splash'
              ? ' SPLASH'
              : '';
          hud.showHitMarker(
            markerType,
            `${hit.bounces}x RICOCHET${tag} -${hit.damage}`,
            state.playerColor.css
          );
          hud.spawnDamageNumber({
            worldPos: hit.point,
            damage: hit.damage,
            bounces: hit.bounces,
            zone: hit.zone,
            isKill: didKill,
            colorCss: state.playerColor.css,
            targetKey: 'enemy',
          });

          if (didKill) {
            handleEnemyKilled(
              hit.bounces,
              hit.zone,
              hit.weapon?.name || '',
              hit.weapon?.id || player.getWeapon().id,
              hit.damage
            );
          }
        } else if (hit.ownerId === 'enemy' && state.mode === 'npc' && player.alive) {
          const hitDirWorld = hit.incomingDir
            ? _tmpHitDir.copy(hit.incomingDir)
            : hit.normal
              ? _tmpHitDir.copy(hit.normal).negate()
              : null;
          playerFigure.triggerHitReaction({ zone: hit.zone, hitDirWorld, bounces: hit.bounces });
          if (hit.bounces === 0) return;
          player.hp = Math.max(0, player.hp - hit.damage);
          hud.setHp(player.hp);
          hud.flashDamage();
          postProcess.triggerDamagePulse(hit.zone === 'head' ? 1.15 : 0.82);
          if (hitDirWorld) {
            hud.showDamageDirection({
              incomingDirWorld: hitDirWorld,
              colorCss: state.enemyColor.css,
              isHead: hit.zone === 'head',
            });
          }
          player.addTrauma(JUICE_CFG.TRAUMA.DAMAGED);
          if (player.hp <= 0) {
            handlePlayerKilled(hit.bounces, hit.zone, hit.weapon?.name || '', hit.weapon?.id || 'ar');
          }
        }
      },
      // 床・壁・天井・積み木・ブロックなどすべての着弾箇所をリアルペンキで塗装＆被弾揺れ/鏡閃光＆近距離着弾トラウマ
      (surfaceHit) => {
        arenaPaint.paintSurface(surfaceHit);
        if (surfaceHit) {
          arena.onImpact?.(surfaceHit.hitObject, surfaceHit.point, surfaceHit.normal);
        }
        if (player.alive && surfaceHit && surfaceHit.point) {
          const dist = surfaceHit.point.distanceTo(camera.position);
          if (dist < JUICE_CFG.TRAUMA.NEARBY_RADIUS) {
            const falloff = 1 - dist / JUICE_CFG.TRAUMA.NEARBY_RADIUS;
            player.addTrauma(JUICE_CFG.TRAUMA.NEARBY_IMPACT * falloff);
          }
        }
      },
      // スマート・バウンス＆1反射以上ペンキ飛沫ダメージ用の敵位置情報
      (ownerId) => {
        if (ownerId === 'player') {
          const enemyAlive = state.mode === 'npc' ? npc.alive : state.mode === 'online' ? remote.alive : enemyFigure.root.visible;
          if (!enemyAlive) return null;
          const upVec = state.mode === 'npc' ? npc.up : state.mode === 'online' ? remote.up : _tmpUpDefault;
          return {
            alive: true,
            ownerId: 'enemy',
            figure: enemyFigure,
            up: upVec,
            center: _tmpEnemyCenter.copy(enemyFigure.root.position).addScaledVector(upVec, 0.92),
          };
        }
        if (!player.alive) return null;
        return {
          alive: true,
          ownerId: 'player',
          figure: playerFigure,
          up: player.up,
          center: _tmpPlayerCenter.copy(player.footPos).addScaledVector(player.up, 0.92),
        };
      },
      _tmpGravDown
    );

    arenaPaint.update(visualDt);
  }

  // 低HP演出（HP 35%以下で補色ビネット＋心音＋ローパス。回復/死亡/ポーズ/リザルト時は自動復帰）
  const lowHp = hud.setLowHpState(player.hp, player.alive, !state.paused && !state.matchOver);
  sound.updateLowHpAudio(realDt, lowHp.active, lowHp.intensity);

  // BGM 動的状態更新（戦闘テンション・ポーズ中ローパス・リザルト遷移）＆ 立体音響リスナー同期
  if (state.matchOver) {
    sound.setBgmState({ mode: 'result', intensity: 0.2, paused: false });
  } else {
    sound.setBgmState({
      mode: introBlocking ? 'intro' : 'battle',
      intensity: computeBattleBgmIntensity(),
      paused: state.paused,
    });
  }
  sound.updateListener(camera);
  sound.updateBgm(realDt);

  if (state.resultShowcaseActive) {
    state.resultTime += realDt;
    arena.updateLife?.(realDt, elapsed, prefersReducedMotion());
    const cfg = getShowcaseCfg();
    const sway = prefersReducedMotion() ? 0 : Math.sin(state.resultTime * 0.55) * 0.72;
    const lift = prefersReducedMotion() ? 0 : Math.cos(state.resultTime * 0.42) * 0.14;
    camera.position.set(
      cfg.resultCamBase[0] + sway,
      cfg.resultCamBase[1] + lift,
      cfg.resultCamBase[2]
    );
    _resultLookTarget.set(cfg.resultLook[0], cfg.resultLook[1], cfg.resultLook[2]);
    camera.lookAt(_resultLookTarget);
    if (playerFigure.root.visible) playerFigure.updateAnimation({ dt: realDt });
    if (enemyFigure.root.visible) enemyFigure.updateAnimation({ dt: realDt });
  } else if (state.matchOver && enemyFigure.root.visible) {
    enemyFigure.updateAnimation({ dt: realDt });
  }

  figEffects.update(visualDt, arena.raycastMeshes);
  hud.update(realDt, camera);
  renderLookFrame(realDt, {
    tiltShift: state.resultShowcaseActive,
    lowHpActive: lowHp.active,
    lowHpIntensity: lowHp.intensity,
  });
}

animate();
