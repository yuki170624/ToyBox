import * as THREE from 'three';
import { buildArena } from './arena.js';
import { ArenaPaintManager } from './paint.js';
import { ProjectileManager, computeWeaponShotDirections } from './weapons.js';
import { ActionFigure, FigureEffectsManager } from './character.js';
import { PlayerController } from './player.js';
import { NpcFighter } from './ai.js';
import { PeerNetwork, normalizeRoomCode } from './network.js';
import { HudManager } from './hud.js';
import { sound } from './audio.js';
import { keybinds, KEYBIND_META } from './keybinds.js';
import { HitStop, JUICE_CFG } from './juice.js';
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
};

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
  weaponId: 'ar',
  hp: PLAYER_CFG.MAX_HP,
  alive: true,
  hasData: false,
};

function switchStage(stageId) {
  const nextId = stageId === 'toybox' ? 'toybox' : 'dreamland';
  state.selectedStage = nextId;
  document.querySelectorAll('.btn-stage').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-stage') === nextId);
  });
  if (arena.stageId === nextId) return;
  scene.remove(arena.arenaGroup);
  arenaPaint.clear();
  projectiles.clearAll();
  figEffects.clearAll();
  arena = buildArena(scene, renderer, nextId);
  arenaPaint.paintScale = arena.stageCfg.paintScale;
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
  mode: 'npc',       // 'npc' | 'practice' | 'online'
  diff: 'normal',
  role: 'host',
  roomCode: '',
  onlineConfig: null,
  localReady: false,
  remoteReady: false,
};

const loadoutTrayEl = document.getElementById('loadout-tray');
const loadoutGridEl = document.getElementById('loadout-grid');
const loadoutCountBadgeEl = document.getElementById('loadout-count-badge');
const loadoutModePillEl = document.getElementById('loadout-mode-pill');
const loadoutOppStatusEl = document.getElementById('loadout-opp-status');
const loadoutStatusNoteEl = document.getElementById('loadout-status-note');
const btnLoadoutStart = document.getElementById('btn-loadout-start');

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
        pill.className = 'lo-slot-pill';
        pill.title = locked ? '準備完了済み' : 'クリックで外す';
        pill.innerHTML = `
          <span class="lo-slot-num">${i + 1}</span>
          <svg class="lo-slot-svg" viewBox="0 0 124 64" aria-hidden="true">
            <use href="${WEAPON_ICON_MAP[w.id] || '#toy-gun-ar'}"></use>
          </svg>
          <span class="lo-slot-name">${w.shortName}</span>
        `;
        if (!locked) {
          pill.addEventListener('click', () => {
            loadoutState.selected.splice(i, 1);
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
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `lo-card${isSelected ? ' selected' : ''}${isFull ? ' is-full' : ''}`;
      card.setAttribute('data-weapon-id', w.id);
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
      card.addEventListener('click', () => {
        if (locked) return;
        const idx = loadoutState.selected.indexOf(w.id);
        if (idx !== -1) {
          loadoutState.selected.splice(idx, 1);
        } else if (loadoutState.selected.length < LOADOUT_SIZE) {
          loadoutState.selected.push(w.id);
        } else {
          // 3本満タン時に別の武器を押したら SLOT 3 とスマート入れ替え
          loadoutState.selected[LOADOUT_SIZE - 1] = w.id;
        }
        renderLoadoutUI();
      });
      loadoutGridEl.appendChild(card);
    }
  }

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
  state.mode = 'title';
  state.paused = false;
  state.matchOver = false;
  player.enabled = false;
  player.setScoping(false);
  player.resetJuice();
  player.exitPointerLock();
  hitStop.reset();
  playerFigure.playPose(null);
  enemyFigure.playPose(null);
  hud.clearCombatVfx();
  sound.resetLowHpAudio();
  hud.setScope(false);
  hud.setResumeHint(false);

  loadoutState.active = true;
  loadoutState.mode = mode;
  loadoutState.diff = diff;
  loadoutState.role = role;
  loadoutState.roomCode = roomCode;
  loadoutState.onlineConfig = config;
  loadoutState.localReady = false;
  loadoutState.remoteReady = false;
  if (loadoutState.selected.length !== LOADOUT_SIZE) {
    loadoutState.selected = loadSavedLoadout();
  }

  renderLoadoutUI();
  hud.showScreen('loadout');
}

function launchPendingMatch() {
  if (!loadoutState.active) return;
  loadoutState.active = false;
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
  playerFigure.clearPaint();
  arenaPaint.clear();

  npc.setDifficulty(diffKey);
  npc.setGameRule(state.rule);

  projectiles.clearAll();
  figEffects.clearAll();
  hitStop.reset();
  hud.clearCombatVfx();
  sound.resetLowHpAudio();
  player.enabled = true;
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
  hud.setTurfProgress(state.turfTimeLeft, 50, 50);
  hud.setHp(player.hp);
  hud.setWeapon(player.weaponIndex);
  hud.setGravity(player.up, 0);
  hud.setResumeHint(false);
  player.requestPointerLock();
}

function startPracticeMode() {
  sound.ensure();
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
  sound.resetLowHpAudio();
  player.enabled = true;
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
  hud.setTurfProgress(state.turfTimeLeft, 50, 50);
  hud.setHp(player.hp);
  hud.setWeapon(player.weaponIndex);
  hud.setGravity(player.up, 0);
  hud.setResumeHint(false);
  player.requestPointerLock();
}

function startOnlineMatch(role, roomCode, config = null) {
  sound.ensure();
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
  playerFigure.clearPaint();
  arenaPaint.clear();
  enemyFigure.setVisible(true);

  const mySpawn = arena.spawnPoints[role === 'host' ? 0 : 1];
  const oppSpawn = arena.spawnPoints[role === 'host' ? 1 : 0];

  projectiles.clearAll();
  figEffects.clearAll();
  hitStop.reset();
  hud.clearCombatVfx();
  sound.resetLowHpAudio();
  player.enabled = true;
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
  enemyFigure.root.position.copy(remote.targetPos);
  enemyFigure.root.quaternion.copy(remote.targetQuat);
  enemyFigure.playPose(null);
  enemyFigure.triggerSpawn();
  figEffects.spawnSpawnRing(player.footPos, player.up, state.playerColor.hex);
  figEffects.spawnSpawnRing(remote.targetPos, remote.up, state.enemyColor.hex);
  sound.playSpawnPop(0);

  hud.showScreen('playing');
  hud.setRuleDisplay(state.rule);
  hud.setModeInfo(
    state.rule === 'turf' ? `TURF // ${roomCode}` : `1V1 // ${roomCode}`,
    role === 'host' ? 'GUEST' : 'HOST'
  );
  hud.setScores(0, 0);
  hud.setTurfProgress(state.turfTimeLeft, 50, 50);
  hud.setHp(player.hp);
  hud.setWeapon(player.weaponIndex);
  hud.setGravity(player.up, 0);
  hud.setResumeHint(false);
  player.requestPointerLock();
}

function returnToTitle() {
  net.disconnect();
  loadoutState.active = false;
  loadoutState.localReady = false;
  loadoutState.remoteReady = false;
  state.mode = 'title';
  state.paused = false;
  state.matchOver = false;
  player.enabled = false;
  player.setScoping(false);
  player.resetJuice();
  player.exitPointerLock();
  hitStop.reset();
  playerFigure.playPose(null);
  enemyFigure.playPose(null);
  enemyFigure.setVisible(false);
  projectiles.clearAll();
  figEffects.clearAll();
  arenaPaint.clear();
  hud.clearCombatVfx();
  sound.resetLowHpAudio();
  hud.setScope(false);
  hud.setResumeHint(false);
  hud.showScreen('home');
}

function triggerMatchEnd(playerWon, detail, customScoreText = null) {
  state.matchOver = true;
  player.enabled = false;
  player.setScoping(false);
  player.resetJuice();
  player.exitPointerLock();
  hitStop.reset();
  hud.clearCombatVfx();
  sound.resetLowHpAudio();
  playerFigure.playPose(playerWon ? 'victory' : 'defeat');
  enemyFigure.playPose(playerWon ? 'defeat' : 'victory');
  hud.setScope(false);
  hud.setResumeHint(false);
  hud.showResult(playerWon, state.playerScore, state.enemyScore, detail);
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
function handlePlayerKilled(bounces, zone, weaponName = '') {
  if (!player.alive) return;
  player.alive = false;
  player.hp = 0;
  player.setScoping(false);
  hud.setScope(false);
  hud.setHp(0);
  hud.setLowHpState(0, false, false);
  sound.resetLowHpAudio();
  hud.flashDamage();
  player.addTrauma(JUICE_CFG.TRAUMA.KILLED);
  sound.playShatter();
  figEffects.spawnShatter(playerFigure, player.up.clone().negate());

  if (state.mode === 'npc' || state.mode === 'online') {
    state.enemyScore += 1;
    hud.setScores(state.playerScore, state.enemyScore);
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

function handleEnemyKilled(bounces, zone, weaponName = '') {
  sound.playShatter();
  sound.playKillConfirm(bounces, zone === 'head');
  player.addTrauma(JUICE_CFG.TRAUMA.KILL);
  hitStop.trigger(JUICE_CFG.HITSTOP.KILL_MS);
  hud.triggerKillSaturationBoost();
  const downVec = state.mode === 'npc' ? npc.up.clone().negate() : remote.up.clone().negate();
  figEffects.spawnShatter(enemyFigure, downVec);
  enemyFigure.setVisible(false);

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
      hud.setResumeHint(true);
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
    remote.dodge = msg.dodge || 0;
    remote.dodgeX = msg.dodgeX || 0;
    remote.dodgeZ = msg.dodgeZ || 0;
    remote.hp = msg.hp ?? PLAYER_CFG.MAX_HP;
    if (msg.weaponId && msg.weaponId !== remote.weaponId) {
      remote.weaponId = msg.weaponId;
      enemyFigure.setWeapon(msg.weaponId);
    }
    if (msg.alive && !remote.alive) {
      remote.alive = true;
      enemyFigure.clearPaint();
      enemyFigure.setVisible(true);
      enemyFigure.root.position.copy(remote.targetPos);
      enemyFigure.root.quaternion.copy(remote.targetQuat);
      enemyFigure.triggerSpawn();
      figEffects.spawnSpawnRing(remote.targetPos, remote.up, state.enemyColor.hex);
      sound.playSpawnPop(remote.targetPos.distanceTo(camera.position));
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
    sound.playShoot(msg.weaponId, dist);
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
      handlePlayerKilled(msg.bounces, msg.zone, msg.weaponName || '');
    }
  } else if (msg.type === 'gravity') {
    const p = new THREE.Vector3(msg.pos[0], msg.pos[1], msg.pos[2]);
    const u = new THREE.Vector3(msg.up[0], msg.up[1], msg.up[2]);
    figEffects.spawnMagnetLanding(p, u);
    enemyFigure.triggerGravityFlip(
      Math.abs(remote.velR) > Math.abs(remote.velF) ? 'side' : 'front',
      remote.velR >= 0 ? 1 : -1
    );
    sound.playGravityShift();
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
  renderLoadoutUI();
});

document.getElementById('btn-loadout-back')?.addEventListener('click', () => {
  if (loadoutState.mode === 'online') {
    net.disconnect();
  }
  loadoutState.active = false;
  loadoutState.localReady = false;
  loadoutState.remoteReady = false;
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

function syncSensitivityUI() {
  const s = keybinds.getSensitivity();
  const ads = keybinds.getAdsSensitivity();
  const shakePct = Math.round(keybinds.getCameraShake() * 100);
  if (sensSliderEl) sensSliderEl.value = String(s);
  if (sensValueEl) sensValueEl.textContent = s.toFixed(2);
  if (adsSensSliderEl) adsSensSliderEl.value = String(ads);
  if (adsSensValueEl) adsSensValueEl.textContent = `${ads.toFixed(2)}x`;
  if (shakeSliderEl) shakeSliderEl.value = String(shakePct);
  if (shakeValueEl) shakeValueEl.textContent = `${shakePct}%`;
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

// ポーズ切替＆テスト射撃ショートカット
window.addEventListener('keydown', (e) => {
  if (rebindingAction) return;
  if (state.mode === 'title' || state.matchOver) return;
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
  if (e.code === 'KeyF' && !state.paused && player.alive && !player.isLocked) {
    const baseDir = new THREE.Vector3();
    camera.getWorldDirection(baseDir);
    const wCfg = player.getWeapon();
    const dirs = computeWeaponShotDirections(baseDir, player.visualUp, wCfg, 1.0);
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
  if (state.mode !== 'title' && !state.paused && !state.matchOver && !player.isLocked) {
    player.requestPointerLock();
  }
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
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
  hitStop,
  net,
  state,
  WEAPONS,
};

// ===== メインゲームループ =====
const clock = new THREE.Clock();
let elapsed = 0;

function animate() {
  requestAnimationFrame(animate);
  const realDt = Math.min(clock.getDelta(), 0.05);
  elapsed += realDt;

  if (state.mode === 'title') {
    hitStop.reset();
    const isDream = arena.stageId === 'dreamland';
    const orbitR = isDream ? 33.5 : 18.5;
    const baseH = isDream ? 15.5 : 8.0;
    const lookY = isDream ? 6.5 : 3.4;
    camera.position.set(
      Math.cos(elapsed * 0.12) * orbitR,
      baseH + Math.sin(elapsed * 0.18) * 3.0,
      Math.sin(elapsed * 0.12) * orbitR
    );
    camera.lookAt(0, lookY, 0);
    figEffects.update(realDt, arena.raycastMeshes);
    hud.update(realDt);
    renderer.render(scene, camera);
    return;
  }

  // ヒットストップ：演出用 visualDt と 物理用 physicsDt を分離
  // オンライン時は物理・ネット送信を止めず、ローカル描画・演出のみに適用する
  const visualDt = (!state.paused && !state.matchOver) ? hitStop.update(realDt) : realDt;
  const isOnline = state.mode === 'online';
  const physicsDt = isOnline ? realDt : visualDt;

  if (!state.paused && !state.matchOver) {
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
        playerFigure.clearPaint();
        player.reset(getSafeSpawn(false));
        playerFigure.triggerSpawn();
        figEffects.spawnSpawnRing(player.footPos, player.up, state.playerColor.hex);
        sound.playSpawnPop(0);
        hud.setHp(player.hp);
        hud.setGravity(player.up, 0);
      }
    }
    if (state.enemyRespawnTimer > 0) {
      state.enemyRespawnTimer -= realDt;
      if (state.enemyRespawnTimer <= 0) {
        if (state.mode === 'npc') {
          npc.reset(getSafeSpawn(true));
          figEffects.spawnSpawnRing(npc.footPos, npc.up, state.enemyColor.hex);
          sound.playSpawnPop(npc.footPos.distanceTo(camera.position));
        } else if (state.mode === 'practice') {
          state.practiceEnemyHp = PLAYER_CFG.MAX_HP;
          enemyFigure.clearPaint();
          enemyFigure.setVisible(true);
          enemyFigure.triggerSpawn();
          figEffects.spawnSpawnRing(enemyFigure.root.position, new THREE.Vector3(0, 1, 0), state.enemyColor.hex);
          sound.playSpawnPop(enemyFigure.root.position.distanceTo(camera.position));
        }
      }
    }

    // プレイヤー更新（物理は physicsDt、カメラ・ビューモデル演出は visualDt、シェイク減衰は realDt）
    player.update(physicsDt, arena.colliders, arena.raycastMeshes, visualDt, realDt);
    syncPlayerFigure(visualDt);
    hud.setGravity(player.up, player.gravityCooldown);
    hud.setDodge(player.dodgeCooldown);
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
        onLand: () => figEffects.spawnMagnetLanding(enemyFigure.root.position, remote.up),
      });
      enemyFigure.root.updateMatrixWorld(true);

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
            handleEnemyKilled(hit.bounces, hit.zone, hit.weapon?.name || '');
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
          if (hitDirWorld) {
            hud.showDamageDirection({
              incomingDirWorld: hitDirWorld,
              colorCss: state.enemyColor.css,
              isHead: hit.zone === 'head',
            });
          }
          player.addTrauma(JUICE_CFG.TRAUMA.DAMAGED);
          if (player.hp <= 0) {
            handlePlayerKilled(hit.bounces, hit.zone, hit.weapon?.name || '');
          }
        }
      },
      // 床・壁・天井・積み木・ブロックなどすべての着弾箇所をリアルペンキで塗装＆近距離着弾トラウマ
      (surfaceHit) => {
        arenaPaint.paintSurface(surfaceHit);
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

  if (state.matchOver && enemyFigure.root.visible) {
    enemyFigure.updateAnimation({ dt: realDt });
  }

  figEffects.update(visualDt, arena.raycastMeshes);
  hud.update(realDt, camera);
  renderer.render(scene, camera);
}

animate();
