// 現在のアクティブステージ寸法（ステージ切替時に同期更新）
export const ARENA = {
  WIDTH: 84,
  HEIGHT: 34,
  DEPTH: 84,
};

export const STAGES = {
  dreamland: {
    id: 'dreamland',
    name: 'DREAM TOYLAND',
    jpName: '夢のおもちゃ王国（広大）',
    desc: '約3.6倍の広さ！お城・虹の橋・おもちゃ列車・雲の足場',
    width: 84,
    height: 34,
    depth: 84,
    paintScale: 1.22,
  },
  toybox: {
    id: 'toybox',
    name: 'TOYBOX ROOM',
    jpName: '子供部屋アリーナ（標準）',
    desc: '近〜中距離の高速跳弾向けクラシック子供部屋',
    width: 44,
    height: 24,
    depth: 44,
    paintScale: 1.0,
  },
};

export function setActiveArenaBounds(stageId) {
  const st = STAGES[stageId] || STAGES.dreamland;
  ARENA.WIDTH = st.width;
  ARENA.HEIGHT = st.height;
  ARENA.DEPTH = st.depth;
  return st;
}

export const PLAYER_CFG = {
  STAND_HEIGHT: 1.85,
  CROUCH_HEIGHT: 1.12,
  STAND_EYE: 1.62,
  CROUCH_EYE: 0.92,
  RADIUS: 0.42,
  WALK_SPEED: 7.4,
  SPRINT_SPEED: 10.6,
  CROUCH_SPEED: 4.3,
  JUMP_SPEED: 8.6,
  GRAVITY: 21.5,
  GRAVITY_COOLDOWN: 4.0,
  GRAVITY_MAX_RANGE: 82.0,
  MAX_HP: 100,
  WIN_SCORE: 5,
};

export const TURF_CFG = {
  DURATION: 90, // ナワバリバトル制限時間（秒）
};

// 全モード共通のパステルカラーパレット（白インクは一切使わない）
export const PASTEL_PALETTE = [
  { id: 'mint',     name: 'MINT',     hex: 0x72e8b7, css: '#72e8b7', darkCss: '#38b583', hue: 155 },
  { id: 'peach',    name: 'PEACH',    hex: 0xff9eb5, css: '#ff9eb5', darkCss: '#d96380', hue: 345 },
  { id: 'sky',      name: 'SKY',      hex: 0x7fd4ff, css: '#7fd4ff', darkCss: '#3b9cd6', hue: 200 },
  { id: 'lemon',    name: 'LEMON',    hex: 0xffe873, css: '#ffe873', darkCss: '#d4b328', hue: 50  },
  { id: 'lavender', name: 'LAVENDER', hex: 0xc7a6ff, css: '#c7a6ff', darkCss: '#8f69d6', hue: 262 },
  { id: 'apricot',  name: 'APRICOT',  hex: 0xffba82, css: '#ffba82', darkCss: '#d98443', hue: 27  },
  { id: 'lime',     name: 'LIME',     hex: 0xb8f27c, css: '#b8f27c', darkCss: '#7ec43d', hue: 90  },
  { id: 'coral',    name: 'CORAL',    hex: 0xff9c94, css: '#ff9c94', darkCss: '#d6625a', hue: 4   },
];

export function getPastelById(id) {
  return PASTEL_PALETTE.find((c) => c.id === id) || PASTEL_PALETTE[0];
}

export function getPastelByHex(hex) {
  return PASTEL_PALETTE.find((c) => c.hex === hex) || PASTEL_PALETTE[0];
}

/**
 * 色相が十分離れた見分けやすい2つのパステルカラーをランダム抽選
 */
export function pickDistinctPastelPair() {
  const i1 = Math.floor(Math.random() * PASTEL_PALETTE.length);
  const c1 = PASTEL_PALETTE[i1];
  const candidates = PASTEL_PALETTE.filter((c) => {
    const diff = Math.abs(c.hue - c1.hue);
    const circDiff = Math.min(diff, 360 - diff);
    return circDiff >= 80;
  });
  const c2 = candidates[Math.floor(Math.random() * candidates.length)] || PASTEL_PALETTE[(i1 + 3) % PASTEL_PALETTE.length];
  return [c1, c2];
}

// 反射回数に応じた倍率・ラベル（色は各プレイヤー／チームのパステルカラーを使用・白インク不使用）
export const BOUNCE_STYLE = [
  { label: 'DIRECT (0 DMG)',   dmgMult: 0.0,  speedMult: 1.0  },
  { label: '1x RICOCHET',      dmgMult: 1.0,  speedMult: 1.32 },
  { label: '2x BANK SHOT',     dmgMult: 1.5,  speedMult: 1.62 },
  { label: '3x+ HYPER BOUNCE', dmgMult: 2.05, speedMult: 1.92 },
];

export function getBounceStyle(bounces) {
  return BOUNCE_STYLE[Math.min(bounces, BOUNCE_STYLE.length - 1)];
}

// 4種類のトイガン
export const WEAPONS = [
  {
    id: 'ar',
    slot: 0,
    name: 'TOY ASSAULT',
    shortName: 'AR',
    maxBounces: 3,
    fireRate: 0.115,      // 秒/発
    baseDamage: 24,       // 1反射時ボディ基礎ダメージ
    headMult: 1.55,
    projectileSpeed: 104,
    guideLength: 8.5,
    splashRadius: 2.35,
    spread: 0.009,
    moveMult: 1.0,
    auto: true,
    zoomFov: null,
    recoil: 0.028,
    bodyColor: 0x247bff,
    accentColor: 0xffd12e,
    muzzleColor: 0xff6b1a,
    instantKillBounce: null,
  },
  {
    id: 'smg',
    slot: 1,
    name: 'TOY SMG',
    shortName: 'SMG',
    maxBounces: 2,
    fireRate: 0.068,
    baseDamage: 15,
    headMult: 1.4,
    projectileSpeed: 94,
    guideLength: 6.5,
    splashRadius: 1.95,
    spread: 0.022,
    moveMult: 1.08,
    auto: true,
    zoomFov: null,
    recoil: 0.018,
    bodyColor: 0x22c55e,
    accentColor: 0xfacc15,
    muzzleColor: 0xff6b1a,
    instantKillBounce: null,
  },
  {
    id: 'sniper',
    slot: 2,
    name: 'TOY SNIPER',
    shortName: 'SR',
    maxBounces: 5,
    fireRate: 1.05,
    baseDamage: 68,       // 1反射: 68 (HS即死), 2反射以上: 即死
    headMult: 1.8,
    projectileSpeed: 158,
    guideLength: 22.0,
    splashRadius: 2.75,
    spread: 0.001,
    moveMult: 0.92,
    auto: false,
    zoomFov: 26,
    recoil: 0.075,
    bodyColor: 0x7c3aed,
    accentColor: 0x38bdf8,
    muzzleColor: 0xff6b1a,
    instantKillBounce: 2, // 2反射以上でボディも即死
  },
  {
    id: 'pistol',
    slot: 3,
    name: 'TOY PISTOL',
    shortName: 'PISTOL',
    maxBounces: 4,
    fireRate: 0.24,
    baseDamage: 34,
    headMult: 1.65,
    projectileSpeed: 124,
    guideLength: 13.5,
    splashRadius: 2.2,
    spread: 0.004,
    moveMult: 1.18,
    auto: false,
    zoomFov: null,
    recoil: 0.036,
    bodyColor: 0xf43f5e,
    accentColor: 0xfef08a,
    muzzleColor: 0xff6b1a,
    instantKillBounce: null,
  },
];

export const DIFFICULTIES = {
  easy: {
    label: 'NPC (EASY)',
    thinkInterval: 0.42,
    fireCooldownMult: 1.85,
    aimJitter: 0.055,
    maxSearchBounces: 1,
    gravityUseChance: 0.12,
    gravityMinInterval: 14.0,
    crouchChance: 0.3,
    moveSpeedMult: 0.78,
  },
  normal: {
    label: 'NPC (NORMAL)',
    thinkInterval: 0.24,
    fireCooldownMult: 1.25,
    aimJitter: 0.025,
    maxSearchBounces: 2,
    gravityUseChance: 0.35,
    gravityMinInterval: 8.5,
    crouchChance: 0.55,
    moveSpeedMult: 0.92,
  },
  hard: {
    label: 'NPC (HARD)',
    thinkInterval: 0.14,
    fireCooldownMult: 0.92,
    aimJitter: 0.009,
    maxSearchBounces: 2,
    gravityUseChance: 0.65,
    gravityMinInterval: 5.2,
    crouchChance: 0.75,
    moveSpeedMult: 1.04,
  },
};

export const PEER_PREFIX = 'ricochet-toybox-v1-';
