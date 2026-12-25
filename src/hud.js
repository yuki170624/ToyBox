import * as THREE from 'three';
import { WEAPONS, PLAYER_CFG, DEFAULT_LOADOUT, WEAPON_ICON_MAP, getWeaponById } from './constants.js';
import { getGravityLabel } from './physics.js';
import { prefersReducedMotion } from './juice.js';
import { sound } from './audio.js';

const RING_CIRCUMFERENCE = 2 * Math.PI * 19;

export const HUD_VFX_CFG = {
  DMG_NUM_POOL: 14,
  DMG_NUM_LIFE: 0.92,
  DMG_NUM_ZERO_LIFE: 0.58,
  DMG_NUM_MERGE_WINDOW: 0.65,  // 連続命中を合算する時間窓（秒）
  DMG_NUM_RISE_PX: 58,
  DMG_NUM_MAX_SCALE: 1.38,

  DIR_ARC_POOL: 4,
  DIR_ARC_LIFE: 0.85,

  LOW_HP_THRESHOLD: 35,        // HP 35%以下で低HPビネット＋心音＋ローパス
  LOW_HP_PULSE_MIN: 0.28,
  LOW_HP_PULSE_MAX: 0.66,

  KILL_SAT_BOOST: 2.6,         // キル時の一瞬の彩度アップ量（ピーク時 saturate(3.60)）
  KILL_CONTRAST_BOOST: 0.22,   // キル時のコントラスト強調（淡いパステルを濃くビビッドに際立たせる）
  KILL_BRIGHTNESS_BOOST: 0.04, // 白飛びを避けつつわずかに明るく抜ける補正
  KILL_SAT_HOLD: 0.20,         // ピークの鮮やかさをしっかり維持する時間（秒）
  KILL_SAT_DURATION: 0.72,     // 彩度アップ全体の長さ（秒）

  // P4: 画面遷移・HUDモーション・カウントアップ調整定数
  SCREEN_EXIT_MS: 115,         // 旧画面のフェード＋縮小退場時間
  OVERLAY_HIDE_MS: 190,        // メニューオーバーレイのフェードアウト時間
  HP_GHOST_DELAY: 0.24,        // HP減少後、白い遅延バーが追いかけ始めるまでの溜め時間（秒）
  HP_GHOST_SPEED: 7.2,         // 白い遅延バーの追従速度（指数補間係数）
  TURF_LERP_SPEED: 8.5,        // ナワバリ塗り比率の滑らか追従速度
  KILL_FEED_MAX: 4,            // 画面右上キルフィード最大表示件数
  KILL_FEED_LIFE: 5.2,         // キルフィード1件の寿命（秒）
  RESULT_COUNTUP_DURATION: 0.85, // リザルト統計カウントアップ所要時間（秒）
};

const _proj = new THREE.Vector3();
const _camRight = new THREE.Vector3();
const _camUp = new THREE.Vector3();
const _camForward = new THREE.Vector3();

function createDirArcSvg() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 240 240');
  svg.setAttribute('class', 'dmg-dir-arc hidden');

  // 上方向（0°）を中心とした 56° の滑らかな弧（外側から細くなる矢印付きアーク）
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M 73 29 A 104 104 0 0 1 167 29');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', '#ff4d6d');
  path.setAttribute('stroke-width', '8');
  path.setAttribute('stroke-linecap', 'round');

  const arrow = document.createElementNS(ns, 'polygon');
  arrow.setAttribute('points', '120,7 112,21 128,21');
  arrow.setAttribute('fill', '#ff4d6d');

  svg.appendChild(path);
  svg.appendChild(arrow);
  return { svg, path, arrow };
}

export class HudManager {
  constructor() {
    this.gameContainer = document.getElementById('game-container');
    this.hud = document.getElementById('hud');
    this.menuOverlay = document.getElementById('menu-overlay');
    this.menuHome = document.getElementById('menu-home');
    this.menuOnline = document.getElementById('menu-online');
    this.menuLoadout = document.getElementById('menu-loadout');
    this.menuPause = document.getElementById('menu-pause');
    this.menuSettings = document.getElementById('menu-settings');
    this.menuResult = document.getElementById('menu-result');

    this.topHudStack = document.getElementById('top-hud-stack');
    this.scorePlayer = document.getElementById('score-player');
    this.scoreEnemy = document.getElementById('score-enemy');
    this.pipsPlayer = Array.from(document.querySelectorAll('#pips-player i'));
    this.pipsEnemy = Array.from(document.querySelectorAll('#pips-enemy i'));
    this.matchModeLabel = document.getElementById('match-mode-label');
    this.scoreTargetLabel = document.getElementById('score-target-label');
    this.turfTimerEl = document.getElementById('turf-timer');
    this.turfBarWrap = document.getElementById('turf-bar-wrap');
    this.turfFillPlayer = document.getElementById('turf-fill-player');
    this.turfFillEnemy = document.getElementById('turf-fill-enemy');
    this.turfPctPlayer = document.getElementById('turf-pct-player');
    this.turfPctEnemy = document.getElementById('turf-pct-enemy');
    this.enemyLabel = document.getElementById('enemy-label');

    this.hpCard = document.getElementById('hp-card');
    this.hpValue = document.getElementById('hp-value');
    this.hpBarFill = document.getElementById('hp-bar-fill');
    this.hpBarGhost = document.getElementById('hp-bar-ghost');

    this.gravityCard = document.getElementById('gravity-card');
    this.gravityCube = document.getElementById('gravity-cube');
    this.gravityArrow = document.getElementById('gravity-dir-arrow');
    this.gravitySurface = document.getElementById('gravity-surface-name');
    this.gravityCdText = document.getElementById('gravity-cd-text');
    this.gravityCdCircle = document.getElementById('gravity-cd-circle');
    this.dodgeMiniRow = document.querySelector('.dodge-mini-row');
    this.dodgeBarFill = document.getElementById('dodge-bar-fill');
    this.dodgeCdText = document.getElementById('dodge-cd-text');

    this.hudBottomRight = document.getElementById('hud-bottom-right');
    this.weaponInfoCard = document.getElementById('weapon-info-card');
    this.activeWeaponUse = document.getElementById('active-weapon-use');
    this.weaponName = document.getElementById('weapon-name');
    this.weaponAbilityName = document.getElementById('weapon-ability-name');
    this.weaponAbilityDesc = document.getElementById('weapon-ability-desc');
    this.weaponBounceBadge = document.getElementById('weapon-bounce-badge');
    this.weaponSlots = Array.from(document.querySelectorAll('.w-slot'));
    this.loadoutIds = [...DEFAULT_LOADOUT];

    this.hitMarker = document.getElementById('hit-marker');
    this.feedbackBanner = document.getElementById('feedback-banner');
    this.killBanner = document.getElementById('kill-banner');
    this.killFeedEl = document.getElementById('kill-feed');
    this.scopeOverlay = document.getElementById('scope-overlay');
    this.crosshair = document.getElementById('crosshair');
    this.damageFlash = document.getElementById('damage-flash');
    this.gravityFlash = document.getElementById('gravity-flash');
    this.lowHpVignette = document.getElementById('low-hp-vignette');
    this.damageNumbersLayer = document.getElementById('damage-numbers-layer');
    this.damageDirLayer = document.getElementById('damage-dir-layer');
    this.resumeHint = document.getElementById('resume-hint');

    // 試合開始演出要素
    this.introOverlay = document.getElementById('intro-overlay');
    this.introGoFlash = document.getElementById('intro-go-flash');
    this.introFlythrough = document.getElementById('intro-flythrough');
    this.introFlyStage = document.getElementById('intro-fly-stage');
    this.introFlySub = document.getElementById('intro-fly-sub');
    this.introFlyBar = document.getElementById('intro-fly-bar');
    this.introFlySkip = document.getElementById('intro-fly-skip');
    this.introVsCard = document.getElementById('intro-vs-card');
    this.introStageName = document.getElementById('intro-stage-name');
    this.introRulePill = document.getElementById('intro-rule-pill');
    this.introPCard = document.getElementById('intro-p-card');
    this.introPName = document.getElementById('intro-p-name');
    this.introPColorName = document.getElementById('intro-p-color-name');
    this.introECard = document.getElementById('intro-e-card');
    this.introEName = document.getElementById('intro-e-name');
    this.introEColorName = document.getElementById('intro-e-color-name');
    this.introCountdown = document.getElementById('intro-countdown');

    // リザルト＆統計＆ベストショット要素
    this.resultBadge = document.getElementById('result-badge');
    this.resultScore = document.getElementById('result-score');
    this.resultDetail = document.getElementById('result-detail');
    this.statAccuracy = document.getElementById('stat-accuracy');
    this.statAvgBounce = document.getElementById('stat-avg-bounce');
    this.statMaxBounce = document.getElementById('stat-max-bounce');
    this.statHeadshots = document.getElementById('stat-headshots');
    this.statTurfPct = document.getElementById('stat-turf-pct');
    this.statZeroBlocks = document.getElementById('stat-zero-blocks');
    this.resultBestShot = document.getElementById('result-best-shot');
    this.bestShotUse = document.getElementById('best-shot-use');
    this.bestShotTitle = document.getElementById('best-shot-title');
    this.bestShotMeta = document.getElementById('best-shot-meta');

    this.onlineStatus = document.getElementById('online-status');
    this.hostCodeBox = document.getElementById('host-code-box');
    this.hostCodeValue = document.getElementById('host-code-value');
    this.joinCodeInput = document.getElementById('join-code-input');

    // 画面遷移一元管理状態
    this._currentScreen = 'home';
    this._screenSeq = 0;
    this._screenTimer = null;
    this._staggerCleanTimer = null;
    this._overlayHideTimer = null;

    this._prevPlayerScore = 0;
    this._prevEnemyScore = 0;
    this._prevHp = PLAYER_CFG.MAX_HP;
    this._hpTargetPct = 100;
    this._hpGhostPct = 100;
    this._hpGhostDelayTimer = 0;
    this._prevSurfaceName = 'FLOOR';
    this._wasCooling = false;
    this._wasDodgeCooling = false;

    // ナワバリゲージ滑らか補間＆残り10秒秒切り替わり追跡
    this._turfTargetPlayer = 50;
    this._turfTargetEnemy = 50;
    this._turfDisplayPlayer = 50;
    this._turfDisplayEnemy = 50;
    this._turfLastUrgentSec = -1;

    // キルフィードキュー
    this._killFeedItems = [];

    // リザルト統計カウントアップ状態
    this._resultCountActive = false;
    this._resultCountElapsed = 0;
    this._resultTargetStats = null;

    this._hitTimer = 0;
    this._feedbackTimer = 0;
    this._killTimer = 0;
    this._dmgFlashTimer = 0;
    this._gravFlashTimer = 0;
    this._recoilTimer = 0;

    // 低HP演出＆キル彩度ブースト状態
    this._lowHpActive = false;
    this._lowHpIntensity = 0;
    this._lowHpPhase = 0;
    this._killSatTimer = 0;
    this._killSatApplied = false;

    // ワールド空間ダメージ数字プール（DOM事前生成で毎フレーム生成ゼロ）
    this._dmgNumPool = [];
    this._dmgNumCursor = 0;
    if (this.damageNumbersLayer) {
      for (let i = 0; i < HUD_VFX_CFG.DMG_NUM_POOL; i++) {
        const el = document.createElement('div');
        el.className = 'dmg-num hidden';
        const tagEl = document.createElement('span');
        tagEl.className = 'dmg-bounce-tag';
        const valEl = document.createElement('span');
        valEl.className = 'dmg-val';
        el.appendChild(tagEl);
        el.appendChild(valEl);
        this.damageNumbersLayer.appendChild(el);
        this._dmgNumPool.push({
          active: false,
          el,
          tagEl,
          valEl,
          worldPos: new THREE.Vector3(),
          offsetX: 0,
          life: 0,
          maxLife: HUD_VFX_CFG.DMG_NUM_LIFE,
          ageSinceHit: 0,
          totalDamage: 0,
          maxBounces: 0,
          hitCount: 0,
          isZero: false,
          isHead: false,
          isKill: false,
          targetKey: 'enemy',
          popTimer: 0,
        });
      }
    }

    // 被弾方向インジケーター弧プール
    this._dirArcPool = [];
    this._dirArcCursor = 0;
    if (this.damageDirLayer) {
      for (let i = 0; i < HUD_VFX_CFG.DIR_ARC_POOL; i++) {
        const { svg, path, arrow } = createDirArcSvg();
        this.damageDirLayer.appendChild(svg);
        this._dirArcPool.push({
          active: false,
          svg,
          path,
          arrow,
          fromDirWorld: new THREE.Vector3(0, 0, -1),
          life: 0,
          maxLife: HUD_VFX_CFG.DIR_ARC_LIFE,
        });
      }
    }
  }

  _triggerClassOnce(el, cls, durationMs = 260) {
    if (!el) return;
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    setTimeout(() => el.classList.remove(cls), durationMs);
  }

  _getSectionEl(name) {
    if (name === 'home') return this.menuHome;
    if (name === 'online') return this.menuOnline;
    if (name === 'loadout') return this.menuLoadout;
    if (name === 'pause') return this.menuPause;
    if (name === 'settings') return this.menuSettings;
    if (name === 'result') return this.menuResult;
    return null;
  }

  _allSections() {
    return [
      this.menuHome,
      this.menuOnline,
      this.menuLoadout,
      this.menuPause,
      this.menuSettings,
      this.menuResult,
    ].filter(Boolean);
  }

  _applyStaggerEnter(sectionEl) {
    if (!sectionEl) return;
    if (this._staggerCleanTimer) {
      clearTimeout(this._staggerCleanTimer);
      this._staggerCleanTimer = null;
    }
    sectionEl.classList.remove('is-exiting', 'is-entering');
    const children = Array.from(sectionEl.children);
    children.forEach((child, idx) => {
      child.style.setProperty('--stagger-i', String(Math.min(idx, 10)));
    });
    void sectionEl.offsetWidth;
    sectionEl.classList.add('is-entering');
    const totalMs = Math.min(children.length, 10) * 32 + 340;
    this._staggerCleanTimer = setTimeout(() => {
      sectionEl.classList.remove('is-entering');
      this._staggerCleanTimer = null;
    }, totalMs);
  }

  setHudFaded(faded) {
    if (!this.hud) return;
    this.hud.classList.toggle('is-hud-fading', Boolean(faded));
  }

  setHudScale(scale) {
    const s = Math.min(1.25, Math.max(0.75, Number(scale) || 1.0));
    document.documentElement.style.setProperty('--hud-scale', s.toFixed(2));
  }

  showScreen(name) {
    const prevScreen = this._currentScreen;
    this._currentScreen = name;
    this._screenSeq += 1;
    const seq = this._screenSeq;

    if (this._screenTimer) {
      clearTimeout(this._screenTimer);
      this._screenTimer = null;
    }
    if (this._overlayHideTimer) {
      clearTimeout(this._overlayHideTimer);
      this._overlayHideTimer = null;
    }

    const reduced = prefersReducedMotion();
    const exitMs = reduced ? 40 : HUD_VFX_CFG.SCREEN_EXIT_MS;
    const overlayMs = reduced ? 50 : HUD_VFX_CFG.OVERLAY_HIDE_MS;

    if (name === 'playing') {
      this.hud.classList.remove('hidden');
      this.hud.classList.add('is-hud-fading');
      requestAnimationFrame(() => {
        if (this._screenSeq === seq) this.hud.classList.remove('is-hud-fading');
      });

      if (!this.menuOverlay.classList.contains('hidden')) {
        this.menuOverlay.classList.add('is-overlay-hidden');
        this._overlayHideTimer = setTimeout(() => {
          if (this._screenSeq !== seq) return;
          this.menuOverlay.classList.add('hidden');
          this.menuOverlay.classList.remove('is-overlay-hidden', 'is-loadout', 'is-result');
          for (const sec of this._allSections()) {
            sec.classList.add('hidden');
            sec.classList.remove('is-exiting', 'is-entering');
          }
        }, overlayMs);
      }
      return;
    }

    // HUD 表示可否
    const keepHudVisible = name === 'pause';
    if (keepHudVisible) {
      this.hud.classList.remove('hidden', 'is-hud-fading');
    } else if (name === 'result') {
      // リザルト画面では3Dポーズを引き立てるため戦闘HUDは隠す
      this.hud.classList.add('hidden');
    } else {
      this.hud.classList.add('hidden');
    }

    const prevEl = prevScreen !== 'playing' && prevScreen !== name ? this._getSectionEl(prevScreen) : null;
    const nextEl = this._getSectionEl(name);
    const wasOverlayHidden = this.menuOverlay.classList.contains('hidden') || this.menuOverlay.classList.contains('is-overlay-hidden');

    const revealNext = () => {
      if (this._screenSeq !== seq) return;
      for (const sec of this._allSections()) {
        if (sec !== nextEl) {
          sec.classList.add('hidden');
          sec.classList.remove('is-exiting', 'is-entering');
        }
      }
      this.menuOverlay.classList.toggle('is-loadout', name === 'loadout');
      this.menuOverlay.classList.toggle('is-result', name === 'result');
      if (nextEl) {
        nextEl.classList.remove('hidden');
        this._applyStaggerEnter(nextEl);
      }
    };

    if (wasOverlayHidden) {
      // オーバーレイ自体が非表示から登場する場合
      this.menuOverlay.classList.remove('hidden');
      this.menuOverlay.classList.add('is-overlay-hidden');
      revealNext();
      requestAnimationFrame(() => {
        if (this._screenSeq === seq) {
          this.menuOverlay.classList.remove('is-overlay-hidden');
        }
      });
    } else if (prevEl && !prevEl.classList.contains('hidden')) {
      // 旧セクションをフェード＋縮小で退場させてから新セクションを stagger 出現
      prevEl.classList.remove('is-entering');
      prevEl.classList.add('is-exiting');
      this._screenTimer = setTimeout(revealNext, exitMs);
    } else {
      revealNext();
    }
  }

  refreshKeybindLabels(kb) {
    document.querySelectorAll('[data-bind-label]').forEach((el) => {
      const action = el.getAttribute('data-bind-label');
      if (action === 'moveGroup') {
        el.textContent = `${kb.getLabel('moveForward')}${kb.getLabel('moveLeft')}${kb.getLabel('moveBackward')}${kb.getLabel('moveRight')}`;
      } else {
        el.textContent = kb.getLabel(action);
      }
    });
  }

  setModeInfo(modeLabel, enemyName) {
    this.matchModeLabel.textContent = modeLabel;
    this.enemyLabel.textContent = enemyName;
  }

  /**
   * パステルカラーをHUDへ反映＋自分のパステル色の反対色（補色）を低HPビネットへ設定
   */
  setTeamColors(playerCol, enemyCol) {
    if (!this.topHudStack || !playerCol || !enemyCol) return;
    this.topHudStack.style.setProperty('--p-col', playerCol.css);
    this.topHudStack.style.setProperty('--p-dark', playerCol.darkCss);
    this.topHudStack.style.setProperty('--e-col', enemyCol.css);
    this.topHudStack.style.setProperty('--e-dark', enemyCol.darkCss);

    if (this.lowHpVignette && typeof playerCol.hue === 'number') {
      const compHue = (playerCol.hue + 180) % 360;
      this.lowHpVignette.style.setProperty('--low-hp-col', `hsla(${compHue}, 76%, 60%, 0.44)`);
      this.lowHpVignette.style.setProperty('--low-hp-edge', `hsla(${compHue}, 82%, 44%, 0.66)`);
    }
  }

  setRuleDisplay(rule) {
    const isTurf = rule === 'turf';
    if (this.turfBarWrap) this.turfBarWrap.classList.toggle('hidden', !isTurf);
    if (this.turfTimerEl) this.turfTimerEl.classList.toggle('hidden', !isTurf);
    if (this.scoreTargetLabel) this.scoreTargetLabel.classList.toggle('hidden', isTurf);
    this.pipsPlayer.forEach((p) => { p.parentElement.classList.toggle('hidden', isTurf); });
    this.pipsEnemy.forEach((p) => { p.parentElement.classList.toggle('hidden', isTurf); });
  }

  setTurfProgress(timeLeftSec, playerPct, enemyPct, immediate = false) {
    if (this.turfTimerEl) {
      const t = Math.max(0, Math.ceil(timeLeftSec));
      const m = Math.floor(t / 60);
      const s = t % 60;
      this.turfTimerEl.textContent = `${m}:${String(s).padStart(2, '0')}`;
      const isUrgent = t <= 10 && t > 0;
      this.turfTimerEl.classList.toggle('urgent', isUrgent);
      if (isUrgent && t !== this._turfLastUrgentSec) {
        this._turfLastUrgentSec = t;
        this._triggerClassOnce(this.turfTimerEl, 'tick-pop', 300);
      } else if (!isUrgent) {
        this._turfLastUrgentSec = -1;
      }
    }

    this._turfTargetPlayer = Math.max(0, Math.min(100, playerPct));
    this._turfTargetEnemy = Math.max(0, Math.min(100, enemyPct));
    if (immediate) {
      this._turfDisplayPlayer = this._turfTargetPlayer;
      this._turfDisplayEnemy = this._turfTargetEnemy;
      this._renderTurfGauge();
    }
  }

  _renderTurfGauge() {
    if (this.turfFillPlayer) this.turfFillPlayer.style.width = `${this._turfDisplayPlayer.toFixed(2)}%`;
    if (this.turfFillEnemy) this.turfFillEnemy.style.width = `${this._turfDisplayEnemy.toFixed(2)}%`;
    if (this.turfPctPlayer) this.turfPctPlayer.textContent = `${this._turfDisplayPlayer.toFixed(1)}%`;
    if (this.turfPctEnemy) this.turfPctEnemy.textContent = `${this._turfDisplayEnemy.toFixed(1)}%`;
  }

  setScores(playerScore, enemyScore) {
    this.scorePlayer.textContent = String(playerScore);
    this.scoreEnemy.textContent = String(enemyScore);

    this.pipsPlayer.forEach((pip, idx) => pip.classList.toggle('lit', idx < playerScore));
    this.pipsEnemy.forEach((pip, idx) => pip.classList.toggle('lit', idx < enemyScore));

    if (playerScore > this._prevPlayerScore) {
      this._triggerClassOnce(this.scorePlayer, 'bump', 240);
    }
    if (enemyScore > this._prevEnemyScore) {
      this._triggerClassOnce(this.scoreEnemy, 'bump', 240);
    }
    this._prevPlayerScore = playerScore;
    this._prevEnemyScore = enemyScore;
  }

  setHp(hp) {
    const v = Math.max(0, Math.round(hp));
    const pctNum = (v / PLAYER_CFG.MAX_HP) * 100;
    const pct = `${pctNum}%`;
    this.hpValue.textContent = String(v);
    this.hpBarFill.style.width = pct;
    this.hpBarFill.classList.toggle('low', v <= HUD_VFX_CFG.LOW_HP_THRESHOLD);

    this._hpTargetPct = pctNum;
    if (v < this._prevHp) {
      this._triggerClassOnce(this.hpCard, 'shake', 280);
      // 格闘ゲーム式の白い遅延バー：少し溜めてから滑らかに追従
      this._hpGhostDelayTimer = HUD_VFX_CFG.HP_GHOST_DELAY;
      if (this._hpGhostPct < pctNum) this._hpGhostPct = pctNum;
    } else {
      // 回復・リスポーン時は即座に同期
      this._hpGhostPct = pctNum;
      this._hpGhostDelayTimer = 0;
      if (this.hpBarGhost) this.hpBarGhost.style.width = pct;
    }
    this._prevHp = v;
  }

  /**
   * 低HPビネットの状態更新（HP 35%以下＆生存＆プレイ中のみ表示）
   */
  setLowHpState(hp, alive, active) {
    const isLow = Boolean(active && alive && hp > 0 && hp <= HUD_VFX_CFG.LOW_HP_THRESHOLD);
    this._lowHpActive = isLow;
    this._lowHpIntensity = isLow
      ? THREE.MathUtils.clamp((HUD_VFX_CFG.LOW_HP_THRESHOLD - hp) / (HUD_VFX_CFG.LOW_HP_THRESHOLD - 5), 0.2, 1.0)
      : 0;
    if (!isLow && this.lowHpVignette) {
      this.lowHpVignette.style.opacity = '0';
    }
    return { active: isLow, intensity: this._lowHpIntensity };
  }

  resetCooldownTrackers() {
    this._wasCooling = false;
    this._wasDodgeCooling = false;
  }

  setGravity(upVec, cooldownRemaining, maxCooldown = PLAYER_CFG.GRAVITY_COOLDOWN, allowReadyCue = true) {
    const info = getGravityLabel(upVec);
    this.gravityArrow.textContent = info.arrow;
    this.gravitySurface.textContent = info.name;

    if (info.name !== this._prevSurfaceName) {
      this._prevSurfaceName = info.name;
      this._triggerClassOnce(this.gravityCube, 'spin', 340);
    }

    const ratio = Math.max(0, Math.min(1, cooldownRemaining / maxCooldown));
    this.gravityCdCircle.style.strokeDashoffset = String(RING_CIRCUMFERENCE * ratio);

    const isCooling = cooldownRemaining > 0.02;
    if (this.gravityCard) {
      this.gravityCard.classList.toggle('is-cooling', isCooling);
    }

    if (!isCooling) {
      this.gravityCdText.textContent = 'READY';
      this.gravityCdText.classList.remove('cooling');
      if (this._wasCooling) {
        this._triggerClassOnce(this.gravityCube, 'spin', 340);
        if (allowReadyCue) {
          this._triggerClassOnce(this.gravityCard, 'just-ready', 580);
          sound.playCooldownReady('gravity');
        }
      }
    } else {
      this.gravityCdText.textContent = `${cooldownRemaining.toFixed(1)}s`;
      this.gravityCdText.classList.add('cooling');
    }
    this._wasCooling = isCooling;
  }

  setDodge(cooldownRemaining, maxCooldown = 1.4, allowReadyCue = true) {
    if (!this.dodgeBarFill || !this.dodgeCdText) return;
    const readyRatio = Math.max(0, Math.min(1, 1 - cooldownRemaining / maxCooldown));
    this.dodgeBarFill.style.width = `${readyRatio * 100}%`;
    const cooling = cooldownRemaining > 0.03;
    this.dodgeCdText.textContent = cooling ? `${cooldownRemaining.toFixed(1)}s` : 'READY';
    this.dodgeCdText.classList.toggle('cooling', cooling);
    if (!cooling && this._wasDodgeCooling && allowReadyCue) {
      this._triggerClassOnce(this.dodgeMiniRow, 'just-ready', 500);
      sound.playCooldownReady('dodge');
    }
    this._wasDodgeCooling = cooling;
  }

  setLoadout(weaponIds) {
    this.loadoutIds = Array.isArray(weaponIds) && weaponIds.length > 0
      ? weaponIds.slice(0, 3)
      : [...DEFAULT_LOADOUT];

    this.weaponSlots.forEach((slotEl, idx) => {
      const wId = this.loadoutIds[idx] || DEFAULT_LOADOUT[idx];
      const w = getWeaponById(wId);
      slotEl.setAttribute('data-weapon-id', w.id);
      const useEl = slotEl.querySelector('.w-icon use');
      if (useEl) useEl.setAttribute('href', WEAPON_ICON_MAP[w.id] || '#toy-gun-ar');
      const labelEl = slotEl.querySelector('.w-label');
      if (labelEl) labelEl.textContent = w.shortName;
      const bounceWrap = slotEl.querySelector('.w-bounces');
      if (bounceWrap) {
        bounceWrap.setAttribute('title', `Max ${w.maxBounces} Bounces`);
        bounceWrap.innerHTML = '<i></i>'.repeat(w.maxBounces);
      }
    });
  }

  setWeapon(slotIndex) {
    const wId = this.loadoutIds[slotIndex] || this.loadoutIds[0] || DEFAULT_LOADOUT[0];
    const w = getWeaponById(wId);
    this.weaponName.textContent = w.name;
    if (this.weaponAbilityName) this.weaponAbilityName.textContent = w.abilityName || '';
    if (this.weaponAbilityDesc) this.weaponAbilityDesc.textContent = w.abilityDesc || '';
    this.weaponBounceBadge.textContent = `MAX ${w.maxBounces} BOUNCE`;
    if (this.activeWeaponUse) {
      this.activeWeaponUse.setAttribute('href', WEAPON_ICON_MAP[w.id] || '#toy-gun-ar');
    }
    if (this.hudBottomRight) {
      this.hudBottomRight.setAttribute('data-weapon-id', w.id);
    }
    this._triggerClassOnce(this.weaponInfoCard, 'pop', 180);
    this.weaponSlots.forEach((el, idx) => {
      el.classList.toggle('active', idx === slotIndex);
    });
  }

  pulseCrosshair() {
    if (!this.crosshair) return;
    this.crosshair.classList.add('recoil');
    this._recoilTimer = 0.09;
  }

  setScope(active) {
    this.scopeOverlay.classList.toggle('hidden', !active);
    this.crosshair.classList.toggle('hidden', active);
  }

  setResumeHint(visible) {
    this.resumeHint.classList.toggle('hidden', !visible);
  }

  /**
   * 5種差別化ヒットマーカー（'zero' | 'bounce' | 'multi' | 'head' | 'kill'）
   */
  showHitMarker(type = 'bounce', text = '', color = '#18dcff') {
    if (this.hitMarker) {
      this.hitMarker.className = 'hidden';
      void this.hitMarker.offsetWidth;
      this.hitMarker.className = '';
      if (type === 'zero') {
        this.hitMarker.classList.add('hit-zero');
        this._hitTimer = 0.18;
      } else if (type === 'kill') {
        this.hitMarker.classList.add('hit-kill');
        this._hitTimer = 0.34;
      } else if (type === 'head') {
        this.hitMarker.classList.add('hit-head');
        this._hitTimer = 0.26;
      } else if (type === 'multi') {
        this.hitMarker.classList.add('hit-multi');
        this._hitTimer = 0.26;
      } else {
        this.hitMarker.classList.add('hit-bounce');
        this._hitTimer = 0.21;
      }
    }

    if (text && this.feedbackBanner) {
      this.feedbackBanner.classList.add('hidden');
      void this.feedbackBanner.offsetWidth;
      this.feedbackBanner.textContent = text;
      this.feedbackBanner.style.setProperty('--fb', type === 'zero' ? '#a6b1c4' : color);
      this.feedbackBanner.classList.remove('hidden');
      this._feedbackTimer = type === 'zero' ? 0.72 : 0.95;
    }
  }

  /**
   * ワールド空間フローティングダメージ数字（反射回数アイコン付き・連続命中合算）
   */
  spawnDamageNumber({
    worldPos,
    damage = 0,
    bounces = 1,
    zone = 'body',
    isKill = false,
    colorCss = '#72e8b7',
    targetKey = 'enemy',
  }) {
    if (!worldPos || this._dmgNumPool.length === 0) return;

    const isZero = bounces === 0 || damage <= 0;
    const isHead = zone === 'head';

    // 連続命中の合算（0反射は合算しない）
    let slot = null;
    if (!isZero) {
      for (let i = 0; i < this._dmgNumPool.length; i++) {
        const cand = this._dmgNumPool[i];
        if (
          cand.active &&
          !cand.isZero &&
          cand.targetKey === targetKey &&
          cand.ageSinceHit <= HUD_VFX_CFG.DMG_NUM_MERGE_WINDOW
        ) {
          slot = cand;
          break;
        }
      }
    }

    if (slot) {
      slot.totalDamage += damage;
      slot.maxBounces = Math.max(slot.maxBounces, bounces);
      slot.hitCount += 1;
      slot.isHead = slot.isHead || isHead;
      slot.isKill = slot.isKill || isKill;
      slot.worldPos.lerp(worldPos, 0.55);
      slot.maxLife = HUD_VFX_CFG.DMG_NUM_LIFE;
      slot.life = slot.maxLife;
      slot.ageSinceHit = 0;
      slot.popTimer = 0.16;
    } else {
      // プールから空きまたは最古のスロットを取得
      for (let i = 0; i < this._dmgNumPool.length; i++) {
        const idx = (this._dmgNumCursor + i) % this._dmgNumPool.length;
        if (!this._dmgNumPool[idx].active) {
          slot = this._dmgNumPool[idx];
          this._dmgNumCursor = (idx + 1) % this._dmgNumPool.length;
          break;
        }
      }
      if (!slot) {
        slot = this._dmgNumPool[this._dmgNumCursor % this._dmgNumPool.length];
        this._dmgNumCursor = (this._dmgNumCursor + 1) % this._dmgNumPool.length;
      }

      slot.active = true;
      slot.targetKey = targetKey;
      slot.isZero = isZero;
      slot.totalDamage = isZero ? 0 : damage;
      slot.maxBounces = bounces;
      slot.hitCount = 1;
      slot.isHead = isHead;
      slot.isKill = isKill;
      slot.worldPos.copy(worldPos);
      slot.offsetX = (Math.random() - 0.5) * 26;
      slot.maxLife = isZero ? HUD_VFX_CFG.DMG_NUM_ZERO_LIFE : HUD_VFX_CFG.DMG_NUM_LIFE;
      slot.life = slot.maxLife;
      slot.ageSinceHit = 0;
      slot.popTimer = 0.16;
    }

    // テキスト＆クラス更新
    slot.tagEl.textContent = slot.isZero ? '↺0' : `↺×${slot.maxBounces}`;
    slot.valEl.textContent = String(slot.totalDamage);
    slot.el.style.color = slot.isZero ? '#bfc8d8' : colorCss;
    slot.el.className = 'dmg-num';
    if (slot.isZero) slot.el.classList.add('is-zero');
    else {
      if (slot.maxBounces >= 2) slot.el.classList.add('is-multi');
      if (slot.isHead) slot.el.classList.add('is-head');
      if (slot.isKill) slot.el.classList.add('is-kill');
    }
  }

  /**
   * 重力対応の被弾方向インジケーター（反射後の最終入射方向から弧を表示）
   */
  showDamageDirection({ incomingDirWorld, colorCss = '#ff4d6d', isHead = false }) {
    if (!incomingDirWorld || this._dirArcPool.length === 0) return;
    if (incomingDirWorld.lengthSq() < 1e-6) return;

    let slot = null;
    for (let i = 0; i < this._dirArcPool.length; i++) {
      const idx = (this._dirArcCursor + i) % this._dirArcPool.length;
      if (!this._dirArcPool[idx].active) {
        slot = this._dirArcPool[idx];
        this._dirArcCursor = (idx + 1) % this._dirArcPool.length;
        break;
      }
    }
    if (!slot) {
      slot = this._dirArcPool[this._dirArcCursor % this._dirArcPool.length];
      this._dirArcCursor = (this._dirArcCursor + 1) % this._dirArcPool.length;
    }

    slot.active = true;
    // 攻撃が飛んできた元方向（入射進行方向の逆ベクトル）を保存
    slot.fromDirWorld.copy(incomingDirWorld).negate().normalize();
    slot.maxLife = isHead ? HUD_VFX_CFG.DIR_ARC_LIFE * 1.15 : HUD_VFX_CFG.DIR_ARC_LIFE;
    slot.life = slot.maxLife;
    const strokeCol = isHead ? '#ffd438' : colorCss;
    slot.path.setAttribute('stroke', strokeCol);
    slot.arrow.setAttribute('fill', strokeCol);
    slot.svg.classList.remove('hidden');
  }

  /**
   * キル時の一瞬の彩度アップ演出をトリガー
   */
  triggerKillSaturationBoost() {
    this._killSatTimer = HUD_VFX_CFG.KILL_SAT_DURATION;
  }

  /**
   * キルバナー（文字列の従来呼び出し＆反射回数・HS・武器名付きオブジェクト両対応）
   */
  showKillBanner(payload, color = '#fbbd23') {
    if (!this.killBanner) return;
    this.killBanner.classList.add('hidden');
    this.killBanner.classList.remove('is-victim');
    void this.killBanner.offsetWidth;

    if (typeof payload === 'string') {
      this.killBanner.innerHTML = `<div class="kb-title">${payload}</div>`;
      this.killBanner.style.setProperty('--kb', color);
    } else if (payload && typeof payload === 'object') {
      const col = payload.color || color;
      this.killBanner.style.setProperty('--kb', col);
      if (payload.isVictim) this.killBanner.classList.add('is-victim');

      const chips = [];
      if (typeof payload.bounces === 'number' && payload.bounces > 0) {
        const multiCls = payload.bounces >= 2 ? ' is-multi' : '';
        chips.push(`<span class="kb-chip${multiCls}">↺ ${payload.bounces}x ${payload.bounces >= 2 ? 'BANK' : 'RICOCHET'}</span>`);
      }
      if (payload.zone === 'head') {
        chips.push('<span class="kb-chip is-head">✦ HEADSHOT</span>');
      } else if (payload.zone === 'splash') {
        chips.push('<span class="kb-chip">SPLASH</span>');
      }
      if (payload.weaponName) {
        chips.push(`<span class="kb-chip is-weapon">${payload.weaponName}</span>`);
      }

      const tagsHtml = chips.length > 0 ? `<div class="kb-tags">${chips.join('')}</div>` : '';
      this.killBanner.innerHTML = `<div class="kb-title">${payload.title || 'SPLAT!'}</div>${tagsHtml}`;
    }

    this.killBanner.classList.remove('hidden');
    this._killTimer = 2.05;
  }

  flashDamage() {
    this.damageFlash.style.opacity = '1';
    this._dmgFlashTimer = 0.22;
  }

  flashGravity() {
    this.gravityFlash.style.opacity = '1';
    this._gravFlashTimer = 0.24;
  }

  /**
   * リスポーン・リマッチ・タイトル復帰時に戦闘VFX（数字・方向弧・低HP・彩度ブースト等）を完全リセット
   */
  clearCombatVfx() {
    this._hitTimer = 0;
    this._feedbackTimer = 0;
    this._dmgFlashTimer = 0;
    this._gravFlashTimer = 0;
    this._lowHpActive = false;
    this._lowHpIntensity = 0;
    this._lowHpPhase = 0;
    this._killSatTimer = 0;

    if (this.hitMarker) this.hitMarker.classList.add('hidden');
    if (this.feedbackBanner) this.feedbackBanner.classList.add('hidden');
    if (this.damageFlash) this.damageFlash.style.opacity = '0';
    if (this.gravityFlash) this.gravityFlash.style.opacity = '0';
    if (this.lowHpVignette) this.lowHpVignette.style.opacity = '0';
    if (this.gameContainer && this._killSatApplied) {
      this.gameContainer.style.filter = '';
      this._killSatApplied = false;
    }

    for (const d of this._dmgNumPool) {
      d.active = false;
      d.el.classList.add('hidden');
    }
    for (const a of this._dirArcPool) {
      a.active = false;
      a.svg.classList.add('hidden');
    }
  }

  // ===== 右上キルフィード =====
  pushKillFeed({
    killerName = 'YOU',
    killerColorCss = '#72e8b7',
    victimName = 'NPC',
    victimColorCss = '#ff9eb5',
    weaponId = 'ar',
    bounces = 1,
    zone = 'body',
  }) {
    if (!this.killFeedEl) return;
    const iconHref = WEAPON_ICON_MAP[weaponId] || '#toy-gun-ar';
    const item = document.createElement('div');
    item.className = 'kf-item';
    const multiCls = bounces >= 2 ? ' is-multi' : '';
    const hsHtml = zone === 'head' ? '<span class="kf-hs">HS</span>' : '';
    const bounceHtml = bounces > 0 ? `<span class="kf-bounce${multiCls}">↺×${bounces}</span>` : '';
    item.innerHTML = `
      <span class="kf-name"><span class="kf-dot" style="background:${killerColorCss}"></span>${killerName}</span>
      <span class="kf-gun-wrap"><svg class="kf-gun-svg" viewBox="0 0 124 64" aria-hidden="true"><use href="${iconHref}"></use></svg></span>
      ${bounceHtml}${hsHtml}
      <span class="kf-name"><span class="kf-dot" style="background:${victimColorCss}"></span>${victimName}</span>
    `;
    this.killFeedEl.appendChild(item);
    this._killFeedItems.push({ el: item, life: HUD_VFX_CFG.KILL_FEED_LIFE, leaving: false });

    while (this._killFeedItems.length > HUD_VFX_CFG.KILL_FEED_MAX) {
      const old = this._killFeedItems.shift();
      old.el.remove();
    }
  }

  clearKillFeed() {
    for (const entry of this._killFeedItems) {
      entry.el.remove();
    }
    this._killFeedItems.length = 0;
  }

  // ===== 試合開始演出（2秒フライスルー / VSカード / カウントダウン / GOフラッシュ） =====
  showIntroFlythrough({ stageName, subText, isOnline = false }) {
    if (!this.introOverlay || !this.introFlythrough) return;
    this.introOverlay.classList.remove('hidden');
    if (this.introVsCard) {
      this.introVsCard.classList.add('hidden');
      this.introVsCard.classList.remove('is-exiting');
    }
    if (this.introCountdown) this.introCountdown.classList.add('hidden');
    if (this.introGoFlash) this.introGoFlash.classList.remove('is-flashing');

    if (this.introFlyStage) this.introFlyStage.textContent = stageName || 'DREAM TOYLAND';
    if (this.introFlySub) this.introFlySub.textContent = subText || 'STAGE PREVIEW';
    if (this.introFlyBar) this.introFlyBar.style.width = '0%';
    if (this.introFlySkip) {
      this.introFlySkip.innerHTML = isOnline
        ? '<kbd>SPACE</kbd> / <kbd>CLICK</kbd> でVSカードへ（開始は同時同期）'
        : '<kbd>SPACE</kbd> / <kbd>CLICK</kbd> でスキップ';
    }
    this.introFlythrough.classList.remove('hidden');
  }

  setIntroFlythroughProgress(progress) {
    if (!this.introFlyBar) return;
    const pct = Math.max(0, Math.min(1, progress)) * 100;
    this.introFlyBar.style.width = `${pct.toFixed(1)}%`;
  }

  hideIntroFlythrough() {
    if (this.introFlythrough) this.introFlythrough.classList.add('hidden');
  }

  showIntroVsCard({ stageName, ruleText, playerName, playerCol, enemyName, enemyCol }) {
    if (!this.introOverlay || !this.introVsCard) return;
    this.introOverlay.classList.remove('hidden');
    if (this.introFlythrough) this.introFlythrough.classList.add('hidden');
    if (this.introCountdown) this.introCountdown.classList.add('hidden');
    if (this.introGoFlash) this.introGoFlash.classList.remove('is-flashing');

    if (this.introStageName) this.introStageName.textContent = stageName || 'DREAM TOYLAND';
    if (this.introRulePill) this.introRulePill.textContent = ruleText || 'RICOCHET BATTLE';
    if (this.introPName) this.introPName.textContent = playerName || 'YOU';
    if (this.introEName) this.introEName.textContent = enemyName || 'NPC';
    if (this.introPColorName && playerCol) this.introPColorName.textContent = playerCol.name;
    if (this.introEColorName && enemyCol) this.introEColorName.textContent = enemyCol.name;

    if (this.introPCard && playerCol) {
      this.introPCard.style.setProperty('--f-col', playerCol.css);
      this.introPCard.style.setProperty('--f-dark', playerCol.darkCss);
    }
    if (this.introECard && enemyCol) {
      this.introECard.style.setProperty('--f-col', enemyCol.css);
      this.introECard.style.setProperty('--f-dark', enemyCol.darkCss);
    }

    this.introVsCard.classList.remove('hidden', 'is-exiting');
    void this.introVsCard.offsetWidth;
  }

  hideIntroVsCard() {
    if (!this.introVsCard || this.introVsCard.classList.contains('hidden')) return;
    this.introVsCard.classList.add('is-exiting');
    setTimeout(() => {
      if (this.introVsCard && this.introVsCard.classList.contains('is-exiting')) {
        this.introVsCard.classList.add('hidden');
        this.introVsCard.classList.remove('is-exiting');
      }
    }, 260);
  }

  showIntroCountdown(label, isGo = false) {
    if (!this.introOverlay || !this.introCountdown) return;
    this.introOverlay.classList.remove('hidden');
    this.introCountdown.classList.add('hidden');
    this.introCountdown.classList.toggle('is-go', Boolean(isGo));
    this.introCountdown.textContent = String(label);
    void this.introCountdown.offsetWidth;
    this.introCountdown.classList.remove('hidden');
    if (isGo && this.introGoFlash) {
      this.introGoFlash.classList.remove('is-flashing');
      void this.introGoFlash.offsetWidth;
      this.introGoFlash.classList.add('is-flashing');
    }
  }

  hideIntroOverlay() {
    if (this.introFlythrough) this.introFlythrough.classList.add('hidden');
    if (this.introVsCard) {
      this.introVsCard.classList.add('hidden');
      this.introVsCard.classList.remove('is-exiting');
    }
    if (this.introCountdown) this.introCountdown.classList.add('hidden');
    if (this.introGoFlash) this.introGoFlash.classList.remove('is-flashing');
    if (this.introOverlay) this.introOverlay.classList.add('hidden');
  }

  _applyResultStatsDisplay(stats, progress = 1) {
    const t = Math.max(0, Math.min(1, progress));
    const ease = 1 - Math.pow(1 - t, 3);
    if (this.statAccuracy) this.statAccuracy.textContent = `${Math.round((stats.accuracyPct || 0) * ease)}%`;
    if (this.statAvgBounce) this.statAvgBounce.textContent = `${((stats.avgBounces || 0) * ease).toFixed(1)}回`;
    if (this.statMaxBounce) this.statMaxBounce.textContent = `${Math.round((stats.maxBounceKill || 0) * ease)}反射`;
    if (this.statHeadshots) this.statHeadshots.textContent = `${Math.round((stats.headshots || 0) * ease)}回`;
    if (this.statTurfPct) this.statTurfPct.textContent = `${((stats.turfPct || 0) * ease).toFixed(1)}%`;
    if (this.statZeroBlocks) this.statZeroBlocks.textContent = `${Math.round((stats.zeroBounceBlocks || 0) * ease)}回`;
  }

  showResult(won, playerScore, enemyScore, detailText, statsPayload = null) {
    this.resultBadge.textContent = won ? 'VICTORY!' : 'DEFEAT';
    this.resultBadge.classList.toggle('lose', !won);
    this.resultScore.textContent = `${playerScore} - ${enemyScore}`;
    this.resultDetail.textContent = detailText;

    const stats = statsPayload || {
      accuracyPct: 0,
      avgBounces: 0,
      maxBounceKill: 0,
      headshots: 0,
      turfPct: 0,
      zeroBounceBlocks: 0,
      bestShot: null,
    };

    // ベストショット表示
    if (this.resultBestShot) {
      const bs = stats.bestShot;
      if (bs) {
        this.resultBestShot.classList.remove('is-empty');
        if (this.bestShotUse) {
          this.bestShotUse.setAttribute('href', WEAPON_ICON_MAP[bs.weaponId] || '#toy-gun-ar');
        }
        const hsTag = bs.zone === 'head' ? ' ✦ HEADSHOT' : bs.zone === 'splash' ? ' ・ SPLASH' : '';
        if (this.bestShotTitle) {
          this.bestShotTitle.textContent = `${bs.bounces}x RICOCHET KILL${hsTag}`;
        }
        if (this.bestShotMeta) {
          this.bestShotMeta.textContent = `${bs.weaponName || 'TOY GUN'} で ${bs.damage} DMG の一撃！`;
        }
      } else {
        this.resultBestShot.classList.add('is-empty');
        if (this.bestShotUse) this.bestShotUse.setAttribute('href', '#toy-gun-ar');
        if (this.bestShotTitle) this.bestShotTitle.textContent = 'NO RICOCHET KILL YET';
        if (this.bestShotMeta) this.bestShotMeta.textContent = '壁や積み木で跳ね返してベストショットを狙おう！';
      }
    }

    // 統計カウントアップ開始（prefers-reduced-motion では即座に最終値）
    this._resultTargetStats = stats;
    if (prefersReducedMotion()) {
      this._resultCountActive = false;
      this._applyResultStatsDisplay(stats, 1);
    } else {
      this._resultCountActive = true;
      this._resultCountElapsed = 0;
      this._applyResultStatsDisplay(stats, 0);
    }

    this.showScreen('result');
  }

  setOnlineStatus(text, isError = false) {
    this.onlineStatus.textContent = text;
    this.onlineStatus.classList.toggle('error', isError);
  }

  setHostCode(code) {
    if (!code) {
      this.hostCodeBox.classList.add('hidden');
      return;
    }
    this.hostCodeValue.textContent = code;
    this.hostCodeBox.classList.remove('hidden');
  }

  update(dt, camera = null) {
    if (this._recoilTimer > 0) {
      this._recoilTimer -= dt;
      if (this._recoilTimer <= 0 && this.crosshair) {
        this.crosshair.classList.remove('recoil');
      }
    }
    if (this._hitTimer > 0) {
      this._hitTimer -= dt;
      if (this._hitTimer <= 0 && this.hitMarker) this.hitMarker.classList.add('hidden');
    }
    if (this._feedbackTimer > 0) {
      this._feedbackTimer -= dt;
      if (this._feedbackTimer <= 0 && this.feedbackBanner) this.feedbackBanner.classList.add('hidden');
    }
    if (this._killTimer > 0) {
      this._killTimer -= dt;
      if (this._killTimer <= 0 && this.killBanner) this.killBanner.classList.add('hidden');
    }
    if (this._dmgFlashTimer > 0) {
      this._dmgFlashTimer -= dt;
      if (this._dmgFlashTimer <= 0 && this.damageFlash) this.damageFlash.style.opacity = '0';
    }
    if (this._gravFlashTimer > 0) {
      this._gravFlashTimer -= dt;
      if (this._gravFlashTimer <= 0 && this.gravityFlash) this.gravityFlash.style.opacity = '0';
    }

    // 白い遅延HPバーのフレームレート非依存追従（格闘ゲーム式）
    if (this.hpBarGhost && this._hpGhostPct > this._hpTargetPct) {
      if (this._hpGhostDelayTimer > 0) {
        this._hpGhostDelayTimer = Math.max(0, this._hpGhostDelayTimer - dt);
      } else {
        const k = 1 - Math.exp(-HUD_VFX_CFG.HP_GHOST_SPEED * dt);
        this._hpGhostPct = THREE.MathUtils.lerp(this._hpGhostPct, this._hpTargetPct, k);
        if (Math.abs(this._hpGhostPct - this._hpTargetPct) < 0.15) {
          this._hpGhostPct = this._hpTargetPct;
        }
        this.hpBarGhost.style.width = `${this._hpGhostPct.toFixed(2)}%`;
      }
    }

    // ナワバリ塗り比率ゲージの滑らか推移
    if (this.turfBarWrap && !this.turfBarWrap.classList.contains('hidden')) {
      const diffP = Math.abs(this._turfDisplayPlayer - this._turfTargetPlayer);
      const diffE = Math.abs(this._turfDisplayEnemy - this._turfTargetEnemy);
      if (diffP > 0.02 || diffE > 0.02) {
        const alpha = 1 - Math.exp(-HUD_VFX_CFG.TURF_LERP_SPEED * dt);
        this._turfDisplayPlayer = THREE.MathUtils.lerp(this._turfDisplayPlayer, this._turfTargetPlayer, alpha);
        this._turfDisplayEnemy = THREE.MathUtils.lerp(this._turfDisplayEnemy, this._turfTargetEnemy, alpha);
        this._renderTurfGauge();
      }
    }

    // キルフィード寿命更新＆退場フェード
    if (this._killFeedItems.length > 0) {
      for (let i = this._killFeedItems.length - 1; i >= 0; i--) {
        const entry = this._killFeedItems[i];
        entry.life -= dt;
        if (entry.life <= 0.24 && !entry.leaving) {
          entry.leaving = true;
          entry.el.classList.add('is-leaving');
        }
        if (entry.life <= 0) {
          entry.el.remove();
          this._killFeedItems.splice(i, 1);
        }
      }
    }

    // リザルト統計カウントアップ更新
    if (this._resultCountActive && this._resultTargetStats) {
      this._resultCountElapsed += dt;
      const p = Math.min(1, this._resultCountElapsed / HUD_VFX_CFG.RESULT_COUNTUP_DURATION);
      this._applyResultStatsDisplay(this._resultTargetStats, p);
      if (p >= 1) {
        this._resultCountActive = false;
      }
    }

    // キル時の一瞬の彩度アップ（ヒットストップ直後までピークを保持してから滑らかに減衰）
    if (this._killSatTimer > 0 && this.gameContainer) {
      this._killSatTimer = Math.max(0, this._killSatTimer - dt);
      const elapsed = HUD_VFX_CFG.KILL_SAT_DURATION - this._killSatTimer;
      const fadeDur = Math.max(0.05, HUD_VFX_CFG.KILL_SAT_DURATION - HUD_VFX_CFG.KILL_SAT_HOLD);
      const env = elapsed < HUD_VFX_CFG.KILL_SAT_HOLD
        ? 1.0
        : Math.pow(Math.max(0, this._killSatTimer / fadeDur), 1.5);
      const reducedMult = prefersReducedMotion() ? 0.45 : 1.0;
      const sat = 1 + HUD_VFX_CFG.KILL_SAT_BOOST * reducedMult * env;
      const con = 1 + HUD_VFX_CFG.KILL_CONTRAST_BOOST * reducedMult * env;
      const bri = 1 + HUD_VFX_CFG.KILL_BRIGHTNESS_BOOST * reducedMult * env;
      if (this._killSatTimer > 0.001) {
        this.gameContainer.style.filter = `saturate(${sat.toFixed(3)}) contrast(${con.toFixed(3)}) brightness(${bri.toFixed(3)})`;
        this._killSatApplied = true;
      } else {
        this.gameContainer.style.filter = '';
        this._killSatApplied = false;
      }
    } else if (this._killSatApplied && this.gameContainer) {
      this.gameContainer.style.filter = '';
      this._killSatApplied = false;
    }

    // 低HPビネットの脈動更新
    if (this._lowHpActive && this.lowHpVignette) {
      const pulseSpeed = 4.2 + this._lowHpIntensity * 3.8;
      this._lowHpPhase += dt * pulseSpeed;
      const pulse = prefersReducedMotion()
        ? 0.5
        : 0.5 + 0.5 * Math.sin(this._lowHpPhase);
      const op =
        (HUD_VFX_CFG.LOW_HP_PULSE_MIN +
          (HUD_VFX_CFG.LOW_HP_PULSE_MAX - HUD_VFX_CFG.LOW_HP_PULSE_MIN) * pulse) *
        (0.55 + 0.45 * this._lowHpIntensity);
      this.lowHpVignette.style.opacity = op.toFixed(3);
    }

    // ワールド空間ダメージ数字の投影＆浮遊更新
    if (camera && this._dmgNumPool.length > 0) {
      const w = window.innerWidth;
      const h = window.innerHeight;
      for (let i = 0; i < this._dmgNumPool.length; i++) {
        const d = this._dmgNumPool[i];
        if (!d.active) continue;
        d.life -= dt;
        d.ageSinceHit += dt;
        if (d.popTimer > 0) d.popTimer = Math.max(0, d.popTimer - dt);

        if (d.life <= 0) {
          d.active = false;
          d.el.classList.add('hidden');
          continue;
        }

        _proj.copy(d.worldPos).project(camera);
        if (_proj.z > 1 || _proj.z < -1) {
          d.el.classList.add('hidden');
          continue;
        }

        const sx = (_proj.x * 0.5 + 0.5) * w + d.offsetX;
        const prog = 1 - d.life / d.maxLife;
        const rise = (1 - Math.pow(1 - prog, 2.2)) * HUD_VFX_CFG.DMG_NUM_RISE_PX;
        const sy = (-_proj.y * 0.5 + 0.5) * h - 18 - rise;

        // 連続命中合算によるスケール成長＋ポップ弾み
        const comboScale = Math.min(HUD_VFX_CFG.DMG_NUM_MAX_SCALE, 1 + Math.max(0, d.hitCount - 1) * 0.085);
        const popBump = d.popTimer > 0 ? Math.sin((d.popTimer / 0.16) * Math.PI) * 0.28 : 0;
        const scale = comboScale + popBump;
        const opacity = prog > 0.65 ? Math.max(0, 1 - (prog - 0.65) / 0.35) : 1;

        d.el.classList.remove('hidden');
        d.el.style.opacity = opacity.toFixed(3);
        d.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
      }
    }

    // 被弾方向インジケーター弧の更新（カメラの重力回転後基底へ毎フレーム投影）
    if (camera && this._dirArcPool.length > 0) {
      let hasActive = false;
      for (let i = 0; i < this._dirArcPool.length; i++) {
        if (this._dirArcPool[i].active) {
          hasActive = true;
          break;
        }
      }
      if (hasActive) {
        camera.updateMatrixWorld();
        _camRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
        _camUp.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
        _camForward.setFromMatrixColumn(camera.matrixWorld, 2).negate().normalize();

        for (let i = 0; i < this._dirArcPool.length; i++) {
          const a = this._dirArcPool[i];
          if (!a.active) continue;
          a.life -= dt;
          if (a.life <= 0) {
            a.active = false;
            a.svg.classList.add('hidden');
            continue;
          }

          const localX = a.fromDirWorld.dot(_camRight);
          const localY = a.fromDirWorld.dot(_camUp);
          const localZ = a.fromDirWorld.dot(_camForward);
          const horiz = Math.hypot(localX, localZ);
          // 真上・真下からの入射時もカメラUpを使って上下に自然に倒す
          const blendY = 1 - Math.min(1, horiz / 0.35);
          const effZ = localZ + localY * blendY;
          const deg = (Math.atan2(localX, effZ) * 180) / Math.PI;

          const ratio = a.life / a.maxLife;
          const scale = 0.96 + (1 - ratio) * 0.08;
          a.svg.style.opacity = Math.min(1, ratio * 1.45).toFixed(3);
          a.svg.style.transform = `rotate(${deg.toFixed(1)}deg) scale(${scale.toFixed(3)})`;
        }
      }
    }
  }
}
