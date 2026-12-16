export const ARENA = {
  WIDTH: 44,   // X: -22 .. +22 (おもちゃ視点で巨大な子供部屋)
  HEIGHT: 24,  // Y: 0 .. 24
  DEPTH: 44,   // Z: -22 .. +22
};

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
  GRAVITY_MAX_RANGE: 42.0,
  MAX_HP: 100,
  WIN_SCORE: 5,
};

// 反射回数に応じた色・倍率
export const BOUNCE_STYLE = [
  { color: 0xe6edf5, emissive: 0x99aabb, label: 'DIRECT (0 DMG)', dmgMult: 0.0, speedMult: 1.0 },
  { color: 0x25e5ff, emissive: 0x00c8ff, label: '1x RICOCHET',    dmgMult: 1.0, speedMult: 1.22 },
  { color: 0xffd93d, emissive: 0xffb700, label: '2x BANK SHOT',   dmgMult: 1.48, speedMult: 1.46 },
  { color: 0xff2e93, emissive: 0xff176b, label: '3x+ HYPER BOUNCE', dmgMult: 2.0, speedMult: 1.72 },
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
    projectileSpeed: 64,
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
    projectileSpeed: 58,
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
    projectileSpeed: 98,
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
    projectileSpeed: 76,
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
