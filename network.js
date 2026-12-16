import { PEER_PREFIX } from './constants.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CONNECT_TIMEOUT_MS = 15000;

function generateRoomCode() {
  let s = '';
  for (let i = 0; i < 6; i++) {
    s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return s;
}

/**
 * PeerJS（CDN）による部屋コード方式のオンライン1v1ネットワークマネージャー
 */
export class PeerNetwork {
  constructor() {
    this.peer = null;
    this.conn = null;
    this.role = null; // 'host' | 'guest'
    this.roomCode = '';
    this.connected = false;
    this._timeout = null;

    this.onStatus = null;
    this.onConnected = null;
    this.onDisconnected = null;
    this.onMessage = null;
    this.onRoomFailed = null;
  }

  _status(msg, isError = false) {
    if (this.onStatus) this.onStatus(msg, isError);
  }

  _ensurePeerJsAvailable() {
    if (typeof window.Peer === 'undefined') {
      this._status('PeerJS の読み込みに失敗しました。ネットワーク接続を確認してください。', true);
      return false;
    }
    return true;
  }

  _clearTimeout() {
    clearTimeout(this._timeout);
    this._timeout = null;
  }

  _startTimeout(msg) {
    this._clearTimeout();
    this._timeout = setTimeout(() => {
      if (this.connected) return;
      this.disconnect();
      if (this.onRoomFailed) this.onRoomFailed();
      this._status(msg, true);
    }, CONNECT_TIMEOUT_MS);
  }

  disconnect() {
    this._clearTimeout();
    const { conn, peer } = this;
    // 先に参照を外して、古い接続のイベントを無視できるようにする
    this.conn = null;
    this.peer = null;
    this.connected = false;
    this.role = null;
    this.roomCode = '';
    if (conn) {
      try { conn.close(); } catch { /* ignore */ }
    }
    if (peer) {
      try { peer.destroy(); } catch { /* ignore */ }
    }
  }

  _bindPeerCommon(peer) {
    // シグナリングサーバーとの接続が切れたら再接続
    peer.on('disconnected', () => {
      if (this.peer === peer && !peer.destroyed && !this.connected) peer.reconnect();
    });

    peer.on('error', (err) => {
      if (this.peer !== peer) return;
      if (this.connected) return; // 対戦中はP2P接続が生きていれば続行
      const msg = err.type === 'peer-unavailable'
        ? `部屋コード ${this.roomCode} が見つかりませんでした。`
        : `接続エラー: ${err.type || err.message}`;
      this.disconnect();
      if (this.onRoomFailed) this.onRoomFailed();
      this._status(msg, true);
    });
  }

  hostRoom() {
    if (!this._ensurePeerJsAvailable()) return null;
    this.disconnect();

    this.role = 'host';
    this.roomCode = generateRoomCode();
    this._status(`部屋 ${this.roomCode} を作成中…（待機中と出るまで共有しないでください）`);

    const peer = new window.Peer(`${PEER_PREFIX}${this.roomCode}`, { debug: 1 });
    this.peer = peer;
    this._startTimeout('接続サーバーに繋がりません。別の回線で試してください。');
    this._bindPeerCommon(peer);

    peer.on('open', () => {
      if (this.peer !== peer || this.connected) return;
      this._clearTimeout();
      this._status(`部屋コード ${this.roomCode} で待機中… 相手の参加を待っています`);
    });

    peer.on('connection', (conn) => {
      if (this.peer !== peer || this.conn?.open) {
        conn.close();
        return;
      }
      this._attachConnection(conn);
    });

    return this.roomCode;
  }

  joinRoom(rawCode) {
    if (!this._ensurePeerJsAvailable()) return false;
    const code = (rawCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 6) {
      this._status('部屋コードを入力してください（6文字）', true);
      return false;
    }

    this.disconnect();
    this.role = 'guest';
    this.roomCode = code;
    this._status(`部屋 ${code} へ接続中…`);

    const peer = new window.Peer({ debug: 1 });
    this.peer = peer;
    this._startTimeout('接続できませんでした。同じWi-Fiやテザリングなど、回線を変えて試してください。');
    this._bindPeerCommon(peer);

    peer.on('open', () => {
      if (this.peer !== peer || this.conn) return;
      // reliable: true … ヒットや撃破の通知が欠けないようにする
      const conn = peer.connect(`${PEER_PREFIX}${code}`, { reliable: true, serialization: 'json' });
      this._attachConnection(conn);
    });

    return true;
  }

  _attachConnection(conn) {
    this.conn = conn;

    conn.on('open', () => {
      if (this.conn !== conn) return;
      this._clearTimeout();
      this.connected = true;
      this._status(`接続完了！対戦を開始します（${this.roomCode}）`);
      if (this.onConnected) this.onConnected(this.role, this.roomCode);
    });

    conn.on('data', (data) => {
      if (this.conn === conn && this.onMessage) this.onMessage(data);
    });

    conn.on('close', () => {
      if (this.conn !== conn) return;
      const wasConnected = this.connected;
      this.connected = false;
      this.conn = null;
      this._status('相手との接続が切断されました。', true);
      if (wasConnected && this.onDisconnected) this.onDisconnected();
    });

    conn.on('error', (err) => {
      if (this.conn === conn) this._status(`通信エラー: ${err.type || err.message || err}`, true);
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
