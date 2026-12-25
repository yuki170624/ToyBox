// Web Audio API を使ったおもちゃFPSサウンドシンセサイザー（外部音声ファイル不要）

export const AUDIO_VFX_CFG = {
  LOWPASS_NORMAL_HZ: 20000,
  LOWPASS_LOW_HP_MIN_HZ: 1050,
  LOWPASS_LOW_HP_MAX_HZ: 1650,
  HEARTBEAT_INTERVAL_MAX: 0.92,
  HEARTBEAT_INTERVAL_MIN: 0.56,
  HEARTBEAT_VOL: 0.34,

  UI_HOVER_DEBOUNCE_MS: 55,
  UI_HOVER_VOL: 0.085,
  UI_CLICK_VOL: 0.16,
  UI_SNAP_VOL: 0.22,
  UI_READY_VOL: 0.19,
  UI_COUNTDOWN_VOL: 0.26,
  UI_GO_VOL: 0.32,
};

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.lowpass = null;
    this.noiseBuffer = null;
    this._lowHpActive = false;
    this._lowHpIntensity = 0;
    this._heartbeatTimer = 0;
    this._lastHoverMs = 0;
  }

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.42;
      this.lowpass = this.ctx.createBiquadFilter();
      this.lowpass.type = 'lowpass';
      this.lowpass.frequency.value = AUDIO_VFX_CFG.LOWPASS_NORMAL_HZ;
      this.lowpass.Q.value = 0.85;
      this.master.connect(this.lowpass);
      this.lowpass.connect(this.ctx.destination);
      this.noiseBuffer = this._createNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return true;
  }

  _createNoiseBuffer() {
    const len = this.ctx.sampleRate * 0.4;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  // 4種トイガンの発砲音（プラスチックのポップ感＋エネルギーBBのキレ）
  playShoot(weaponId, distance = 0) {
    if (!this.ensure()) return;
    const vol = Math.max(0.08, 1.0 / (1.0 + distance * 0.08));
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const filter = this.ctx.createBiquadFilter();

    if (weaponId === 'sniper') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.19);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2800, now);
      filter.frequency.exponentialRampToValueAtTime(340, now + 0.2);
      gain.gain.setValueAtTime(0.45 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    } else if (weaponId === 'smg') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(480, now);
      osc.frequency.exponentialRampToValueAtTime(150, now + 0.065);
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1400, now);
      gain.gain.setValueAtTime(0.28 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    } else if (weaponId === 'pistol') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(620, now);
      osc.frequency.exponentialRampToValueAtTime(135, now + 0.095);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2600, now);
      gain.gain.setValueAtTime(0.35 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    } else if (weaponId === 'shotgun') {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(52, now + 0.16);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1900, now);
      filter.frequency.exponentialRampToValueAtTime(260, now + 0.17);
      gain.gain.setValueAtTime(0.48 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    } else if (weaponId === 'launcher') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.exponentialRampToValueAtTime(420, now + 0.06);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.2);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1500, now);
      gain.gain.setValueAtTime(0.44 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    } else if (weaponId === 'disc') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(360, now + 0.13);
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(2200, now);
      gain.gain.setValueAtTime(0.36 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    } else if (weaponId === 'wave') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(380, now);
      osc.frequency.exponentialRampToValueAtTime(190, now + 0.11);
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1200, now);
      gain.gain.setValueAtTime(0.36 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    } else {
      // AR
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(115, now + 0.09);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2100, now);
      gain.gain.setValueAtTime(0.32 * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    }

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.24);

    // プラスチックの軽い空気ポップ（ノイズバースト）
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const nFilter = this.ctx.createBiquadFilter();
    nFilter.type = 'bandpass';
    nFilter.frequency.setValueAtTime(weaponId === 'sniper' ? 1600 : 2400, now);
    nFilter.Q.value = 1.4;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.22 * vol, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + (weaponId === 'sniper' ? 0.12 : 0.045));
    noise.connect(nFilter);
    nFilter.connect(nGain);
    nGain.connect(this.master);
    noise.start(now);
    noise.stop(now + 0.14);
  }

  // 跳弾音：反射回数ごとにピッチ上昇＆倍音レイヤーが増える高反発サウンド
  playBounce(bounceCount, distance = 0) {
    if (!this.ensure()) return;
    const level = Math.max(1, Math.min(bounceCount, 5));
    const vol = Math.max(0.05, (0.72 + level * 0.06) / (1.0 + distance * 0.09));
    const now = this.ctx.currentTime;
    const baseFreq = 540 * Math.pow(1.24, level);

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.44, now + 0.045);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.88, now + 0.115);

    gain.gain.setValueAtTime(0.26 * vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.125);

    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.135);

    // 2反射以上：明るい5度上の倍音を追加し、見た目のエスカレートと連動
    if (level >= 2) {
      const harm = this.ctx.createOscillator();
      const hGain = this.ctx.createGain();
      harm.type = 'triangle';
      const hFreq = baseFreq * 1.5;
      harm.frequency.setValueAtTime(hFreq, now);
      harm.frequency.exponentialRampToValueAtTime(hFreq * 1.25, now + 0.065);
      hGain.gain.setValueAtTime((level >= 3 ? 0.18 : 0.12) * vol, now);
      hGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
      harm.connect(hGain);
      hGain.connect(this.master);
      harm.start(now);
      harm.stop(now + 0.14);
    }

    // 3反射以上：星型スパークルに合わせた高音チャイム
    if (level >= 3) {
      const spark = this.ctx.createOscillator();
      const sGain = this.ctx.createGain();
      spark.type = 'sine';
      const sFreq = Math.min(3600, baseFreq * 2.0);
      spark.frequency.setValueAtTime(sFreq, now + 0.015);
      spark.frequency.exponentialRampToValueAtTime(sFreq * 1.18, now + 0.11);
      sGain.gain.setValueAtTime(0.14 * vol, now + 0.015);
      sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      spark.connect(sGain);
      sGain.connect(this.master);
      spark.start(now + 0.015);
      spark.stop(now + 0.17);
    }
  }

  // 0反射（直撃）：硬質プラスチックに弾かれる「カチンッ」音
  playPlasticDeflect(distance = 0) {
    if (!this.ensure()) return;
    const vol = Math.max(0.12, 0.9 / (1.0 + distance * 0.06));
    const now = this.ctx.currentTime;

    // 2つの非整数倍の短音で硬質プラスチックの「カチンッ」を合成
    [1850, 3120].forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.72, now + 0.045);

      gain.gain.setValueAtTime((idx === 0 ? 0.34 : 0.22) * vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.052);

      osc.connect(gain);
      gain.connect(this.master);
      osc.start(now);
      osc.stop(now + 0.06);
    });
  }

  // 反射ヒット音（通常 / 2反射以上 / ヘッドショットで音色・倍音を明確に差別化）
  playHit(isHeadshot = false, bounces = 1) {
    if (!this.ensure()) return;
    const now = this.ctx.currentTime;
    const clampedB = Math.max(1, Math.min(bounces, 5));
    const pitch = isHeadshot ? 1320 : 680 + clampedB * 115;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = isHeadshot ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * (isHeadshot ? 1.38 : 0.78), now + 0.095);

    gain.gain.setValueAtTime(isHeadshot ? 0.42 : 0.36, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.13);

    // 2反射以上：澄んだ倍音を重ねて高倍率ヒットを即座に伝える
    if (clampedB >= 2) {
      const over = this.ctx.createOscillator();
      const oGain = this.ctx.createGain();
      over.type = 'sine';
      const f2 = Math.min(3200, pitch * 1.5);
      over.frequency.setValueAtTime(f2, now + 0.012);
      over.frequency.exponentialRampToValueAtTime(f2 * 1.16, now + 0.12);
      oGain.gain.setValueAtTime(0.22, now + 0.012);
      oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      over.connect(oGain);
      oGain.connect(this.master);
      over.start(now + 0.012);
      over.stop(now + 0.16);
    }

    // ヘッドショット：高音クリスタルベルの2連打
    if (isHeadshot) {
      const bell = this.ctx.createOscillator();
      const bGain = this.ctx.createGain();
      bell.type = 'sine';
      bell.frequency.setValueAtTime(1980, now + 0.025);
      bell.frequency.exponentialRampToValueAtTime(2480, now + 0.13);
      bGain.gain.setValueAtTime(0.26, now + 0.025);
      bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      bell.connect(bGain);
      bGain.connect(this.master);
      bell.start(now + 0.025);
      bell.stop(now + 0.19);
    }
  }

  // キル確定音（爽快な上昇チャイム＋パンチのあるトイ・スナップ）
  playKillConfirm(bounces = 1, isHeadshot = false) {
    if (!this.ensure()) return;
    const now = this.ctx.currentTime;
    const notes = isHeadshot
      ? [784, 1175, 1568, 2093]
      : bounces >= 2
        ? [659, 988, 1319, 1760]
        : [587, 880, 1175];

    notes.forEach((freq, idx) => {
      const t = now + idx * 0.042;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = idx === notes.length - 1 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.03, t + 0.14);

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime((idx === notes.length - 1 ? 0.28 : 0.24), t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, t + (idx === notes.length - 1 ? 0.28 : 0.14));

      osc.connect(gain);
      gain.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  // 低HP時のローパス＆心音更新（毎フレーム呼び出し、回復/死亡/ポーズ時は自動で通常復帰）
  updateLowHpAudio(dt, active, intensity = 0) {
    this._lowHpActive = Boolean(active);
    this._lowHpIntensity = Math.max(0, Math.min(1, intensity));

    if (!this.ctx || !this.lowpass) return;
    const now = this.ctx.currentTime;
    const targetHz = this._lowHpActive
      ? AUDIO_VFX_CFG.LOWPASS_LOW_HP_MAX_HZ -
        (AUDIO_VFX_CFG.LOWPASS_LOW_HP_MAX_HZ - AUDIO_VFX_CFG.LOWPASS_LOW_HP_MIN_HZ) * this._lowHpIntensity
      : AUDIO_VFX_CFG.LOWPASS_NORMAL_HZ;
    this.lowpass.frequency.setTargetAtTime(targetHz, now, 0.12);

    if (!this._lowHpActive) {
      this._heartbeatTimer = 0;
      return;
    }

    this._heartbeatTimer -= dt;
    if (this._heartbeatTimer <= 0) {
      this._playHeartbeatPulse(this._lowHpIntensity);
      this._heartbeatTimer =
        AUDIO_VFX_CFG.HEARTBEAT_INTERVAL_MAX -
        (AUDIO_VFX_CFG.HEARTBEAT_INTERVAL_MAX - AUDIO_VFX_CFG.HEARTBEAT_INTERVAL_MIN) * this._lowHpIntensity;
    }
  }

  resetLowHpAudio() {
    this._lowHpActive = false;
    this._lowHpIntensity = 0;
    this._heartbeatTimer = 0;
    if (this.ctx && this.lowpass) {
      this.lowpass.frequency.setTargetAtTime(AUDIO_VFX_CFG.LOWPASS_NORMAL_HZ, this.ctx.currentTime, 0.05);
    }
  }

  _playHeartbeatPulse(intensity = 0.5) {
    if (!this.ctx || !this.master || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const vol = AUDIO_VFX_CFG.HEARTBEAT_VOL * (0.55 + intensity * 0.45);

    // 1拍目「ドク」＋ 0.16s後に 2拍目「ン」
    const beats = [
      { offset: 0, startHz: 78, endHz: 42, amp: vol, dur: 0.13 },
      { offset: 0.16, startHz: 64, endHz: 36, amp: vol * 0.72, dur: 0.14 },
    ];
    for (const b of beats) {
      const t = now + b.offset;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(b.startHz, t);
      osc.frequency.exponentialRampToValueAtTime(b.endHz, t + b.dur);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(b.amp, t + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.001, t + b.dur);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(t);
      osc.stop(t + b.dur + 0.02);
    }
  }

  // 撃破時：プラスチックフィギュアが弾け飛ぶカランコロン音
  playShatter() {
    if (!this.ensure()) return;
    const now = this.ctx.currentTime;
    const freqs = [980, 1420, 760, 1780, 620];
    freqs.forEach((f, i) => {
      const t = now + i * 0.032;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 0.65, t + 0.07);
      gain.gain.setValueAtTime(0.24, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.09);
    });
  }

  // マグネットブーツ重力反転音
  playGravityShift() {
    if (!this.ensure()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(680, now + 0.16);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.28);

    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);

    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.32);
  }

  // マグネット着地音
  playMagnetLand() {
    if (!this.ensure()) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.08);
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  // ペイントボールが割れてペンキがベチャッと付着するスプラッシュ音
  playPaintSplat(distance = 0) {
    if (!this.ensure()) return;
    const vol = Math.max(0.14, 0.92 / (1.0 + distance * 0.07));
    const now = this.ctx.currentTime;

    // 瑞々しい液体バースト（バンドパススイープノイズ）
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1650, now);
    filter.frequency.exponentialRampToValueAtTime(420, now + 0.13);
    filter.Q.value = 1.8;

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.42 * vol, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.master);
    noise.start(now);
    noise.stop(now + 0.15);

    // ぷるんとした水滴バブル音
    const osc = this.ctx.createOscillator();
    const oGain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, now);
    osc.frequency.exponentialRampToValueAtTime(740, now + 0.045);
    osc.frequency.exponentialRampToValueAtTime(210, now + 0.11);
    oGain.gain.setValueAtTime(0.26 * vol, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    osc.connect(oGain);
    oGain.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  // 弾よけ高速ステップ／ドッジの風切りスライド音
  playDodge(distance = 0) {
    if (!this.ensure()) return;
    const vol = Math.max(0.1, 0.85 / (1.0 + distance * 0.08));
    const now = this.ctx.currentTime;

    // 軽快な風切りノイズスイープ
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(650, now);
    filter.frequency.exponentialRampToValueAtTime(2400, now + 0.09);
    filter.frequency.exponentialRampToValueAtTime(520, now + 0.22);
    filter.Q.value = 1.6;

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.32 * vol, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.23);

    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.master);
    noise.start(now);
    noise.stop(now + 0.24);

    // シュパッというトイ・ブースト音
    const osc = this.ctx.createOscillator();
    const oGain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.11);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.2);
    oGain.gain.setValueAtTime(0.18 * vol, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.21);

    osc.connect(oGain);
    oGain.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  // リスポーン登場時のソフビ「ポンッ♪」ポップ音
  playSpawnPop(distance = 0) {
    if (!this.ensure()) return;
    const vol = Math.max(0.12, 0.88 / (1.0 + distance * 0.06));
    const now = this.ctx.currentTime;

    // 弾力のある上昇ポップ（ポンッ）
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(210, now);
    osc.frequency.exponentialRampToValueAtTime(640, now + 0.075);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.14);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.32 * vol, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.19);

    // 明るいおもちゃチャイム倍音（ポロン）
    const chime = this.ctx.createOscillator();
    const cGain = this.ctx.createGain();
    chime.type = 'triangle';
    chime.frequency.setValueAtTime(880, now + 0.055);
    chime.frequency.exponentialRampToValueAtTime(1180, now + 0.14);

    cGain.gain.setValueAtTime(0.001, now + 0.055);
    cGain.gain.linearRampToValueAtTime(0.18 * vol, now + 0.07);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    chime.connect(cGain);
    cGain.connect(this.master);
    chime.start(now + 0.055);
    chime.stop(now + 0.26);
  }

  // UIホバー音：繊細なプラスチックの微小カチッ音（未解禁時は無音で安全スキップ）
  playUiHover() {
    if (!this.ctx || !this.master || this.ctx.state !== 'running') return;
    const nowMs = performance.now();
    if (nowMs - this._lastHoverMs < AUDIO_VFX_CFG.UI_HOVER_DEBOUNCE_MS) return;
    this._lastHoverMs = nowMs;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.exponentialRampToValueAtTime(1280, now + 0.022);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(AUDIO_VFX_CFG.UI_HOVER_VOL, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.028);

    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.032);
  }

  // UIクリック音（'confirm' | 'back' | 'toggle'）
  playUiClick(kind = 'confirm') {
    if (!this.ensure()) return;
    const now = this.ctx.currentTime;
    const vol = AUDIO_VFX_CFG.UI_CLICK_VOL;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    if (kind === 'back') {
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(340, now + 0.065);
    } else if (kind === 'toggle') {
      osc.frequency.setValueAtTime(640, now);
      osc.frequency.exponentialRampToValueAtTime(920, now + 0.048);
    } else {
      osc.frequency.setValueAtTime(600, now);
      osc.frequency.exponentialRampToValueAtTime(1040, now + 0.055);
    }

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.082);

    if (kind === 'confirm') {
      const sub = this.ctx.createOscillator();
      const sGain = this.ctx.createGain();
      sub.type = 'sine';
      sub.frequency.setValueAtTime(1320, now + 0.03);
      sub.frequency.exponentialRampToValueAtTime(1560, now + 0.08);
      sGain.gain.setValueAtTime(0.001, now + 0.03);
      sGain.gain.linearRampToValueAtTime(vol * 0.65, now + 0.038);
      sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      sub.connect(sGain);
      sGain.connect(this.master);
      sub.start(now + 0.03);
      sub.stop(now + 0.105);
    }
  }

  // ロードアウト：武器カードがトレイに「カチッ」とはまる物理音（3本揃うと完了チャイム）
  playLoadoutSnap(slotIndex = 0, isComplete = false) {
    if (!this.ensure()) return;
    const now = this.ctx.currentTime;
    const vol = AUDIO_VFX_CFG.UI_SNAP_VOL;
    const pitchBase = [660, 784, 988][Math.max(0, Math.min(2, slotIndex))];

    // ABSプラスチックのはめ込み「カチッ」
    const clickOsc = this.ctx.createOscillator();
    const clickGain = this.ctx.createGain();
    clickOsc.type = 'triangle';
    clickOsc.frequency.setValueAtTime(1520, now);
    clickOsc.frequency.exponentialRampToValueAtTime(420, now + 0.035);
    clickGain.gain.setValueAtTime(vol, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.042);
    clickOsc.connect(clickGain);
    clickGain.connect(this.master);
    clickOsc.start(now);
    clickOsc.stop(now + 0.048);

    // スロットに応じた小気味よい確認トーン
    const tone = this.ctx.createOscillator();
    const tGain = this.ctx.createGain();
    tone.type = 'sine';
    tone.frequency.setValueAtTime(pitchBase, now + 0.018);
    tone.frequency.exponentialRampToValueAtTime(pitchBase * 1.12, now + 0.095);
    tGain.gain.setValueAtTime(0.001, now + 0.018);
    tGain.gain.linearRampToValueAtTime(vol * 0.72, now + 0.026);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    tone.connect(tGain);
    tGain.connect(this.master);
    tone.start(now + 0.018);
    tone.stop(now + 0.13);

    if (isComplete) {
      const done = this.ctx.createOscillator();
      const dGain = this.ctx.createGain();
      done.type = 'sine';
      done.frequency.setValueAtTime(1319, now + 0.07);
      done.frequency.exponentialRampToValueAtTime(1568, now + 0.19);
      dGain.gain.setValueAtTime(0.001, now + 0.07);
      dGain.gain.linearRampToValueAtTime(vol * 0.78, now + 0.082);
      dGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
      done.connect(dGain);
      dGain.connect(this.master);
      done.start(now + 0.07);
      done.stop(now + 0.25);
    }
  }

  // クールダウン完了音（重力ブーツ / 弾よけが使用可能になった瞬間）
  playCooldownReady(kind = 'gravity') {
    if (!this.ensure()) return;
    const now = this.ctx.currentTime;
    const vol = AUDIO_VFX_CFG.UI_READY_VOL;
    const notes = kind === 'gravity' ? [880, 1319] : [740, 1109];

    notes.forEach((freq, idx) => {
      const t = now + idx * 0.045;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(vol * (idx === 0 ? 0.72 : 1.0), t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.14);
    });
  }

  // 試合開始カウントダウン音（step: 3 | 2 | 1 | 0[GO!]）
  playCountdownTick(step = 3) {
    if (!this.ensure()) return;
    const now = this.ctx.currentTime;

    if (step === 0) {
      // GO! 明るく弾ける3和音ファンファーレ
      const chord = [523.25, 659.25, 783.99, 1046.5];
      chord.forEach((freq, idx) => {
        const t = now + idx * 0.022;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = idx === chord.length - 1 ? 'sine' : 'triangle';
        osc.frequency.setValueAtTime(freq, t);
        osc.frequency.exponentialRampToValueAtTime(freq * 1.02, t + 0.28);
        gain.gain.setValueAtTime(0.001, t);
        gain.gain.linearRampToValueAtTime(AUDIO_VFX_CFG.UI_GO_VOL * 0.55, t + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
        osc.connect(gain);
        gain.connect(this.master);
        osc.start(t);
        osc.stop(t + 0.36);
      });
      return;
    }

    const freqMap = { 3: 523.25, 2: 587.33, 1: 659.25 };
    const base = freqMap[step] || 523.25;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 0.96, now + 0.14);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(AUDIO_VFX_CFG.UI_COUNTDOWN_VOL, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.18);
  }

  // リザルト画面ジングル（勝利：明るい上昇アルペジオ / 敗北：おもちゃ風下降）
  playResultFanfare(won = true) {
    if (!this.ensure()) return;
    const now = this.ctx.currentTime;
    const notes = won
      ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
      : [493.88, 440.0, 392.0, 329.63];

    notes.forEach((freq, idx) => {
      const t = now + idx * (won ? 0.075 : 0.11);
      const isLast = idx === notes.length - 1;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = isLast ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(won ? 0.22 : 0.18, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, t + (isLast ? 0.45 : 0.18));
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(t);
      osc.stop(t + (isLast ? 0.48 : 0.2));
    });
  }
}

export const sound = new SoundEngine();
