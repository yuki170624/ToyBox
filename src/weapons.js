import * as THREE from 'three';
import { WEAPONS, getBounceStyle } from './constants.js';
import { raycastProjectileStep } from './physics.js';
import { sound } from './audio.js';

function makeToyPlastic(color, roughness = 0.18) {
  return new THREE.MeshPhysicalMaterial({
    color,
    roughness,
    metalness: 0.03,
    clearcoat: 0.92,
    clearcoatRoughness: 0.1,
    reflectivity: 0.9,
  });
}

function makeClearTankPlastic() {
  return new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.34,
    roughness: 0.06,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    depthWrite: false,
  });
}

function makePaintLiquidMat(color) {
  return new THREE.MeshPhysicalMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.25,
    roughness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
  });
}

/**
 * 4種ペイントボール・トイガンの3Dモデルを生成（1人称・3人称共用）
 * 丸みのあるカラフル光沢プラスチック成形＋クリアペイントタンク＋セーフティオレンジ銃口
 */
export function buildToyGunMesh(weaponId) {
  const cfg = WEAPONS.find((w) => w.id === weaponId) || WEAPONS[0];
  const group = new THREE.Group();
  group.name = `ToyGun_${cfg.id}`;

  const bodyMat = makeToyPlastic(cfg.bodyColor, 0.18);
  const accentMat = makeToyPlastic(cfg.accentColor, 0.18);
  const muzzleMat = makeToyPlastic(cfg.muzzleColor, 0.2);
  const whitePlastic = makeToyPlastic(0xf7f9fc, 0.2);
  const darkMat = makeToyPlastic(0x283347, 0.28);
  const glassMat = makeClearTankPlastic();

  const addPart = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(rx, ry, rz);
    m.castShadow = true;
    group.add(m);
    return m;
  };

  let muzzlePos = new THREE.Vector3(0, 0.04, -0.58);

  if (cfg.id === 'ar') {
    // 1. スプラッシュ・アサルト（ブルー×イエロー×ライム×上部シアンペイントタンク）
    const limeMat = makeToyPlastic(0x22e568, 0.18);
    const paintMat = makePaintLiquidMat(0x00d8ff);

    // 丸みのあるメインレシーバー
    addPart(new THREE.CapsuleGeometry(0.062, 0.44, 10, 16), bodyMat, 0, 0.03, -0.14, Math.PI / 2);
    addPart(new THREE.BoxGeometry(0.118, 0.09, 0.36), bodyMat, 0, 0.0, -0.12);
    // イエローのハンドガード＆レール
    addPart(new THREE.CapsuleGeometry(0.052, 0.22, 8, 14), accentMat, 0, 0.01, -0.32, Math.PI / 2);
    addPart(new THREE.BoxGeometry(0.085, 0.12, 0.22), whitePlastic, 0, -0.01, 0.23);
    // グリップ＆ライムトリガーガード
    addPart(new THREE.CapsuleGeometry(0.034, 0.14, 8, 12), darkMat, 0, -0.11, 0.06, 0.24);
    addPart(new THREE.CapsuleGeometry(0.038, 0.14, 8, 12), limeMat, 0, -0.12, -0.18, -0.14);
    // 上部クリアペイントボトル（中にシアンペンキ）
    addPart(new THREE.CapsuleGeometry(0.052, 0.12, 10, 16), paintMat, 0, 0.135, -0.08, Math.PI / 2);
    addPart(new THREE.CapsuleGeometry(0.06, 0.14, 10, 16), glassMat, 0, 0.135, -0.08, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.036, 0.04, 0.035, 14), accentMat, 0, 0.09, -0.08);
    // バレル＆ぷっくりオレンジ銃口ノズル
    addPart(new THREE.CylinderGeometry(0.034, 0.038, 0.24, 16), whitePlastic, 0, 0.035, -0.5, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.05, 0.042, 0.095, 16), muzzleMat, 0, 0.035, -0.64, Math.PI / 2);
    muzzlePos.set(0, 0.035, -0.7);
  } else if (cfg.id === 'smg') {
    // 2. ラピッド・SMG（ビビッドグリーン×イエロー×下部クリアペイントボトル）
    const cyanMat = makeToyPlastic(0x18dcff, 0.18);
    const paintMat = makePaintLiquidMat(0xffd93d);

    addPart(new THREE.CapsuleGeometry(0.065, 0.28, 10, 16), bodyMat, 0, 0.03, -0.09, Math.PI / 2);
    addPart(new THREE.BoxGeometry(0.122, 0.06, 0.26), accentMat, 0, 0.075, -0.11);
    addPart(new THREE.CapsuleGeometry(0.034, 0.13, 8, 12), darkMat, 0, -0.1, 0.04, 0.2);
    // 丸型クリアペイントボトル（下向き装着）
    addPart(new THREE.SphereGeometry(0.076, 16, 14), paintMat, 0, -0.135, -0.15);
    addPart(new THREE.SphereGeometry(0.086, 16, 14), glassMat, 0, -0.13, -0.15);
    addPart(new THREE.CylinderGeometry(0.045, 0.05, 0.04, 14), cyanMat, 0, -0.055, -0.15);
    // バレル＆オレンジノズル
    addPart(new THREE.CylinderGeometry(0.038, 0.04, 0.15, 16), whitePlastic, 0, 0.03, -0.32, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.052, 0.045, 0.085, 16), muzzleMat, 0, 0.03, -0.41, Math.PI / 2);
    muzzlePos.set(0, 0.03, -0.46);
  } else if (cfg.id === 'sniper') {
    // 3. チャージャー・スナイパー（パープル×スカイブルー×イエロー＋ロング加圧ペイントチューブ）
    const yellowMat = makeToyPlastic(0xffd12e, 0.18);
    const paintMat = makePaintLiquidMat(0xff2e93);

    addPart(new THREE.CapsuleGeometry(0.056, 0.52, 10, 16), bodyMat, 0, 0.02, -0.16, Math.PI / 2);
    addPart(new THREE.BoxGeometry(0.088, 0.12, 0.3), yellowMat, 0, 0.0, 0.27);
    addPart(new THREE.CapsuleGeometry(0.032, 0.13, 8, 12), darkMat, 0, -0.1, 0.06, 0.24);
    // サイドクリアペイントタンク
    addPart(new THREE.CapsuleGeometry(0.038, 0.18, 8, 14), paintMat, 0, -0.075, -0.18, Math.PI / 2);
    addPart(new THREE.CapsuleGeometry(0.045, 0.2, 8, 14), glassMat, 0, -0.075, -0.18, Math.PI / 2);
    // ロングバレル＆大型オレンジマズルキャップ
    addPart(new THREE.CylinderGeometry(0.03, 0.035, 0.56, 16), whitePlastic, 0, 0.035, -0.72, Math.PI / 2);
    addPart(new THREE.CylinderGeometry(0.048, 0.042, 0.12, 16), muzzleMat, 0, 0.035, -1.03, Math.PI / 2);
    // カラフル光学スコープ
    addPart(new THREE.BoxGeometry(0.04, 0.05, 0.06), yellowMat, 0, 0.095, -0.08);
    addPart(new THREE.BoxGeometry(0.04, 0.05, 0.06), yellowMat, 0, 0.095, -0.26);
    addPart(new THREE.CylinderGeometry(0.05, 0.042, 0.34, 16), accentMat, 0, 0.145, -0.18, Math.PI / 2);
    muzzlePos.set(0, 0.035, -1.1);
  } else {
    // 4. ポップ・ピストル（コーラルレッド×レモンイエロー×シアングリップ＋ミニペイントカプセル）
    const cyanMat = makeToyPlastic(0x25d9ff, 0.18);
    const paintMat = makePaintLiquidMat(0x00e5ff);

    addPart(new THREE.CapsuleGeometry(0.052, 0.24, 10, 16), bodyMat, 0, 0.045, -0.08, Math.PI / 2);
    addPart(new THREE.BoxGeometry(0.092, 0.045, 0.26), accentMat, 0, 0.08, -0.09);
    addPart(new THREE.CapsuleGeometry(0.034, 0.14, 8, 12), cyanMat, 0, -0.08, 0.04, 0.26);
    // 上部ミニペイントカプセル
    addPart(new THREE.SphereGeometry(0.042, 14, 12), paintMat, 0, 0.125, -0.05);
    addPart(new THREE.SphereGeometry(0.049, 14, 12), glassMat, 0, 0.125, -0.05);
    // オレンジ銃口ノズル
    addPart(new THREE.CylinderGeometry(0.042, 0.036, 0.085, 16), muzzleMat, 0, 0.045, -0.27, Math.PI / 2);
    muzzlePos.set(0, 0.045, -0.32);
  }

  group.userData.muzzleOffset = muzzlePos;
  return group;
}

/**
 * ペイントボール弾・跳弾トレーサー・ペンキ飛沫ドロップレット管理
 */
export class ProjectileManager {
  constructor(scene) {
    this.scene = scene;
    this.projectiles = [];
    this.trails = [];
    this.particles = [];
    this.rings = [];

    // ペイントボール弾（適度な通常弾サイズのぷるんとした球状カプセル）
    this._ballGeo = new THREE.SphereGeometry(0.042, 14, 12);
    this._yAxis = new THREE.Vector3(0, 1, 0);
    // 飛び散るペンキ液滴パーティクル用球体
    this._dropletGeo = new THREE.SphereGeometry(0.036, 8, 8);
    this._ringGeo = new THREE.RingGeometry(0.08, 0.17, 24);
  }

  spawnShot({ origin, dir, weaponId, ownerId, isLocalAuthoritative = true }) {
    const weapon = WEAPONS.find((w) => w.id === weaponId) || WEAPONS[0];
    const style0 = getBounceStyle(0);

    const ballMat = new THREE.MeshPhysicalMaterial({
      color: style0.color,
      emissive: style0.emissive,
      emissiveIntensity: 0.75,
      roughness: 0.08,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
    });
    const mesh = new THREE.Mesh(this._ballGeo, ballMat);
    mesh.scale.set(1.0, 1.22, 1.0);
    mesh.position.copy(origin);
    mesh.quaternion.setFromUnitVectors(this._yAxis, dir.clone().normalize());
    this.scene.add(mesh);

    this.projectiles.push({
      mesh,
      mat: ballMat,
      pos: origin.clone(),
      dir: dir.clone().normalize(),
      weapon,
      ownerId,
      isLocalAuthoritative,
      bounces: 0,
      speed: weapon.projectileSpeed,
      life: 3.6,
    });
  }

  _addTrailSegment(start, end, bounces) {
    const style = getBounceStyle(bounces);
    const dist = start.distanceTo(end);
    if (dist < 0.02) return;

    const radius = bounces === 0 ? 0.022 : 0.032 + Math.min(bounces, 3) * 0.01;
    const geo = new THREE.CylinderGeometry(radius, radius, dist, 6, 1, true);
    const mat = new THREE.MeshBasicMaterial({
      color: style.color,
      transparent: true,
      opacity: bounces === 0 ? 0.55 : 0.92,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    const mid = start.clone().add(end).multiplyScalar(0.5);
    mesh.position.copy(mid);
    const up = new THREE.Vector3(0, 1, 0);
    const dir = end.clone().sub(start).normalize();
    mesh.quaternion.setFromUnitVectors(up, dir);
    this.scene.add(mesh);

    this.trails.push({
      mesh,
      geo,
      mat,
      life: bounces === 0 ? 0.24 : 0.48 + bounces * 0.08,
      maxLife: bounces === 0 ? 0.24 : 0.48 + bounces * 0.08,
    });
  }

  /**
   * ぷるんとしたペンキ液滴しぶき（または0反射時の軽い白反発粒）を飛ばす
   */
  spawnPaintSplash(point, normal, colorHex, count = 12, speed = 5.5) {
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshPhysicalMaterial({
        color: colorHex,
        roughness: 0.06,
        clearcoat: 1.0,
        transparent: true,
        opacity: 1,
      });
      const m = new THREE.Mesh(this._dropletGeo, mat);
      const s = 0.55 + Math.random() * 0.95;
      m.scale.setScalar(s);
      m.position.copy(point);

      const v = new THREE.Vector3(
        (Math.random() - 0.5) * 2,
        (Math.random() - 0.5) * 2,
        (Math.random() - 0.5) * 2
      ).normalize();
      if (v.dot(normal) < 0) v.reflect(normal);
      v.multiplyScalar(speed * (0.4 + Math.random() * 0.85));
      this.scene.add(m);
      this.particles.push({
        mesh: m,
        mat,
        vel: v,
        life: 0.32 + Math.random() * 0.24,
        maxLife: 0.52,
        gravity: 12.5,
      });
    }
  }

  spawnBounceRing(point, normal, colorHex, maxScale = 3.2) {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(this._ringGeo, mat);
    mesh.position.copy(point).addScaledVector(normal, 0.03);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    mesh.quaternion.copy(q);
    this.scene.add(mesh);

    this.rings.push({
      mesh,
      mat,
      life: 0.3,
      maxLife: 0.3,
      maxScale,
    });
  }

  update(dt, arenaMeshes, getTargets, listenerPos, onHit) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this._removeProjectile(i);
        continue;
      }

      let remaining = p.speed * dt;
      let alive = true;
      const targets = getTargets ? getTargets(p.ownerId) : [];

      let safety = 0;
      while (remaining > 0.001 && alive && safety < 5) {
        safety++;
        const hit = raycastProjectileStep(p.pos, p.dir, remaining, arenaMeshes, targets);
        if (!hit) {
          const nextPos = p.pos.clone().addScaledVector(p.dir, remaining);
          this._addTrailSegment(p.pos, nextPos, p.bounces);
          p.pos.copy(nextPos);
          remaining = 0;
          break;
        }

        this._addTrailSegment(p.pos, hit.point, p.bounces);
        const distToListener = listenerPos ? hit.point.distanceTo(listenerPos) : 0;

        if (hit.type === 'character') {
          const hb = hit.object.userData?.hitbox || { ownerId: 'unknown', zone: 'body', figure: null };
          const style = getBounceStyle(p.bounces);

          if (p.bounces === 0) {
            // 0反射＝ダメージ0！ペイントボールは割れず、白いビニール素体に弾かれるのみ（ペンキは付かない！）
            sound.playPlasticDeflect(distToListener);
            this.spawnBounceRing(hit.point, hit.normal, 0xffffff, 2.0);
            if (onHit) {
              onHit({
                ownerId: p.ownerId,
                targetOwnerId: hb.ownerId,
                zone: hb.zone,
                bounces: 0,
                damage: 0,
                paintColor: style.color,
                hitObject: hit.object,
                targetFigure: hb.figure,
                point: hit.point,
                normal: hit.normal,
                weapon: p.weapon,
                isLocalAuthoritative: p.isLocalAuthoritative,
              });
            }
          } else {
            // 1反射以上＝ダメージ発生！ペイントボールが弾けて鮮やかなペンキしぶきが飛び散る！
            let dmg = Math.round(p.weapon.baseDamage * style.dmgMult);
            if (hb.zone === 'head') {
              dmg = Math.round(dmg * p.weapon.headMult);
            }
            if (p.weapon.instantKillBounce !== null && p.bounces >= p.weapon.instantKillBounce) {
              dmg = 999;
            }

            sound.playPaintSplat(distToListener);
            this.spawnPaintSplash(hit.point, hit.normal, style.color, 18, 6.8);
            this.spawnBounceRing(hit.point, hit.normal, style.color, 3.4);

            // 権威ヒット（自分が敵にダメージを与えた、またはNPC戦で自分がダメージを受けた）時に当たった場所をペイント！
            if (p.isLocalAuthoritative && hb.figure) {
              hb.figure.applyPaintSplat({
                hitMesh: hit.object,
                point: hit.point,
                normal: hit.normal,
                colorHex: style.color,
              });
            }

            if (onHit) {
              onHit({
                ownerId: p.ownerId,
                targetOwnerId: hb.ownerId,
                zone: hb.zone,
                bounces: p.bounces,
                damage: dmg,
                paintColor: style.color,
                hitObject: hit.object,
                targetFigure: hb.figure,
                point: hit.point,
                normal: hit.normal,
                weapon: p.weapon,
                isLocalAuthoritative: p.isLocalAuthoritative,
              });
            }
          }
          alive = false;
          break;
        }

        // アリーナの壁・積み木・鏡へのヒット
        if (p.bounces >= p.weapon.maxBounces) {
          this.spawnPaintSplash(hit.point, hit.normal, getBounceStyle(p.bounces).color, 7, 4.0);
          alive = false;
          break;
        }

        // 反射！回数アップ・弾速アップ・ペイントボール色変化・跳弾音ピッチアップ
        p.bounces += 1;
        const newStyle = getBounceStyle(p.bounces);
        p.speed = p.weapon.projectileSpeed * newStyle.speedMult;
        p.mat.color.setHex(newStyle.color);
        p.mat.emissive.setHex(newStyle.emissive);

        sound.playBounce(p.bounces, distToListener);
        this.spawnBounceRing(hit.point, hit.normal, newStyle.color, 2.8 + p.bounces * 0.4);
        this.spawnPaintSplash(hit.point, hit.normal, newStyle.color, 6, 4.4);

        p.dir.reflect(hit.normal).normalize();
        p.pos.copy(hit.point).addScaledVector(hit.normal, 0.03);
        remaining = Math.max(0, remaining - hit.distance);
      }

      if (!alive) {
        this._removeProjectile(i);
      } else {
        p.mesh.position.copy(p.pos);
        p.mesh.quaternion.setFromUnitVectors(this._yAxis, p.dir);
      }
    }

    // トレイルフェード
    for (let i = this.trails.length - 1; i >= 0; i--) {
      const t = this.trails[i];
      t.life -= dt;
      if (t.life <= 0) {
        this.scene.remove(t.mesh);
        t.geo.dispose();
        t.mat.dispose();
        this.trails.splice(i, 1);
      } else {
        t.mat.opacity = (t.life / t.maxLife) * 0.85;
      }
    }

    // ペンキ液滴パーティクル更新
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.scene.remove(pt.mesh);
        pt.mat.dispose();
        this.particles.splice(i, 1);
      } else {
        pt.vel.y -= pt.gravity * dt;
        pt.mesh.position.addScaledVector(pt.vel, dt);
        pt.mat.opacity = pt.life / pt.maxLife;
      }
    }

    // リングエフェクト更新
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.scene.remove(r.mesh);
        r.mat.dispose();
        this.rings.splice(i, 1);
      } else {
        const prog = 1 - r.life / r.maxLife;
        r.mesh.scale.setScalar(1 + prog * r.maxScale);
        r.mat.opacity = (1 - prog) * 0.85;
      }
    }
  }

  _removeProjectile(idx) {
    const p = this.projectiles[idx];
    this.scene.remove(p.mesh);
    p.mat.dispose();
    this.projectiles.splice(idx, 1);
  }

  clearAll() {
    while (this.projectiles.length > 0) this._removeProjectile(this.projectiles.length - 1);
  }
}
