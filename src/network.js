import { PEER_PREFIX } from './constants.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode() {
  let s = '';
  for (let i = 0; i < 6; i++) {
    s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return s;
}

/**
 * 全角英数字・空白・ハイフン等を正規化して6文字コードへ変換
 */
export function normalizeRoomCode(raw) {
  return (raw || '')
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

/**
 * 別PC・別ネットワーク（NAT/ファイアウォール越し）でも接続成功率を最大化するための
 * マルチSTUN + 公開TURN（OpenRelay & PeerJS）ICE設定
 */
const PEER_OPTIONS = {
  host: '0.peerjs.com',
  port: 443,
  path: '/',
  secure: true,
  pingInterval: 3000,
  debug: 0,
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' },
      {
        urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'],
        username: 'peerjs',
        credential: 'peerjsp',
      },
      {
        urls: 'turn:openrelay.metered.ca:80',
        username: 'openrelayproject',
        credential: 'openrelayproject',
      },
      {
        urls: 'turn:openrelay.metered.ca:443',
        username: 'openrelayproject',
        credential: 'openrelayproject',
      },
      {
        urls: 'turn:openrelay.metered.ca:443?transport=tcp',
        username: 'openrelayproject',
        credential: 'openrelayproject',
      },
    ],
    iceCandidatePoolSize: 4,
  },
};

/**
 * PeerJS（CDN）による部屋コード方式のオンライン1v1ネットワークマネージャー
 * - ホスト待機中のシグナリング切断（disconnected）を自動再接続して部屋消滅を防止
 * - ゲスト参加時のタイミングズレを自動リトライ（最大3回）で吸収
 * - マルチSTUN/TURN＋信頼DataChannelで別PC・別回線間の接続安定性を強化
 */
export class PeerNetwork {
  constructor() {
    this.peer = null;
    this.conn = null;
    this.role = null; // 'host' | 'guest'
    this.roomCode = '';
    this.connected = false;
    this.hostReady = false;

    this._reconnectTimer = null;
    this._retryTimer = null;
    this._connectTimeout = null;
    this._joinAttempt = 0;
    this._maxJoinAttempts = 3;

    this.onStatus = null;
    this.onHostReady = null;
    this.onConnected = null;
    this.onDisconnected = null;
    this.onMessage = null;

    // タブがバックグラウンドから戻った際にホスト待機セッションを維持する
    document.addEventListener('visibilitychange', () => {
      if (
        document.visibilityState === 'visible' &&
        this.role === 'host' &&
        !this.connected &&
        this.peer &&
        !this.peer.destroyed &&
        this.peer.disconnected
      ) {
        this._scheduleHostReconnect();
      }
    });
  }

  _clearTimers() {
    if (this._reconnectTimer) {
      clearTimeout(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    if (this._retryTimer) {
      clearTimeout(this._retryTimer);
      this._retryTimer = null;
    }
    if (this._connectTimeout) {
      clearTimeout(this._connectTimeout);
      this._connectTimeout = null;
    }
  }

  _ensurePeerJsAvailable() {
    if (typeof window.Peer === 'undefined') {
      if (this.onStatus) {
        this.onStatus('PeerJS の読み込みに失敗しました。ネット接続を確認して再読み込みしてください。', true);
      }
      return false;
    }
    return true;
  }

  disconnect() {
    this._clearTimers();
    this.connected = false;
    this.hostReady = false;
    if (this.conn) {
      try { this.conn.close(); } catch { /* ignore */ }
      this.conn = null;
    }
    if (this.peer) {
      try { this.peer.destroy(); } catch { /* ignore */ }
      this.peer = null;
    }
    this.role = null;
    this.roomCode = '';
  }

  _scheduleHostReconnect() {
    if (this._reconnectTimer || this.role !== 'host' || this.connected) return;
    if (!this.peer || this.peer.destroyed) return;
    if (this.onStatus) {
      this.onStatus(`サーバーへ再接続中…（部屋コード ${this.roomCode} を維持しています）`, false);
    }
    this._reconnectTimer = setTimeout(() => {
      this._reconnectTimer = null;
      if (this.role !== 'host' || this.connected || !this.peer || this.peer.destroyed) return;
      try {
        this.peer.reconnect();
      } catch {
        // 再接続不能なら同じコードでPeerを作り直す
        this._openHostPeer(this.roomCode);
      }
    }, 1000);
  }

  hostRoom(existingCode = null) {
    if (!this._ensurePeerJsAvailable()) return null;
    this.disconnect();

    this.role = 'host';
    this.roomCode = existingCode ? normalizeRoomCode(existingCode) : generateRoomCode();
    this._openHostPeer(this.roomCode);
    return this.roomCode;
  }

  _openHostPeer(code) {
    this._clearTimers();
    this.hostReady = false;
    if (this.peer) {
      try { this.peer.destroy(); } catch { /* ignore */ }
      this.peer = null;
    }

    const peerId = `${PEER_PREFIX}${code}`;
    if (this.onStatus) {
      this.onStatus(`サーバーへ部屋 ${code} を登録中…（少しお待ちください）`, false);
    }

    const peer = new window.Peer(peerId, PEER_OPTIONS);
    this.peer = peer;

    peer.on('open', () => {
      if (this.peer !== peer) return;
      this.hostReady = true;
      if (this.onHostReady) this.onHostReady(code);
      if (this.onStatus) {
        this.onStatus(`✓ 待機中！部屋コード ${code} を相手PCに共有してください`, false);
      }
    });

    peer.on('connection', (conn) => {
      if (this.peer !== peer) return;
      if (this.conn && this.connected) {
        conn.close();
        return;
      }
      if (this.onStatus) {
        this.onStatus('相手からの参加を受信！P2P回線を接続中…', false);
      }
      this._attachConnection(conn);
    });

    peer.on('disconnected', () => {
      if (this.peer !== peer || this.connected || this.role !== 'host') return;
      this.hostReady = false;
      this._scheduleHostReconnect();
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      if (err.type === 'unavailable-id') {
        // 偶然同じコードが使用中なら新しいコードで自動再作成
        const newCode = generateRoomCode();
        this.roomCode = newCode;
        if (this.onStatus) this.onStatus(`コード重複のため ${newCode} で再作成中…`, false);
        this._openHostPeer(newCode);
        return;
      }
      if (err.type === 'network' || err.type === 'server-error' || err.type === 'socket-error') {
        this._scheduleHostReconnect();
        return;
      }
      if (this.onStatus) {
        this.onStatus(`ホスト接続エラー: ${err.type || err.message}`, true);
      }
    });
  }

  joinRoom(rawCode) {
    if (!this._ensurePeerJsAvailable()) return false;
    const code = normalizeRoomCode(rawCode);
    if (code.length < 4) {
      if (this.onStatus) this.onStatus('6文字の部屋コードを入力してください。', true);
      return false;
    }

    this.disconnect();
    this.role = 'guest';
    this.roomCode = code;
    this._joinAttempt = 1;
    this._attemptGuestConnect();
    return true;
  }

  _attemptGuestConnect() {
    this._clearTimers();
    if (this.role !== 'guest') return;

    if (this.conn) {
      try { this.conn.close(); } catch { /* ignore */ }
      this.conn = null;
    }
    if (this.peer) {
      try { this.peer.destroy(); } catch { /* ignore */ }
      this.peer = null;
    }

    const code = this.roomCode;
    const hostPeerId = `${PEER_PREFIX}${code}`;

    if (this.onStatus) {
      const suffix = this._joinAttempt > 1 ? `（再試行 ${this._joinAttempt}/${this._maxJoinAttempts}）` : '';
      this.onStatus(`部屋 ${code} を探索・接続中…${suffix}`, false);
    }

    const peer = new window.Peer(undefined, PEER_OPTIONS);
    this.peer = peer;

    peer.on('open', () => {
      if (this.peer !== peer) return;
      if (this.onStatus) {
        this.onStatus(`部屋 ${code} へ接続要求を送信中…`, false);
      }
      const conn = peer.connect(hostPeerId, { reliable: true, serialization: 'json' });
      this._attachConnection(conn);

      // P2P 確立のタイムアウト監視（12秒）
      this._connectTimeout = setTimeout(() => {
        if (!this.connected && this.peer === peer) {
          if (this._joinAttempt < this._maxJoinAttempts) {
            this._joinAttempt++;
            this._attemptGuestConnect();
          } else if (this.onStatus) {
            this.onStatus(
              `部屋 ${code} とのP2P接続がタイムアウトしました。ホスト側が「✓ 待機中」になっているか、回線（学校/社内の制限）を確認してください。`,
              true
            );
          }
        }
      }, 12000);
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      if (err.type === 'peer-unavailable') {
        if (this._joinAttempt < this._maxJoinAttempts) {
          this._joinAttempt++;
          if (this.onStatus) {
            this.onStatus(
              `部屋 ${code} を再探索しています…（${this._joinAttempt}/${this._maxJoinAttempts}）`,
              false
            );
          }
          this._clearTimers();
          this._retryTimer = setTimeout(() => this._attemptGuestConnect(), 1500);
          return;
        }
        if (this.onStatus) {
          this.onStatus(
            `部屋コード ${code} が見つかりませんでした。ホスト側で「✓ 待機中」と表示されているか・コードに誤りがないか確認してください。`,
            true
          );
        }
        return;
      }

      if (this.onStatus) {
        this.onStatus(`接続エラー: ${err.type || err.message}`, true);
      }
    });
  }

  _attachConnection(conn) {
    this.conn = conn;

    // WebRTC ICE 状態変化をユーザーへ分かりやすく通知
    const pc = conn.peerConnection;
    if (pc) {
      pc.addEventListener('iceconnectionstatechange', () => {
        if (this.conn !== conn || this.connected) return;
        if (pc.iceConnectionState === 'checking') {
          if (this.onStatus) this.onStatus(`相手を発見！回線を確立中…（${this.roomCode}）`, false);
        } else if (pc.iceConnectionState === 'failed') {
          if (this.onStatus) {
            this.onStatus('P2P通信がネットワーク制限により遮断されました。別の回線でお試しください。', true);
          }
        }
      });
    }

    conn.on('open', () => {
      if (this.conn !== conn) return;
      this._clearTimers();
      this.connected = true;
      if (this.onStatus) this.onStatus(`接続完了！対戦を開始します（${this.roomCode}）`, false);
      if (this.onConnected) this.onConnected(this.role, this.roomCode);
    });

    conn.on('data', (data) => {
      if (this.onMessage) this.onMessage(data);
    });

    conn.on('close', () => {
      if (this.conn !== conn) return;
      const wasConnected = this.connected;
      this.connected = false;
      this._clearTimers();
      if (this.onStatus) this.onStatus('相手との接続が切断されました。', true);
      if (wasConnected && this.onDisconnected) this.onDisconnected();
    });

    conn.on('error', (err) => {
      if (this.conn !== conn) return;
      if (this.onStatus) this.onStatus(`通信エラー: ${err.message || err}`, true);
    });
  }

  send(payload) {
    if (this.conn && this.connected) {
      try {
        this.conn.send(payload);
      } catch {
        // ignore transient send errors
      }
    }
  }
}
