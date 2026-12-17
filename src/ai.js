import * as THREE from 'three';
import { PLAYER_CFG, WEAPONS, DIFFICULTIES } from './constants.js';
import {
  moveWithCollisions,
  canStandUp,
  snapToCardinalNormal,
  getWorldNormal,
  simulateBounceShot,
} from './physics.js';
import { sound } from './audio.js';
import { computeWeaponShotDirections } from './weapons.js';

const _ray = new THREE.Raycaster();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();

/**
 * 平面 (planePt, planeNormal) に対して点 p を鏡像反転
 */
function mirrorPointAcrossPlane(p, planePt, planeNormal, out = new THREE.Vector3()) {
  const dist = (p.x - planePt.x) * planeNormal.x +
    (p.y - planePt.y) * planeNormal.y +
    (p.z - planePt.z) * planeNormal.z;
  out.set(
    p.x - 2 * dist * planeNormal.x,
    p.y - 2 * dist * planeNormal.y,
    p.z - 2 * dist * planeNormal.z
  );
  return out;
}

/**
 * 本格戦術 vs NPC AI
 * - 直撃を狙わず、鏡像法＋レイキャスト検証で「1〜2反射でプレイヤーに届く反射角」をリアルタイム探索
 * - 遮蔽物（積み木・ブロック）裏でしゃがんで身を隠す
 * - 不利な位置取り・射角詰まり・被弾時は自ら重力変更スキルを使って壁・天井へ移動し射角を作る
 */
export class NpcFighter {
  constructor(figure, difficulty = 'normal') {
    this.figure = figure;
    this.setDifficulty(difficulty);

    this.footPos = new THREE.Vector3(12, 0.05, 16);
    this.velocity = new THREE.Vector3();
    this.up = new THREE.Vector3(0, 1, 0);
    this.basisQuat = new THREE.Quaternion();
    this.targetBasisQuat = new THREE.Quaternion();

    this.yaw = 0;
    this.targetYaw = 0;
    this.pitch = 0;
    this.targetPitch = 0;

    this.crouching = false;
    this.grounded = true;
    this.hp = PLAYER_CFG.MAX_HP;
    this.alive = true;

    this.weaponIndex = 0;
    this.fireCooldown = 0.6;
    this.gravityCooldown = 0;
    this.thinkTimer = 0.2;
    this.strafeDir = 1;
    this.strafeTimer = 1.6;
    this.noShotStreak = 0;
    this.underFireTimer = 0;
    this.coverHoldTimer = 0;
    this.gravityActionTimer = 3.0;

    this.cachedShotDir = null;
    this.cachedShotBounces = 0;
    this.moveTarget = null;
    this.gameRule = 'kill'; // 'kill' | 'turf'
    this._turfSweep = 0;
    this._isPaintingShot = false;
    this.dodgeTimer = 0;
    this.dodgeCooldown = 0;
    this.dodgeDirWorld = new THREE.Vector3();
    this.dodgeDirX = 0;
    this.dodgeDirZ = 0;
  }

  setGameRule(rule) {
    this.gameRule = rule === 'turf' ? 'turf' : 'kill';
  }

  setDifficulty(diffKey) {
    this.diffKey = DIFFICULTIES[diffKey] ? diffKey : 'normal';
    this.cfg = DIFFICULTIES[this.diffKey];
  }

  reset(spawn) {
    this.footPos.copy(spawn.position);
    this.velocity.set(0, 0, 0);
    this.up.copy(spawn.up || new THREE.Vector3(0, 1, 0));
    this.targetBasisQuat.setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.up);
    this.basisQuat.copy(this.targetBasisQuat);
    this.yaw = spawn.yaw || 0;
    this.targetYaw = this.yaw;
    this.pitch = 0;
    this.targetPitch = 0;
    this.crouching = false;
    this.grounded = true;
    this.hp = PLAYER_CFG.MAX_HP;
    this.alive = true;
    this.fireCooldown = 0.7;
    this.gravityCooldown = 1.5;
    this.noShotStreak = 0;
    this.underFireTimer = 0;
    this.coverHoldTimer = 0;
    this.gravityActionTimer = 3.5;
    this.dodgeTimer = 0;
    this.dodgeCooldown = 0;
    this.dodgeDirX = 0;
    this.dodgeDirZ = 0;
    this.cachedShotDir = null;
    this.weaponIndex = 0;
    this.figure.clearPaint();
    this.figure.setWeapon(WEAPONS[0].id);
    this.figure.setVisible(true);
    this._syncFigureTransform();
  }

  notifyDamaged() {
    this.underFireTimer = 2.6;
    this.strafeDir *= -1;
    // 被弾したら素早く横っ飛びで弾よけステップを発動！
    if (this.dodgeCooldown <= 0 && Math.random() < (this.diffKey === 'hard' ? 0.85 : this.diffKey === 'normal' ? 0.58 : 0.3)) {
      this._triggerDodge(this.strafeDir, 0);
    }
    if (Math.random() < this.cfg.crouchChance) {
      this.coverHoldTimer = 1.4 + Math.random() * 1.1;
    }
  }

  _triggerDodge(localX, localZ) {
    const yawQ = _q1.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    const bodyRot = _q2.copy(this.targetBasisQuat).multiply(yawQ);
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(bodyRot).normalize();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(bodyRot).normalize();
    const len = Math.hypot(localX, localZ) || 1;
    this.dodgeDirX = localX / len;
    this.dodgeDirZ = localZ / len;
    this.dodgeDirWorld
      .set(0, 0, 0)
      .addScaledVector(forward, this.dodgeDirZ)
      .addScaledVector(right, this.dodgeDirX)
      .normalize();
    this.dodgeTimer = 0.28;
    this.dodgeCooldown = this.diffKey === 'hard' ? 1.8 : this.diffKey === 'normal' ? 2.6 : 3.8;
    sound.playDodge(10);
  }

  getEyePosition(out = new THREE.Vector3()) {
    const h = this.crouching ? PLAYER_CFG.CROUCH_EYE : PLAYER_CFG.STAND_EYE;
    return out.copy(this.footPos).addScaledVector(this.up, h);
  }

  getWeapon() {
    return WEAPONS[this.weaponIndex] || WEAPONS[0];
  }

  _selectWeaponForRange(dist) {
    let idx = 0; // AR
    const r = Math.random();
    if (this.gameRule === 'turf') {
      // ナワバリバトルは塗り性能の高い WAVE(7) / LAUNCHER(5) / SHOTGUN(4) / SMG(1) / AR(0) を積極活用
      if (r < 0.28) idx = 7;
      else if (r < 0.50) idx = 5;
      else if (r < 0.68) idx = 4;
      else if (r < 0.85) idx = 1;
      else idx = 0;
    } else if (dist > 22 && this.diffKey !== 'easy') {
      // 遠距離：SR(2) / DISC(6) / PISTOL(3)
      idx = r < 0.42 ? 2 : r < 0.78 ? 6 : 3;
    } else if (dist < 12) {
      // 近距離：SHOTGUN(4) / SMG(1) / WAVE(7) / LAUNCHER(5)
      if (r < 0.36) idx = 4;
      else if (r < 0.66) idx = 1;
      else if (r < 0.84) idx = 7;
      else idx = 5;
    } else {
      // 中距離：DISC(6) / AR(0) / LAUNCHER(5) / PISTOL(3)
      if (r < 0.32) idx = 6;
      else if (r < 0.64) idx = 0;
      else if (r < 0.82) idx = 5;
      else idx = 3;
    }
    if (idx !== this.weaponIndex) {
      this.weaponIndex = idx;
      this.figure.setWeapon(WEAPONS[idx].id);
    }
  }

  /**
   * ナワバリバトル用：周囲の床・壁・天井・おもちゃ障害物を効率よく塗るスイープ射角を生成
   */
  _pickTurfPaintDir() {
    this._turfSweep += 0.68 + Math.random() * 0.45;
    const sweepYaw = this._turfSweep;
    // 床・壁・オブジェクトへランダムに角度を振って1発の跳弾で複数面を塗る
    const pitchChoices = [-0.42, -0.22, 0.05, 0.28, -0.52];
    const pitch = pitchChoices[Math.floor(Math.random() * pitchChoices.length)] + (Math.random() - 0.5) * 0.14;
    const localDir = new THREE.Vector3(
      -Math.sin(sweepYaw) * Math.cos(pitch),
      Math.sin(pitch),
      -Math.cos(sweepYaw) * Math.cos(pitch)
    ).normalize();
    return localDir.applyQuaternion(this.targetBasisQuat).normalize();
  }

  /**
   * プレイヤーに直接射線が通っているか（遮蔽判定用）
   */
  _hasDirectLOS(fromPos, toPos, arenaMeshes) {
    const dir = toPos.clone().sub(fromPos);
    const dist = dir.length();
    if (dist < 0.1) return true;
    dir.divideScalar(dist);
    _ray.set(fromPos, dir);
    _ray.near = 0.2;
    _ray.far = dist - 0.3;
    const hits = _ray.intersectObjects(arenaMeshes, false);
    return hits.length === 0;
  }

  /**
   * 鏡像法＋実レイキャスト検証による 1〜2 反射角リアルタイム探索
   */
  _findRicochetSolution(muzzlePos, targetPos, arena, playerHitboxes) {
    const surfaces = arena.bounceSurfaces;
    const arenaMeshes = arena.raycastMeshes;
    const weapon = this.getWeapon();
    const maxBounces = Math.min(weapon.maxBounces, this.cfg.maxSearchBounces);

    let best = null;
    const mirror1 = new THREE.Vector3();
    const mirror2 = new THREE.Vector3();
    const candidateDir = new THREE.Vector3();

    // 1) 1反射探索（全部の主要反射面を評価、ただし銃口とターゲットが表側にある面のみ）
    // ランダムオフセットで毎フレーム偏らないように走査
    const validSurfaces = [];
    for (let i = 0; i < surfaces.length; i++) {
      const s = surfaces[i];
      const dM = (muzzlePos.x - s.point.x) * s.normal.x +
        (muzzlePos.y - s.point.y) * s.normal.y +
        (muzzlePos.z - s.point.z) * s.normal.z;
      const dT = (targetPos.x - s.point.x) * s.normal.x +
        (targetPos.y - s.point.y) * s.normal.y +
        (targetPos.z - s.point.z) * s.normal.z;
      if (dM > 0.4 && dT > 0.4 && dM < 46) {
        validSurfaces.push({ s, dM });
      }
    }
    validSurfaces.sort((a, b) => a.dM - b.dM);

    const checkLimit1 = Math.min(validSurfaces.length, 28);
    for (let i = 0; i < checkLimit1; i++) {
      const s = validSurfaces[i].s;
      mirrorPointAcrossPlane(targetPos, s.point, s.normal, mirror1);
      candidateDir.copy(mirror1).sub(muzzlePos);
      const len = candidateDir.length();
      if (len < 0.5) continue;
      candidateDir.divideScalar(len);

      const res = simulateBounceShot(muzzlePos, candidateDir, maxBounces, arenaMeshes, playerHitboxes, 55);
      if (res.hitTarget && res.bounces >= 1) {
        const score = res.bounces * 18 + (res.zone === 'head' ? 14 : 0) - len * 0.25;
        if (!best || score > best.score) {
          best = { dir: candidateDir.clone(), bounces: res.bounces, score };
        }
        // 高スコアなら早期終了してCPU負荷を抑える
        if (this.diffKey === 'easy' || (res.bounces >= 1 && score > 16)) {
          break;
        }
      }
    }

    // 2) 2反射探索（NORMAL / HARDで1反射が見つからない、またはスナイパー2反射即死を狙う場合）
    if ((!best || (weapon.id === 'sniper' && best.bounces < 2)) && maxBounces >= 2) {
      // 部屋の6面＋最寄りの反射面・45度鏡の上位8面でペアを作る
      const topPool = validSurfaces.slice(0, 9).map((v) => v.s);
      let checked = 0;
      outer: for (let i = 0; i < topPool.length; i++) {
        const s1 = topPool[i];
        for (let j = 0; j < topPool.length; j++) {
          if (i === j) continue;
          const s2 = topPool[j];
          // 平行・同一法線面ペアはスキップ
          if (Math.abs(s1.normal.dot(s2.normal)) > 0.96) continue;

          checked++;
          if (checked > 22) break outer;

          // ターゲットを s2 で反転 → さらに s1 で反転（M -> s1 -> s2 -> T）
          mirrorPointAcrossPlane(targetPos, s2.point, s2.normal, mirror1);
          mirrorPointAcrossPlane(mirror1, s1.point, s1.normal, mirror2);
          candidateDir.copy(mirror2).sub(muzzlePos);
          const len = candidateDir.length();
          if (len < 1.0 || len > 72) continue;
          candidateDir.divideScalar(len);

          const res = simulateBounceShot(muzzlePos, candidateDir, 2, arenaMeshes, playerHitboxes, 55);
          if (res.hitTarget && res.bounces >= 1) {
            const score = res.bounces * 24 + (res.zone === 'head' ? 16 : 0) - len * 0.2;
            if (!best || score > best.score) {
              best = { dir: candidateDir.clone(), bounces: res.bounces, score };
            }
            if (res.bounces >= 2) break outer;
          }
        }
      }
    }

    return best;
  }

  /**
   * 自ら重力変更スキルを発動して壁や天井へ移動し新しい射角を作る
   */
  _tryAiGravityShift(arena, playerPos, onGravityShift) {
    if (this.gravityCooldown > 0) return false;
    const eye = this.getEyePosition(new THREE.Vector3());

    // 候補方向：上（天井）・左右の壁・プレイヤーを見下ろせる高所方向
    const dirs = [
      new THREE.Vector3(0, 1, 0),
      new THREE.Vector3(1, 0.35, 0).normalize(),
      new THREE.Vector3(-1, 0.35, 0).normalize(),
      new THREE.Vector3(0, 0.35, 1).normalize(),
      new THREE.Vector3(0, 0.35, -1).normalize(),
      new THREE.Vector3(0, -1, 0),
    ];

    // シャッフルして多様性を持たせる
    for (let i = dirs.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [dirs[i], dirs[j]] = [dirs[j], dirs[i]];
    }

    for (const d of dirs) {
      _ray.set(eye, d);
      _ray.near = 1.2;
      _ray.far = 36;
      const hits = _ray.intersectObjects(arena.raycastMeshes, false);
      if (hits.length === 0) continue;
      const hit = hits[0];
      if (!hit.object.userData?.gravityAllowed) continue;

      const n = getWorldNormal(hit, new THREE.Vector3());
      if (n.dot(d) > 0) n.negate();
      const newUp = snapToCardinalNormal(n, new THREE.Vector3());
      if (newUp.dot(this.up) > 0.9) continue;

      // プレイヤーと近すぎる面は避ける
      if (hit.point.distanceTo(playerPos) < 5.0) continue;

      // 重力反転実行！
      const curH = this.crouching ? PLAYER_CFG.CROUCH_HEIGHT : PLAYER_CFG.STAND_HEIGHT;
      const center = this.footPos.clone().addScaledVector(this.up, curH * 0.5);
      const deltaQ = new THREE.Quaternion().setFromUnitVectors(this.up, newUp);
      this.targetBasisQuat.premultiply(deltaQ).normalize();
      this.up.copy(newUp);
      this.footPos.copy(center).addScaledVector(this.up, -curH * 0.5);

      this.velocity.multiplyScalar(0.3);
      this.velocity.addScaledVector(newUp, -5.2);
      this.grounded = false;
      this.crouching = false;
      this.gravityCooldown = Math.max(PLAYER_CFG.GRAVITY_COOLDOWN, this.cfg.gravityMinInterval);
      this.gravityActionTimer = this.cfg.gravityMinInterval;
      this.noShotStreak = 0;

      sound.playGravityShift();
      if (onGravityShift) onGravityShift(this.footPos, newUp);
      return true;
    }
    return false;
  }

  _aimTowardsWorldDir(worldDir) {
    const invBasis = this.targetBasisQuat.clone().invert();
    const localDir = worldDir.clone().applyQuaternion(invBasis).normalize();
    this.targetYaw = Math.atan2(-localDir.x, -localDir.z);
    this.targetPitch = THREE.MathUtils.clamp(
      Math.asin(THREE.MathUtils.clamp(localDir.y, -0.95, 0.95)),
      -1.25,
      1.25
    );
  }

  _syncFigureTransform() {
    this.figure.root.position.copy(this.footPos);
    const yawQ = _q1.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    this.figure.root.quaternion.copy(this.basisQuat).multiply(yawQ);
  }

  update(dt, arena, playerInfo, onShoot, onLand, onGravityShift, incomingProjectiles = []) {
    if (!this.alive) return;

    const activeW = this.getWeapon();
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    this.gravityCooldown = Math.max(0, this.gravityCooldown - dt * (activeW.gravityCdMult || 1.0));
    this.dodgeCooldown = Math.max(0, this.dodgeCooldown - dt * (activeW.dodgeCdMult || 1.0));
    this.dodgeTimer = Math.max(0, this.dodgeTimer - dt);
    this.underFireTimer = Math.max(0, this.underFireTimer - dt);

    // 飛来する危険な跳弾を検知したら素早く横っ飛びで弾よけ！
    if (this.dodgeCooldown <= 0 && this.dodgeTimer <= 0 && incomingProjectiles.length > 0) {
      const myCenter = this.footPos.clone().addScaledVector(this.up, 0.9);
      const reactChance = this.diffKey === 'hard' ? 0.85 : this.diffKey === 'normal' ? 0.55 : 0.25;
      for (let i = 0; i < incomingProjectiles.length; i++) {
        const proj = incomingProjectiles[i];
        if (proj.ownerId !== 'player' || proj.bounces < 1) continue;
        const toMe = myCenter.clone().sub(proj.pos);
        const dist = toMe.length();
        if (dist < 7.5 && dist > 0.5 && toMe.dot(proj.dir) > dist * 0.72) {
          if (Math.random() < reactChance) {
            this._triggerDodge(Math.random() < 0.5 ? -1 : 1, 0);
          } else {
            this.dodgeCooldown = 0.6;
          }
          break;
        }
      }
    }
    this.coverHoldTimer = Math.max(0, this.coverHoldTimer - dt);
    this.gravityActionTimer = Math.max(0, this.gravityActionTimer - dt);
    this.thinkTimer -= dt;
    this.strafeTimer -= dt;

    if (this.strafeTimer <= 0) {
      this.strafeTimer = 1.1 + Math.random() * 1.5;
      this.strafeDir = Math.random() < 0.5 ? -1 : 1;
    }

    const eye = this.getEyePosition(new THREE.Vector3());
    const targetCenter = playerInfo.center;
    const toPlayer = targetCenter.clone().sub(eye);
    const distToPlayer = toPlayer.length();

    // 思考サイクル：跳弾ルート探索・遮蔽しゃがみ判断・重力変更判断
    if (this.thinkTimer <= 0) {
      this.thinkTimer = this.cfg.thinkInterval;
      this._selectWeaponForRange(distToPlayer);

      const hasLOS = this._hasDirectLOS(eye, targetCenter, arena.raycastMeshes);
      const muzzlePos = this.figure.getMuzzleWorldPosition(new THREE.Vector3());
      const sol = playerInfo.alive
        ? this._findRicochetSolution(muzzlePos, targetCenter, arena, playerInfo.hitboxes)
        : null;

      if (sol && (this.gameRule === 'kill' || Math.random() < 0.42)) {
        this.cachedShotDir = sol.dir;
        this.cachedShotBounces = sol.bounces;
        this._isPaintingShot = false;
        this.noShotStreak = 0;
        this._aimTowardsWorldDir(sol.dir);
      } else if (this.gameRule === 'turf') {
        // ナワバリバトル：周囲の壁・床・オブジェクトをどんどん塗りまくる！
        const paintDir = this._pickTurfPaintDir();
        this.cachedShotDir = paintDir;
        this._isPaintingShot = true;
        this.noShotStreak++;
        this._aimTowardsWorldDir(paintDir);
      } else {
        this.cachedShotDir = null;
        this._isPaintingShot = false;
        this.noShotStreak++;
        // 射線がなければプレイヤーの方を概ね向いて移動
        this._aimTowardsWorldDir(toPlayer.clone().normalize());
      }

      // 遮蔽物しゃがみ戦術：直接LOSがあるのに被弾中、または反射射角を確保しつつ低い積み木裏で身を隠す
      const wantsHide = (this.underFireTimer > 0 && hasLOS) || this.coverHoldTimer > 0 || (sol && !hasLOS && Math.random() < this.cfg.crouchChance);
      if (wantsHide) {
        this.crouching = true;
      } else if (this.crouching && canStandUp(this.footPos, this.up, PLAYER_CFG.RADIUS, arena.colliders)) {
        this.crouching = false;
      }

      // 重力変更スキル発動判断（不利位置・射角なし・プレイヤーが別重力面）
      const diffGravity = playerInfo.up.dot(this.up) < 0.5;
      const shouldShift =
        this.gravityCooldown <= 0 &&
        this.gravityActionTimer <= 0 &&
        (this.noShotStreak >= 3 || this.underFireTimer > 1.2 || diffGravity) &&
        Math.random() < this.cfg.gravityUseChance;

      if (shouldShift) {
        this._tryAiGravityShift(arena, targetCenter, onGravityShift);
      }
    }

    // 姿勢・エイム角の滑らか補間
    this.basisQuat.slerp(this.targetBasisQuat, 1 - Math.exp(-9.0 * dt));
    // 最短角度差で yaw 補間
    let dYaw = this.targetYaw - this.yaw;
    while (dYaw > Math.PI) dYaw -= Math.PI * 2;
    while (dYaw < -Math.PI) dYaw += Math.PI * 2;
    this.yaw += dYaw * (1 - Math.exp(-9.5 * dt));
    this.pitch = THREE.MathUtils.lerp(this.pitch, this.targetPitch, 1 - Math.exp(-9.5 * dt));

    // 戦術移動（距離維持＋ストレイフ＋遮蔽物活用）
    const yawQ = _q1.setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    const bodyRot = _q2.copy(this.targetBasisQuat).multiply(yawQ);
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(bodyRot).normalize();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(bodyRot).normalize();

    // プレイヤーへの平面方向
    const flatToPlayer = toPlayer.clone().addScaledVector(this.up, -toPlayer.dot(this.up));
    const flatDist = flatToPlayer.length();
    if (flatDist > 0.01) flatToPlayer.divideScalar(flatDist);
    const flatRight = new THREE.Vector3().crossVectors(flatToPlayer, this.up).normalize();

    const wishDir = new THREE.Vector3();
    if (this.cachedShotDir && this.crouching) {
      // 反射射角を確保してしゃがみ射撃中は小刻みなストレイフ
      wishDir.addScaledVector(flatRight, this.strafeDir * 0.45);
    } else {
      if (flatDist > 19) wishDir.addScaledVector(flatToPlayer, 0.8);
      else if (flatDist < 8.5) wishDir.addScaledVector(flatToPlayer, -0.85);
      wishDir.addScaledVector(flatRight, this.strafeDir * 0.9);
    }
    if (wishDir.lengthSq() > 0.001) wishDir.normalize();

    const wCfg = this.getWeapon();
    const baseSpeed = (this.crouching ? PLAYER_CFG.CROUCH_SPEED : PLAYER_CFG.WALK_SPEED) *
      wCfg.moveMult *
      this.cfg.moveSpeedMult;

    const upSpeed = this.velocity.dot(this.up);
    const horizVel = this.velocity.clone().addScaledVector(this.up, -upSpeed);
    if (this.dodgeTimer > 0) {
      const burst = 14.0 + (this.dodgeTimer / 0.28) * 10.0;
      horizVel.copy(this.dodgeDirWorld).multiplyScalar(burst);
    } else {
      horizVel.lerp(wishDir.multiplyScalar(baseSpeed), 1 - Math.exp(-(this.grounded ? 10 : 3.5) * dt));
    }

    let nextUpSpeed = upSpeed - PLAYER_CFG.GRAVITY * dt;
    // たまに障害物越え・回避ジャンプ
    if (this.grounded && this.noShotStreak >= 2 && Math.random() < 0.015) {
      nextUpSpeed = PLAYER_CFG.JUMP_SPEED * 0.92;
      this.grounded = false;
    }

    this.velocity.copy(horizVel).addScaledVector(this.up, nextUpSpeed);
    const curHeight = (this.crouching || this.dodgeTimer > 0) ? PLAYER_CFG.CROUCH_HEIGHT : PLAYER_CFG.STAND_HEIGHT;
    const prevGrounded = this.grounded;
    this.grounded = moveWithCollisions(
      this.footPos,
      this.velocity,
      this.up,
      curHeight,
      PLAYER_CFG.RADIUS,
      dt,
      arena.colliders
    );

    if (this.grounded && !prevGrounded) {
      if (onLand) onLand(this.footPos, this.up);
    }

    // フィギュア姿勢とプロシージャルアニメーション更新
    this._syncFigureTransform();
    const velF = horizVel.dot(forward);
    const velR = horizVel.dot(right);
    this.figure.updateAnimation({
      velF,
      velR,
      crouchTarget: this.crouching,
      pitch: this.pitch,
      grounded: this.grounded,
      dodgeAmount: this.dodgeTimer > 0 ? Math.min(1, this.dodgeTimer / 0.24) : 0,
      dodgeDirX: this.dodgeDirX,
      dodgeDirZ: this.dodgeDirZ,
      dt,
    });

    // 射撃実行（キル対戦時は1反射以上の解がある時のみ、ナワバリ時は塗り射撃も積極実行）
    const canFireTarget = this._isPaintingShot || playerInfo.alive;
    if (this.cachedShotDir && this.fireCooldown <= 0 && canFireTarget) {
      const jitter = this._isPaintingShot ? this.cfg.aimJitter + 0.06 : this.cfg.aimJitter;
      const fireDir = this.cachedShotDir.clone();
      fireDir.x += (Math.random() - 0.5) * jitter;
      fireDir.y += (Math.random() - 0.5) * jitter;
      fireDir.z += (Math.random() - 0.5) * jitter;
      fireDir.normalize();

      const muzzle = this.figure.getMuzzleWorldPosition(new THREE.Vector3());
      const pelletDirs = computeWeaponShotDirections(fireDir, this.up, wCfg, 1.0);
      const shots = pelletDirs.map((d) => ({ origin: muzzle.clone(), dir: d }));

      this.figure.triggerRecoil(wCfg.recoil * 4.5);
      const cdMult = this._isPaintingShot ? this.cfg.fireCooldownMult * 1.15 : this.cfg.fireCooldownMult;
      this.fireCooldown = wCfg.fireRate * cdMult;

      sound.playShoot(wCfg.id, distToPlayer);
      if (onShoot) {
        onShoot({ shots, origin: muzzle, dir: fireDir, weaponId: wCfg.id });
      }
    }
  }
}
