import * as THREE from 'three';
import { UnitInstance } from '../core/types';
import { InstantiatedModel, ModelRegistry } from './ModelRegistry';

const SHARED_RING_GEO = new THREE.RingGeometry(0.46, 0.62, 24);
SHARED_RING_GEO.rotateX(-Math.PI / 2);

const SHARED_AURA_GEO = new THREE.RingGeometry(0.75, 0.88, 28);
SHARED_AURA_GEO.rotateX(-Math.PI / 2);

const SHARED_HP_BG_GEO = new THREE.PlaneGeometry(1.15, 0.14);
const SHARED_HP_FG_GEO = new THREE.PlaneGeometry(1.08, 0.09);
const SHARED_HP_BG_MAT = new THREE.MeshBasicMaterial({ color: 0x090d16, transparent: true, opacity: 0.78, depthTest: false });
const SHARED_SHIELD_GEO = new THREE.TorusGeometry(0.72, 0.045, 8, 28);
SHARED_SHIELD_GEO.rotateX(Math.PI / 2);
const SHARED_SHADOW_GEO = new THREE.CircleGeometry(0.62, 16);
SHARED_SHADOW_GEO.rotateX(-Math.PI / 2);

let cachedShadowMat: THREE.MeshBasicMaterial | null = null;
function getContactShadowMat(): THREE.MeshBasicMaterial {
  if (cachedShadowMat) return cachedShadowMat;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(6, 10, 18, 0.56)');
  grad.addColorStop(0.55, 'rgba(6, 10, 18, 0.24)');
  grad.addColorStop(1, 'rgba(6, 10, 18, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  cachedShadowMat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: true,
    depthWrite: false,
  });
  return cachedShadowMat;
}

export class UnitVisual {
  public uid: number;
  public root: THREE.Group;
  private modelWrap: THREE.Group;
  private model: InstantiatedModel;
  private modelId: string;
  private accentColor: string;
  private currentAnim: string = 'move';
  private lastAttackSeq = 0;
  private baseEmissives: THREE.Color[] = [];
  private baseEmissiveIntensities: number[] = [];
  private shieldBubble: THREE.Mesh;
  private contactShadow: THREE.Mesh;
  private hpBg: THREE.Mesh;
  private hpFg: THREE.Mesh;
  private hpFgMat: THREE.MeshBasicMaterial;
  private hpBarGroup: THREE.Group;
  private eliteHalo: THREE.Mesh | null = null;
  private teamRing: THREE.Mesh;
  private lastWasReady: boolean;
  private lungeTimer = 0;
  private recoilTimer = 0;
  private lastHitFlash = 0;

  constructor(unit: UnitInstance, registry: ModelRegistry, castShadow: boolean) {
    this.uid = unit.uid;
    this.modelId = unit.modelId;
    this.accentColor = unit.accentColor;
    this.root = new THREE.Group();
    this.modelWrap = new THREE.Group();
    this.modelWrap.rotation.order = 'YXZ';
    this.root.add(this.modelWrap);

    this.lastWasReady = registry.isReady(unit.modelId);
    this.model = registry.instantiate(unit.modelId, unit.accentColor, castShadow);
    this.modelWrap.add(this.model.root);
    this.captureEmissives();

    // Soft radial contact shadow anchors units visually on all quality tiers (including low/no-shadowMap)
    this.contactShadow = new THREE.Mesh(SHARED_SHADOW_GEO, getContactShadowMat());
    this.contactShadow.position.y = 0.025;
    const isAir = unit.y > 0.2;
    this.contactShadow.scale.setScalar(Math.max(0.85, unit.scale * (isAir ? 1.15 : 0.98)));
    this.root.add(this.contactShadow);

    // Crisp rotating energy halo ring around torso whenever unit has an active shield (never blocks model silhouette!)
    const shieldMat = new THREE.MeshBasicMaterial({
      color: unit.team === 'ally' ? 0x38bdf8 : 0xfb923c,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.shieldBubble = new THREE.Mesh(SHARED_SHIELD_GEO, shieldMat);
    this.shieldBubble.visible = false;
    this.root.add(this.shieldBubble);

    // Faction ground ring (clear blue ally vs crimson enemy readability on mobile)
    const ringColor = unit.team === 'ally' ? (unit.isMythic ? 0xfbbf24 : 0x38bdf8) : (unit.isBoss ? 0xff4500 : 0xef4444);
    const ringMat = new THREE.MeshBasicMaterial({
      color: ringColor,
      transparent: true,
      opacity: unit.isBoss || unit.isMythic ? 0.85 : 0.56,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.teamRing = new THREE.Mesh(SHARED_RING_GEO, ringMat);
    this.teamRing.position.y = 0.04;
    this.teamRing.scale.setScalar(Math.max(0.85, unit.scale * 0.84));
    this.root.add(this.teamRing);

    if (unit.isElite || unit.isMythic || unit.isBoss) {
      const auraMat = new THREE.MeshBasicMaterial({
        color: unit.isMythic ? 0xfde047 : unit.isBoss ? 0xf97316 : 0xfbbf24,
        transparent: true,
        opacity: 0.6,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.eliteHalo = new THREE.Mesh(SHARED_AURA_GEO, auraMat);
      this.eliteHalo.position.y = 0.06;
      this.eliteHalo.scale.setScalar(unit.scale * 0.94);
      this.root.add(this.eliteHalo);
    }

    // Floating crisp world-space HP bar (billboarded to camera)
    this.hpBarGroup = new THREE.Group();
    this.hpBg = new THREE.Mesh(SHARED_HP_BG_GEO, SHARED_HP_BG_MAT);
    this.hpBg.renderOrder = 20;
    this.hpFgMat = new THREE.MeshBasicMaterial({
      color: unit.team === 'ally' ? (unit.isElite || unit.isMythic ? 0xfbbf24 : 0x22c55e) : 0xef4444,
      depthTest: false,
    });
    this.hpFg = new THREE.Mesh(SHARED_HP_FG_GEO, this.hpFgMat);
    this.hpFg.position.z = 0.01;
    this.hpFg.renderOrder = 21;
    this.hpBarGroup.add(this.hpBg, this.hpFg);
    this.hpBarGroup.position.y = unit.y + this.model.height * unit.scale + 0.55;
    this.root.add(this.hpBarGroup);
  }

  private captureEmissives(): void {
    this.baseEmissives = this.model.materials.map((m) => (m.emissive ? m.emissive.clone() : new THREE.Color(0)));
    this.baseEmissiveIntensities = this.model.materials.map((m) => (typeof m.emissiveIntensity === 'number' ? m.emissiveIntensity : 1.0));
  }

  private swapIfReady(registry: ModelRegistry, castShadow: boolean): void {
    if (this.lastWasReady || !registry.isReady(this.modelId)) return;
    this.lastWasReady = true;
    this.modelWrap.remove(this.model.root);
    this.disposeModel();
    this.model = registry.instantiate(this.modelId, this.accentColor, castShadow);
    this.modelWrap.add(this.model.root);
    this.captureEmissives();
  }

  public update(unit: UnitInstance, registry: ModelRegistry, castShadow: boolean, cameraQuat: THREE.Quaternion, dt: number, elapsed: number): void {
    this.swapIfReady(registry, castShadow);

    this.root.position.set(unit.x, 0, unit.z);
    // Rotate via Y-axis ONLY (never negative scale which flips normals/skinning!)
    const targetYaw = unit.facing >= 0 ? Math.PI / 2 : -Math.PI / 2;
    this.modelWrap.rotation.y = targetYaw;

    // Trigger clip transitions & re-trigger attack clip on every consecutive attackSeq
    const desired = unit.dead ? 'death' : unit.animState;
    const forceAttackReplay = !unit.dead && unit.attackSeq !== this.lastAttackSeq;
    if (forceAttackReplay) {
      this.lastAttackSeq = unit.attackSeq;
      this.currentAnim = 'attack';
      this.lungeTimer = 0.22;
      this.playAnim('attack', true);
    } else if (desired !== this.currentAnim) {
      this.currentAnim = desired;
      this.playAnim(desired, false, unit.y > 0.2 && desired === 'move');
    }

    // Trigger recoil hop on fresh hit flash
    if (!unit.dead && unit.hitFlashTimer > this.lastHitFlash + 0.03) {
      this.recoilTimer = 0.18;
    }
    this.lastHitFlash = unit.hitFlashTimer;
    if (this.lungeTimer > 0) this.lungeTimer = Math.max(0, this.lungeTimer - dt);
    if (this.recoilTimer > 0) this.recoilTimer = Math.max(0, this.recoilTimer - dt);

    // Gentle hover bob for airborne dragons / wasps / bats
    const flyBob = unit.y > 0.2 ? Math.sin(elapsed * 3.8 + unit.uid * 1.1) * 0.18 : 0;

    // Hero-scale readability matching the closer low-angle camera
    const relScale = unit.isElite
      ? 1.52
      : unit.isBoss
        ? 1.46
        : unit.isMythic
          ? 1.42
          : Math.max(1.02, Math.min(1.36, unit.scale * 1.12));

    const lungeP = this.lungeTimer > 0 && !unit.dead ? Math.sin((this.lungeTimer / 0.22) * Math.PI) : 0;
    const recoilP = this.recoilTimer > 0 && !unit.dead ? this.recoilTimer / 0.18 : 0;
    const recoilArc = Math.sin(recoilP * Math.PI);

    let xOff = unit.facing * lungeP * 0.42 - unit.facing * recoilP * 0.30;
    let yOff = unit.y + flyBob + recoilArc * 0.22;
    let pitchX = lungeP * 0.24 - recoilP * 0.22; // local +Z is forward after Y=±PI/2

    const sxz = 1 - lungeP * 0.04 + recoilP * 0.16;
    const sy = 1 + lungeP * 0.06 - recoilP * 0.18;
    this.modelWrap.scale.set(relScale * sxz, relScale * sy, relScale * sxz);

    // Shield energy halo ring around torso
    const hasShield = !unit.dead && unit.buffs.shield > 0;
    this.shieldBubble.visible = hasShield;
    if (hasShield) {
      this.shieldBubble.position.y = unit.y + flyBob + this.model.height * relScale * 0.44 + Math.sin(elapsed * 3.2 + unit.uid) * 0.08;
      this.shieldBubble.scale.setScalar(Math.max(0.82, relScale * 0.88));
      this.shieldBubble.rotation.z += dt * 1.4;
    }

    for (const mixer of this.model.mixers) {
      mixer.update(dt);
    }

    // Status-driven emissive feedback: hit flash > undying gold > burn orange > frost ice-blue > base HDR
    const flash = unit.hitFlashTimer > 0 && !unit.dead;
    const isUndying = !unit.dead && unit.buffs.undyingTimer > 0;
    const isBurn = !unit.dead && unit.buffs.burnTimer > 0;
    const isSlow = !unit.dead && unit.buffs.slowTimer > 0;
    for (let i = 0; i < this.model.materials.length; i++) {
      const m = this.model.materials[i];
      if (!m.emissive) continue;
      if (flash) {
        m.emissive.setHex(0xffffff);
        m.emissiveIntensity = 1.65;
      } else if (isUndying) {
        m.emissive.setHex(0xfde047);
        m.emissiveIntensity = 1.2 + Math.sin(elapsed * 22) * 0.45;
      } else if (isBurn) {
        m.emissive.setHex(0xf97316);
        m.emissiveIntensity = 0.85;
      } else if (isSlow) {
        m.emissive.setHex(0x38bdf8);
        m.emissiveIntensity = 0.85;
      } else {
        m.emissive.copy(this.baseEmissives[i]);
        m.emissiveIntensity = this.baseEmissiveIntensities[i] ?? 1.0;
      }
    }

    if (this.eliteHalo) {
      this.eliteHalo.rotation.z += dt * 1.8;
    }

    // HP bar visibility: ONLY Titans / Dragons / Mechs / Bosses keep ultra-sleek thin bar
    const hpRatio = Math.max(0, Math.min(1, unit.hp / Math.max(1, unit.maxHp)));
    const showHp = !unit.dead && (unit.isBoss || unit.isMythic || unit.scale >= 1.3 || hpRatio < 0.99);
    this.hpBarGroup.visible = showHp;
    if (showHp) {
      this.hpBarGroup.position.y = unit.y + flyBob + this.model.height * relScale + 0.55;
      this.hpBarGroup.scale.set(1.15, 0.72, 1);
      this.hpBarGroup.quaternion.copy(cameraQuat);
      this.hpFg.scale.x = Math.max(0.01, hpRatio);
      this.hpFg.position.x = -0.54 * (1 - hpRatio);
    }

    // Death knockback tumble + stay fallen then gently sink
    if (unit.dead) {
      this.teamRing.visible = false;
      this.shieldBubble.visible = false;
      this.contactShadow.visible = false;
      if (this.eliteHalo) this.eliteHalo.visible = false;
      const tumble = Math.min(1, unit.deathTimer / 0.38);
      xOff = -unit.facing * tumble * 0.48;
      pitchX = -tumble * 1.1;
      if (unit.deathTimer < 0.38) {
        yOff += Math.sin(tumble * Math.PI) * 0.25;
      } else if (unit.deathTimer > 3.2) {
        yOff -= (unit.deathTimer - 3.2) * 1.4;
      }
    }

    this.modelWrap.position.set(xOff, yOff, 0);
    this.modelWrap.rotation.x = pitchX;
  }

  private playAnim(slot: string, forceReset = false, fastFly = false): void {
    const actions = this.model.clips[slot] ?? (slot === 'move' ? this.model.clips['idle'] : undefined);
    if (!actions || actions.length === 0) return;
    for (const [k, list] of Object.entries(this.model.clips)) {
      if (k === slot) continue;
      for (const a of list) {
        if (!actions.includes(a)) a.fadeOut(0.12);
      }
    }
    for (const a of actions) {
      a.timeScale = fastFly ? 1.35 : 1.0;
      if (forceReset) {
        a.reset().fadeIn(0.08).play();
      } else {
        a.reset().fadeIn(0.12).play();
      }
    }
  }

  private disposeModel(): void {
    for (const mixer of this.model.mixers) mixer.stopAllAction();
    for (const m of this.model.materials) m.dispose();
  }

  public dispose(): void {
    this.disposeModel();
    (this.teamRing.material as THREE.Material).dispose();
    (this.shieldBubble.material as THREE.Material).dispose();
    if (this.eliteHalo) (this.eliteHalo.material as THREE.Material).dispose();
    this.hpFgMat.dispose();
  }
}
