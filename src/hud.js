import { WEAPONS, PLAYER_CFG, DEFAULT_LOADOUT, WEAPON_ICON_MAP, getWeaponById } from './constants.js';
import { getGravityLabel } from './physics.js';

const RING_CIRCUMFERENCE = 2 * Math.PI * 19;

export class HudManager {
  constructor() {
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
    this.scopeOverlay = document.getElementById('scope-overlay');
    this.crosshair = document.getElementById('crosshair');
    this.damageFlash = document.getElementById('damage-flash');
    this.gravityFlash = document.getElementById('gravity-flash');
    this.resumeHint = document.getElementById('resume-hint');

    this.resultBadge = document.getElementById('result-badge');
    this.resultScore = document.getElementById('result-score');
    this.resultDetail = document.getElementById('result-detail');

    this.onlineStatus = document.getElementById('online-status');
    this.hostCodeBox = document.getElementById('host-code-box');
    this.hostCodeValue = document.getElementById('host-code-value');
    this.joinCodeInput = document.getElementById('join-code-input');

    this._prevPlayerScore = 0;
    this._prevEnemyScore = 0;
    this._prevHp = PLAYER_CFG.MAX_HP;
    this._prevSurfaceName = 'FLOOR';
    this._wasCooling = false;

    this._hitTimer = 0;
    this._feedbackTimer = 0;
    this._killTimer = 0;
    this._dmgFlashTimer = 0;
    this._gravFlashTimer = 0;
    this._recoilTimer = 0;
    this._ghostTimeout = null;
  }

  _triggerClassOnce(el, cls, durationMs = 260) {
    if (!el) return;
    el.classList.remove(cls);
    // リフローで連続発火を確実に再生
    void el.offsetWidth;
    el.classList.add(cls);
    setTimeout(() => el.classList.remove(cls), durationMs);
  }

  showScreen(name) {
    this.menuHome.classList.add('hidden');
    this.menuOnline.classList.add('hidden');
    if (this.menuLoadout) this.menuLoadout.classList.add('hidden');
    this.menuPause.classList.add('hidden');
    if (this.menuSettings) this.menuSettings.classList.add('hidden');
    this.menuResult.classList.add('hidden');

    if (name === 'playing') {
      this.menuOverlay.classList.add('hidden');
      this.hud.classList.remove('hidden');
      return;
    }

    this.menuOverlay.classList.remove('hidden');
    if (name === 'home') {
      this.hud.classList.add('hidden');
      this.menuHome.classList.remove('hidden');
    } else if (name === 'online') {
      this.hud.classList.add('hidden');
      this.menuOnline.classList.remove('hidden');
    } else if (name === 'loadout') {
      this.hud.classList.add('hidden');
      if (this.menuLoadout) this.menuLoadout.classList.remove('hidden');
    } else if (name === 'pause') {
      this.hud.classList.remove('hidden');
      this.menuPause.classList.remove('hidden');
    } else if (name === 'settings') {
      if (this.menuSettings) this.menuSettings.classList.remove('hidden');
    } else if (name === 'result') {
      this.hud.classList.remove('hidden');
      this.menuResult.classList.remove('hidden');
    }
  }

  /**
   * HUD・タイトル操作ガイド内のすべてのキー表記を現在のカスタム設定へ同期
   */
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
   * ランダム選出されたパステルカラー（体色＆インク色）をHUDスコアボード＆塗りゲージへ反映
   */
  setTeamColors(playerCol, enemyCol) {
    if (!this.topHudStack || !playerCol || !enemyCol) return;
    this.topHudStack.style.setProperty('--p-col', playerCol.css);
    this.topHudStack.style.setProperty('--p-dark', playerCol.darkCss);
    this.topHudStack.style.setProperty('--e-col', enemyCol.css);
    this.topHudStack.style.setProperty('--e-dark', enemyCol.darkCss);
  }

  setRuleDisplay(rule) {
    const isTurf = rule === 'turf';
    if (this.turfBarWrap) this.turfBarWrap.classList.toggle('hidden', !isTurf);
    if (this.turfTimerEl) this.turfTimerEl.classList.toggle('hidden', !isTurf);
    if (this.scoreTargetLabel) this.scoreTargetLabel.classList.toggle('hidden', isTurf);
    this.pipsPlayer.forEach((p) => { p.parentElement.classList.toggle('hidden', isTurf); });
    this.pipsEnemy.forEach((p) => { p.parentElement.classList.toggle('hidden', isTurf); });
  }

  setTurfProgress(timeLeftSec, playerPct, enemyPct) {
    if (this.turfTimerEl) {
      const t = Math.max(0, Math.ceil(timeLeftSec));
      const m = Math.floor(t / 60);
      const s = t % 60;
      this.turfTimerEl.textContent = `${m}:${String(s).padStart(2, '0')}`;
      this.turfTimerEl.classList.toggle('urgent', t <= 10 && t > 0);
    }
    const pStr = `${playerPct.toFixed(1)}%`;
    const eStr = `${enemyPct.toFixed(1)}%`;
    if (this.turfFillPlayer) this.turfFillPlayer.style.width = `${playerPct}%`;
    if (this.turfFillEnemy) this.turfFillEnemy.style.width = `${enemyPct}%`;
    if (this.turfPctPlayer) this.turfPctPlayer.textContent = pStr;
    if (this.turfPctEnemy) this.turfPctEnemy.textContent = eStr;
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
    const pct = `${(v / PLAYER_CFG.MAX_HP) * 100}%`;
    this.hpValue.textContent = String(v);
    this.hpBarFill.style.width = pct;
    this.hpBarFill.classList.toggle('low', v <= 30);

    if (v < this._prevHp) {
      this._triggerClassOnce(this.hpCard, 'shake', 280);
      if (this.hpBarGhost) {
        if (this._ghostTimeout) clearTimeout(this._ghostTimeout);
        this._ghostTimeout = setTimeout(() => {
          this.hpBarGhost.style.width = pct;
        }, 140);
      }
    } else if (this.hpBarGhost) {
      if (this._ghostTimeout) clearTimeout(this._ghostTimeout);
      this.hpBarGhost.style.width = pct;
    }
    this._prevHp = v;
  }

  setGravity(upVec, cooldownRemaining, maxCooldown = PLAYER_CFG.GRAVITY_COOLDOWN) {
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
      }
    } else {
      this.gravityCdText.textContent = `${cooldownRemaining.toFixed(1)}s`;
      this.gravityCdText.classList.add('cooling');
    }
    this._wasCooling = isCooling;
  }

  setDodge(cooldownRemaining, maxCooldown = 1.4) {
    if (!this.dodgeBarFill || !this.dodgeCdText) return;
    const readyRatio = Math.max(0, Math.min(1, 1 - cooldownRemaining / maxCooldown));
    this.dodgeBarFill.style.width = `${readyRatio * 100}%`;
    const cooling = cooldownRemaining > 0.03;
    this.dodgeCdText.textContent = cooling ? `${cooldownRemaining.toFixed(1)}s` : 'READY';
    this.dodgeCdText.classList.toggle('cooling', cooling);
  }

  /**
   * 試合に持ち込む3本ロードアウトを右下3連HUDへ反映
   */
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

  showHitMarker(type = 'bounce', text = '', color = '#18dcff') {
    this.hitMarker.className = 'hidden';
    void this.hitMarker.offsetWidth;
    this.hitMarker.className = '';
    if (type === 'zero') this.hitMarker.classList.add('hit-zero');
    else if (type === 'head') this.hitMarker.classList.add('hit-head');
    else this.hitMarker.classList.add('hit-bounce');
    this._hitTimer = 0.22;

    if (text) {
      this.feedbackBanner.classList.add('hidden');
      void this.feedbackBanner.offsetWidth;
      this.feedbackBanner.textContent = text;
      this.feedbackBanner.style.setProperty('--fb', color);
      this.feedbackBanner.classList.remove('hidden');
      this._feedbackTimer = 0.95;
    }
  }

  showKillBanner(text, color = '#fbbd23') {
    this.killBanner.classList.add('hidden');
    void this.killBanner.offsetWidth;
    this.killBanner.textContent = text;
    this.killBanner.style.setProperty('--kb', color);
    this.killBanner.classList.remove('hidden');
    this._killTimer = 1.9;
  }

  flashDamage() {
    this.damageFlash.style.opacity = '1';
    this._dmgFlashTimer = 0.22;
  }

  flashGravity() {
    this.gravityFlash.style.opacity = '1';
    this._gravFlashTimer = 0.24;
  }

  showResult(won, playerScore, enemyScore, detailText) {
    this.resultBadge.textContent = won ? 'VICTORY!' : 'DEFEAT';
    this.resultBadge.classList.toggle('lose', !won);
    this.resultScore.textContent = `${playerScore} - ${enemyScore}`;
    this.resultDetail.textContent = detailText;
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

  update(dt) {
    if (this._recoilTimer > 0) {
      this._recoilTimer -= dt;
      if (this._recoilTimer <= 0 && this.crosshair) {
        this.crosshair.classList.remove('recoil');
      }
    }
    if (this._hitTimer > 0) {
      this._hitTimer -= dt;
      if (this._hitTimer <= 0) this.hitMarker.classList.add('hidden');
    }
    if (this._feedbackTimer > 0) {
      this._feedbackTimer -= dt;
      if (this._feedbackTimer <= 0) this.feedbackBanner.classList.add('hidden');
    }
    if (this._killTimer > 0) {
      this._killTimer -= dt;
      if (this._killTimer <= 0) this.killBanner.classList.add('hidden');
    }
    if (this._dmgFlashTimer > 0) {
      this._dmgFlashTimer -= dt;
      if (this._dmgFlashTimer <= 0) this.damageFlash.style.opacity = '0';
    }
    if (this._gravFlashTimer > 0) {
      this._gravFlashTimer -= dt;
      if (this._gravFlashTimer <= 0) this.gravityFlash.style.opacity = '0';
    }
  }
}
