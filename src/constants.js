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

// 8種類のカラフル・ペイントトイガン（各武器に固有能力付き）
export const WEAPONS = [
  {
    id: 'ar',
    slot: 0,
    name: 'TOY ASSAULT',
    shortName: 'AR',
    abilityName: 'BOUNCE GROW',
    abilityDesc: '反射ごとにインク範囲拡大',
    maxBounces: 3,
    fireRate: 0.115,
    baseDamage: 24,
    headMult: 1.55,
    projectileSpeed: 104,
    guideLength: 8.5,
    splashRadius: 2.35,
    spread: 0.009,
    pellets: 1,
    projectileType: 'ball',
    projectileGravity: 0,
    smartBounceAngle: 14,
    splatMult: 1.0,
    moveMult: 1.0,
    gravityCdMult: 1.0,
    dodgeCdMult: 1.0,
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
    abilityName: 'SPEED RUNNER',
    abilityDesc: '移動速度UP＆弾よけ高速回復',
    maxBounces: 2,
    fireRate: 0.068,
    baseDamage: 15,
    headMult: 1.4,
    projectileSpeed: 94,
    guideLength: 6.5,
    splashRadius: 1.95,
    spread: 0.022,
    pellets: 1,
    projectileType: 'ball',
    projectileGravity: 0,
    smartBounceAngle: 14,
    splatMult: 0.86,
    moveMult: 1.15,
    gravityCdMult: 1.0,
    dodgeCdMult: 1.45, // 弾よけクール回復1.45倍速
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
    abilityName: '2x BANK ONE-SHOT',
    abilityDesc: '2反射以上で即死＆長距離ガイド',
    maxBounces: 5,
    fireRate: 1.05,
    baseDamage: 68,
    headMult: 1.8,
    projectileSpeed: 158,
    guideLength: 22.0,
    splashRadius: 2.75,
    spread: 0.001,
    pellets: 1,
    projectileType: 'ball',
    projectileGravity: 0,
    smartBounceAngle: 13,
    splatMult: 1.25,
    moveMult: 0.92,
    gravityCdMult: 1.0,
    dodgeCdMult: 1.0,
    auto: false,
    zoomFov: 26,
    recoil: 0.075,
    bodyColor: 0x7c3aed,
    accentColor: 0x38bdf8,
    muzzleColor: 0xff6b1a,
    instantKillBounce: 2,
  },
  {
    id: 'pistol',
    slot: 3,
    name: 'TOY PISTOL',
    shortName: 'PISTOL',
    abilityName: 'MAGNET QUICK',
    abilityDesc: '重力反転クール1.5倍速回復',
    maxBounces: 4,
    fireRate: 0.24,
    baseDamage: 34,
    headMult: 1.65,
    projectileSpeed: 124,
    guideLength: 13.5,
    splashRadius: 2.2,
    spread: 0.004,
    pellets: 1,
    projectileType: 'ball',
    projectileGravity: 0,
    smartBounceAngle: 15,
    splatMult: 0.96,
    moveMult: 1.18,
    gravityCdMult: 1.55, // 重力反転クール回復1.55倍速
    dodgeCdMult: 1.15,
    auto: false,
    zoomFov: null,
    recoil: 0.036,
    bodyColor: 0xf43f5e,
    accentColor: 0xfef08a,
    muzzleColor: 0xff6b1a,
    instantKillBounce: null,
  },
  {
    id: 'shotgun',
    slot: 4,
    name: 'SPLASH SHOTGUN',
    shortName: 'SHOTGUN',
    abilityName: '6-PELLET BURST',
    abilityDesc: '6発同時散弾＆壁一斉バンク',
    maxBounces: 2,
    fireRate: 0.68,
    baseDamage: 16, // 6発全弾1反射なら96ダメージ！
    headMult: 1.35,
    projectileSpeed: 98,
    guideLength: 7.5,
    splashRadius: 2.1,
    spread: 0.072,
    pellets: 6,
    pelletPattern: 'cone',
    projectileType: 'ball',
    projectileGravity: 0,
    smartBounceAngle: 12,
    splatMult: 0.92,
    moveMult: 1.0,
    gravityCdMult: 1.0,
    dodgeCdMult: 1.0,
    auto: false,
    zoomFov: null,
    recoil: 0.068,
    bodyColor: 0xff7a18,
    accentColor: 0x2be0ff,
    muzzleColor: 0xff4d00,
    instantKillBounce: null,
  },
  {
    id: 'launcher',
    slot: 5,
    name: 'BUBBLE LAUNCHER',
    shortName: 'BUBBLE',
    abilityName: 'MEGA SPLASH',
    abilityDesc: '放物線大バウンド＆超広範囲塗り',
    maxBounces: 4,
    fireRate: 0.82,
    baseDamage: 52,
    headMult: 1.3,
    projectileSpeed: 62,
    guideLength: 10.0,
    splashRadius: 4.5, // 超広範囲ペンキ飛沫ダメージ！
    spread: 0.005,
    pellets: 1,
    projectileType: 'bubble',
    projectileGravity: 18.0, // 放物線を描いて大きく跳ねる！
    smartBounceAngle: 16,
    splatMult: 1.95, // 約2倍の超特大ペンキ池！
    moveMult: 0.94,
    gravityCdMult: 1.0,
    dodgeCdMult: 1.0,
    auto: false,
    zoomFov: null,
    recoil: 0.062,
    bodyColor: 0xfacc15,
    accentColor: 0xa855f7,
    muzzleColor: 0xff6b1a,
    instantKillBounce: null,
  },
  {
    id: 'disc',
    slot: 6,
    name: 'DISC BLASTER',
    shortName: 'DISC',
    abilityName: '6x HOMING DISC',
    abilityDesc: '最大6反射＆超強力追尾バウンス',
    maxBounces: 6,
    fireRate: 0.42,
    baseDamage: 32,
    headMult: 1.5,
    projectileSpeed: 112,
    guideLength: 18.0,
    splashRadius: 2.5,
    spread: 0.002,
    pellets: 1,
    projectileType: 'disc', // 回転フリスビー弾
    projectileGravity: 0,
    smartBounceAngle: 28, // 通常の2倍の強力ホーミング跳弾！
    splatMult: 1.15,
    moveMult: 1.08,
    gravityCdMult: 1.0,
    dodgeCdMult: 1.1,
    auto: false,
    zoomFov: null,
    recoil: 0.032,
    bodyColor: 0x06b6d4,
    accentColor: 0xff2e93,
    muzzleColor: 0xff6b1a,
    instantKillBounce: null,
  },
  {
    id: 'wave',
    slot: 7,
    name: 'PAINT WAVE',
    shortName: 'WAVE',
    abilityName: '3-WIDE CARPET',
    abilityDesc: '横3連同時発射で床・壁を一気塗り',
    maxBounces: 3,
    fireRate: 0.32,
    baseDamage: 18,
    headMult: 1.4,
    projectileSpeed: 96,
    guideLength: 9.0,
    splashRadius: 2.6,
    spread: 0.006,
    pellets: 3,
    pelletPattern: 'fan3', // 水平に均等3連扇状発射
    projectileType: 'ball',
    projectileGravity: 0,
    smartBounceAngle: 15,
    splatMult: 1.28,
    moveMult: 1.02,
    gravityCdMult: 1.0,
    dodgeCdMult: 1.0,
    auto: true,
    zoomFov: null,
    recoil: 0.038,
    bodyColor: 0xec4899,
    accentColor: 0x34d399,
    muzzleColor: 0xff6b1a,
    instantKillBounce: null,
  },
];

export const LOADOUT_SIZE = 3;
export const DEFAULT_LOADOUT = ['ar', 'shotgun', 'disc'];

export const WEAPON_ICON_MAP = {
  ar: '#toy-gun-ar',
  smg: '#toy-gun-smg',
  sniper: '#toy-gun-sr',
  pistol: '#toy-gun-pistol',
  shotgun: '#toy-gun-shotgun',
  launcher: '#toy-gun-launcher',
  disc: '#toy-gun-disc',
  wave: '#toy-gun-wave',
};

export function getWeaponById(id) {
  return WEAPONS.find((w) => w.id === id) || WEAPONS[0];
}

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
