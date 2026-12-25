const STORAGE_KEY = 'ricochet_toybox_keybinds_v1';
const SETTINGS_KEY = 'ricochet_toybox_settings_v1';

export const DEFAULT_SETTINGS = {
  sensitivity: 1.0,
  adsSensitivity: 0.45,
  cameraShake: 1.0,
  hudScale: 1.0,
  bgmVolume: 0.65,
  sfxVolume: 0.85,
  uiVolume: 0.8,
  graphicsQuality: 'auto', // 'low' | 'medium' | 'high' | 'auto'
};

export const DEFAULT_KEYBINDS = {
  moveForward: 'KeyW',
  moveBackward: 'KeyS',
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  sprint: 'ShiftLeft',
  crouch: 'ControlLeft',
  jump: 'Space',
  gravity: 'KeyQ',
  dodge: 'KeyE',
  weapon1: 'Digit1',
  weapon2: 'Digit2',
  weapon3: 'Digit3',
};

export const KEYBIND_META = [
  { action: 'moveForward',  label: '前へ移動',         group: '移動' },
  { action: 'moveBackward', label: '後ろへ移動',       group: '移動' },
  { action: 'moveLeft',     label: '左へ移動',         group: '移動' },
  { action: 'moveRight',    label: '右へ移動',         group: '移動' },
  { action: 'sprint',       label: '走り（ダッシュ）', group: '移動' },
  { action: 'crouch',       label: 'しゃがみ',         group: '移動' },
  { action: 'jump',         label: 'ジャンプ',         group: 'アクション' },
  { action: 'gravity',      label: '重力反転',         group: 'アクション' },
  { action: 'dodge',        label: '弾よけステップ',   group: 'アクション' },
  { action: 'weapon1',      label: '武器スロット 1',   group: '武器' },
  { action: 'weapon2',      label: '武器スロット 2',   group: '武器' },
  { action: 'weapon3',      label: '武器スロット 3',   group: '武器' },
];

export function formatKeyCode(code) {
  if (!code) return '---';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  const map = {
    Space: 'Space',
    ShiftLeft: 'L-Shift',
    ShiftRight: 'R-Shift',
    ControlLeft: 'L-Ctrl',
    ControlRight: 'R-Ctrl',
    AltLeft: 'L-Alt',
    AltRight: 'R-Alt',
    Tab: 'Tab',
    CapsLock: 'Caps',
    Backquote: '`',
    ArrowUp: '↑',
    ArrowDown: '↓',
    ArrowLeft: '←',
    ArrowRight: '→',
    Mouse2: '右クリック',
    Mouse1: '中クリック',
    Mouse3: 'MB4',
    Mouse4: 'MB5',
  };
  return map[code] || code;
}

export class KeybindManager {
  constructor() {
    this.bindings = { ...DEFAULT_KEYBINDS };
    this.settings = { ...DEFAULT_SETTINGS };
    this._listeners = new Set();
    this.load();
  }

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          for (const key of Object.keys(DEFAULT_KEYBINDS)) {
            if (typeof parsed[key] === 'string' && parsed[key].length > 0) {
              this.bindings[key] = parsed[key];
            }
          }
        }
      }
      const rawSet = localStorage.getItem(SETTINGS_KEY);
      if (rawSet) {
        const parsedSet = JSON.parse(rawSet);
        if (parsedSet && typeof parsedSet === 'object') {
          if (typeof parsedSet.sensitivity === 'number' && !Number.isNaN(parsedSet.sensitivity)) {
            this.settings.sensitivity = Math.min(3.0, Math.max(0.2, parsedSet.sensitivity));
          }
          if (typeof parsedSet.adsSensitivity === 'number' && !Number.isNaN(parsedSet.adsSensitivity)) {
            this.settings.adsSensitivity = Math.min(1.2, Math.max(0.15, parsedSet.adsSensitivity));
          }
          if (typeof parsedSet.cameraShake === 'number' && Number.isFinite(parsedSet.cameraShake)) {
            this.settings.cameraShake = Math.min(1.0, Math.max(0.0, parsedSet.cameraShake));
          }
          if (typeof parsedSet.hudScale === 'number' && Number.isFinite(parsedSet.hudScale)) {
            this.settings.hudScale = Math.min(1.25, Math.max(0.75, parsedSet.hudScale));
          }
          if (typeof parsedSet.bgmVolume === 'number' && Number.isFinite(parsedSet.bgmVolume)) {
            this.settings.bgmVolume = Math.min(1.0, Math.max(0.0, parsedSet.bgmVolume));
          }
          if (typeof parsedSet.sfxVolume === 'number' && Number.isFinite(parsedSet.sfxVolume)) {
            this.settings.sfxVolume = Math.min(1.0, Math.max(0.0, parsedSet.sfxVolume));
          }
          if (typeof parsedSet.uiVolume === 'number' && Number.isFinite(parsedSet.uiVolume)) {
            this.settings.uiVolume = Math.min(1.0, Math.max(0.0, parsedSet.uiVolume));
          }
          if (
            parsedSet.graphicsQuality === 'low' ||
            parsedSet.graphicsQuality === 'medium' ||
            parsedSet.graphicsQuality === 'high' ||
            parsedSet.graphicsQuality === 'auto'
          ) {
            this.settings.graphicsQuality = parsedSet.graphicsQuality;
          }
        }
      }
    } catch {
      // ignore storage errors
    }
  }

  save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.bindings));
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
    } catch {
      // ignore storage errors
    }
  }

  getSensitivity() {
    return this.settings.sensitivity;
  }

  setSensitivity(val) {
    const n = Math.min(3.0, Math.max(0.2, Number(val) || 1.0));
    this.settings.sensitivity = Math.round(n * 100) / 100;
    this.save();
    this._emit();
  }

  getAdsSensitivity() {
    return this.settings.adsSensitivity;
  }

  setAdsSensitivity(val) {
    const n = Math.min(1.2, Math.max(0.15, Number(val) || 0.45));
    this.settings.adsSensitivity = Math.round(n * 100) / 100;
    this.save();
    this._emit();
  }

  getCameraShake() {
    return this.settings.cameraShake;
  }

  setCameraShake(val) {
    const raw = Number(val);
    const n = Number.isFinite(raw) ? Math.min(1.0, Math.max(0.0, raw)) : 1.0;
    this.settings.cameraShake = Math.round(n * 100) / 100;
    this.save();
    this._emit();
  }

  getHudScale() {
    return this.settings.hudScale;
  }

  setHudScale(val) {
    const raw = Number(val);
    const n = Number.isFinite(raw) ? Math.min(1.25, Math.max(0.75, raw)) : 1.0;
    this.settings.hudScale = Math.round(n * 100) / 100;
    this.save();
    this._emit();
  }

  getBgmVolume() {
    return this.settings.bgmVolume;
  }

  setBgmVolume(val) {
    const raw = Number(val);
    const n = Number.isFinite(raw) ? Math.min(1.0, Math.max(0.0, raw)) : DEFAULT_SETTINGS.bgmVolume;
    this.settings.bgmVolume = Math.round(n * 100) / 100;
    this.save();
    this._emit();
  }

  getSfxVolume() {
    return this.settings.sfxVolume;
  }

  setSfxVolume(val) {
    const raw = Number(val);
    const n = Number.isFinite(raw) ? Math.min(1.0, Math.max(0.0, raw)) : DEFAULT_SETTINGS.sfxVolume;
    this.settings.sfxVolume = Math.round(n * 100) / 100;
    this.save();
    this._emit();
  }

  getUiVolume() {
    return this.settings.uiVolume;
  }

  setUiVolume(val) {
    const raw = Number(val);
    const n = Number.isFinite(raw) ? Math.min(1.0, Math.max(0.0, raw)) : DEFAULT_SETTINGS.uiVolume;
    this.settings.uiVolume = Math.round(n * 100) / 100;
    this.save();
    this._emit();
  }

  getGraphicsQuality() {
    return this.settings.graphicsQuality || 'auto';
  }

  setGraphicsQuality(val) {
    const next = val === 'low' || val === 'medium' || val === 'high' || val === 'auto' ? val : 'auto';
    if (this.settings.graphicsQuality === next) return;
    this.settings.graphicsQuality = next;
    this.save();
    this._emit();
  }

  get(action) {
    return this.bindings[action] || DEFAULT_KEYBINDS[action];
  }

  getLabel(action) {
    return formatKeyCode(this.get(action));
  }

  /**
   * キー割り当て変更（他アクションと重複していた場合は自動でスワップ）
   */
  set(action, newCode) {
    if (!(action in DEFAULT_KEYBINDS) || !newCode) return;
    const prevCode = this.bindings[action];
    if (prevCode === newCode) return;

    for (const [otherAction, otherCode] of Object.entries(this.bindings)) {
      if (otherAction !== action && otherCode === newCode) {
        this.bindings[otherAction] = prevCode;
      }
    }
    this.bindings[action] = newCode;
    this.save();
    this._emit();
  }

  resetDefaults() {
    this.bindings = { ...DEFAULT_KEYBINDS };
    this.settings = { ...DEFAULT_SETTINGS };
    this.save();
    this._emit();
  }

  onChange(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit() {
    for (const fn of this._listeners) {
      try {
        fn(this.bindings);
      } catch {
        // ignore
      }
    }
  }
}

export const keybinds = new KeybindManager();
