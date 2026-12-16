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
 * PeerJS（CDN）による部屋コード方式のオンライン1v1ネットワークマネージャー
 * GitHub Pages 等の静的ホスティングでもサーバーレスで動作
 */
export class PeerNetwork {
  constructor() {
    this.peer = null;
    this.conn = null;
    this.role = null; // 'host' | 'guest'
    this.roomCode = '';
    this.connected = false;

    this.onStatus = null;
    this.onConnected = null;
    this.onDisconnected = null;
    this.onMessage = null;
  }

  _ensurePeerJsAvailable() {
    if (typeof window.Peer === 'undefined') {
      if (this.onStatus) {
        this.onStatus('PeerJS の読み込みに失敗しました。ネットワーク接続を確認してください。', true);
      }
      return false;
    }
    return true;
  }

  disconnect() {
    this.connected = false;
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

  hostRoom() {
    if (!this._ensurePeerJsAvailable()) return null;
    this.disconnect();

    this.role = 'host';
    this.roomCode = generateRoomCode();
    const peerId = `${PEER_PREFIX}${this.roomCode}`;

    if (this.onStatus) this.onStatus(`部屋 ${this.roomCode} を作成中…`, false);

    this.peer = new window.Peer(peerId, { debug: 0 });

    this.peer.on('open', () => {
      if (this.onStatus) {
        this.onStatus(`部屋コード ${this.roomCode} で待機中… 相手の参加を待っています`, false);
      }
    });

    this.peer.on('connection', (conn) => {
      if (this.conn && this.connected) {
        conn.close();
        return;
      }
      this._attachConnection(conn);
    });

    this.peer.on('error', (err) => {
      if (this.onStatus) {
        this.onStatus(`接続エラー: ${err.type || err.message}`, true);
      }
    });

    return this.roomCode;
  }

  joinRoom(rawCode) {
    if (!this._ensurePeerJsAvailable()) return false;
    const code = (rawCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 4) {
      if (this.onStatus) this.onStatus('部屋コードを入力してください（6文字）', true);
      return false;
    }

    this.disconnect();
    this.role = 'guest';
    this.roomCode = code;
    const hostPeerId = `${PEER_PREFIX}${code}`;

    if (this.onStatus) this.onStatus(`部屋 ${code} へ接続中…`, false);

    this.peer = new window.Peer(undefined, { debug: 0 });

    this.peer.on('open', () => {
      const conn = this.peer.connect(hostPeerId, { reliable: false, serialization: 'json' });
      this._attachConnection(conn);
    });

    this.peer.on('error', (err) => {
      if (this.onStatus) {
        const msg = err.type === 'peer-unavailable'
          ? `部屋コード ${code} が見つかりませんでした。`
          : `接続エラー: ${err.type || err.message}`;
        this.onStatus(msg, true);
      }
    });

    return true;
  }

  _attachConnection(conn) {
    this.conn = conn;

    conn.on('open', () => {
      this.connected = true;
      if (this.onStatus) this.onStatus(`接続完了！対戦を開始します（${this.roomCode}）`, false);
      if (this.onConnected) this.onConnected(this.role, this.roomCode);
    });

    conn.on('data', (data) => {
      if (this.onMessage) this.onMessage(data);
    });

    conn.on('close', () => {
      const wasConnected = this.connected;
      this.connected = false;
      if (this.onStatus) this.onStatus('相手との接続が切断されました。', true);
      if (wasConnected && this.onDisconnected) this.onDisconnected();
    });

    conn.on('error', (err) => {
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
