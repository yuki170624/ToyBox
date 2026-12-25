// Web Audio API を使ったおもちゃFPSサウンドシンセサイザー（外部音声ファイル不要）

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.noiseBuffer = null;
  }

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.42;
      this.master.connect(this.ctx.destination);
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

  // 跳弾音：反射回数ごとにピッチが上がる高反発サウンド
  playBounce(bounceCount, distance = 0) {
    if (!this.ensure()) return;
    const vol = Math.max(0.05, 0.75 / (1.0 + distance * 0.09));
    const now = this.ctx.currentTime;
    const baseFreq = 540 * Math.pow(1.24, Math.min(bounceCount, 5));

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.42, now + 0.045);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.85, now + 0.11);

    gain.gain.setValueAtTime(0.26 * vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);

    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.13);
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

  // 反射ヒット音（ヘッドショットは高音ベル付き）
  playHit(isHeadshot = false, bounces = 1) {
    if (!this.ensure()) return;
    const now = this.ctx.currentTime;
    const pitch = isHeadshot ? 1280 : 720 + bounces * 90;

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * (isHeadshot ? 1.35 : 0.75), now + 0.09);

    gain.gain.setValueAtTime(0.38, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.12);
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
}

export const sound = new SoundEngine();
