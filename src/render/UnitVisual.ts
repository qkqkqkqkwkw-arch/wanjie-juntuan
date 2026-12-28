import * as THREE from 'three';
import { UnitInstance } from '../core/types';
import { InstantiatedModel, ModelRegistry } from './ModelRegistry';

const SHARED_RING_GEO = new THREE.PlaneGeometry(1.52, 1.52);
SHARED_RING_GEO.rotateX(-Math.PI / 2);

const SHARED_AURA_GEO = new THREE.RingGeometry(0.75, 0.88, 28);
SHARED_AURA_GEO.rotateX(-Math.PI / 2);

const SHARED_HP_BG_GEO = new THREE.PlaneGeometry(1.15, 0.14);
const SHARED_HP_FG_GEO = new THREE.PlaneGeometry(1.08, 0.09);
const SHARED_HP_BG_MAT = new THREE.MeshBasicMaterial({ color: 0x090d16, transparent: true, opacity: 0.78, depthTest: false });
const SHARED_SHIELD_GEO = new THREE.TorusGeometry(0.72, 0.045, 8, 28);
SHARED_SHIELD_GEO.rotateX(Math.PI / 2);
const SHARED_SHADOW_GEO = new THREE.PlaneGeometry(1.48, 1.48);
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
  grad.addColorStop(0.55, 'rgba(6, 10, 18, 0.22)');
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

let cachedSoftRingTex: THREE.CanvasTexture | null = null;
function getSoftRingTex(): THREE.CanvasTexture {
  if (cachedSoftRingTex) return cachedSoftRingTex;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 24, 64, 64, 60);
  grad.addColorStop(0, 'rgba(255,255,255,0)');
  grad.addColorStop(0.56, 'rgba(255,255,255,0.28)');
  grad.addColorStop(0.76, 'rgba(255,255,255,0.82)');
  grad.addColorStop(0.88, 'rgba(255,255,255,0.22)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  cachedSoftRingTex = new THREE.CanvasTexture(c);
  return cachedSoftRingTex;
}

function shortestAngleDiff(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

const LUNGE_DUR = 0.34;
const RECOIL_DUR = 0.22;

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
  private teamRingMat: THREE.MeshBasicMaterial;
  private isMajorUnit: boolean;
  private lastWasReady: boolean;
  private lungeTimer = 0;
  private recoilTimer = 0;
  private lastHitFlash = 0;
  private smoothYaw: number;
  private prevX: number;
  private prevZ: number;
  private lastChargeFlag = false;

  constructor(unit: UnitInstance, registry: ModelRegistry, castShadow: boolean) {
    this.uid = unit.uid;
    this.modelId = unit.modelId;
    this.accentColor = unit.accentColor;
    this.isMajorUnit = unit.isBoss || unit.isMythic;
    this.smoothYaw = unit.facing >= 0 ? Math.PI / 2 : -Math.PI / 2;
    this.prevX = unit.x;
    this.prevZ = unit.z;

    this.root = new THREE.Group();
    this.modelWrap = new THREE.Group();
    this.modelWrap.rotation.order = 'YXZ';
    this.modelWrap.rotation.y = this.smoothYaw;
    this.root.add(this.modelWrap);

    this.lastWasReady = registry.isReady(unit.modelId);
    this.model = registry.instantiate(unit.modelId, unit.accentColor, castShadow);
    this.modelWrap.add(this.model.root);
    this.captureEmissives();

    // Soft Gaussian contact shadow anchors units visually on all quality tiers
    this.contactShadow = new THREE.Mesh(SHARED_SHADOW_GEO, getContactShadowMat());
    this.contactShadow.position.y = 0.025;
    const isAir = unit.y > 0.2;
    this.contactShadow.scale.setScalar(Math.max(0.88, unit.scale * (isAir ? 1.15 : 1.02)));
    this.root.add(this.contactShadow);

    // Crisp rotating energy halo ring around torso whenever unit has an active shield
    const shieldMat = new THREE.MeshBasicMaterial({
      color: unit.team === 'ally' ? 0x38bdf8 : 0xfb923c,
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });
    this.shieldBubble = new THREE.Mesh(SHARED_SHIELD_GEO, shieldMat);
    this.shieldBubble.visible = false;
    this.root.add(this.shieldBubble);

    // Soft diffused radial faction glow (subtle in Epic mode so units blend organically into highland earth)
    const ringColor = unit.team === 'ally' ? (unit.isMythic ? 0xfbbf24 : 0x38bdf8) : (unit.isBoss ? 0xff4500 : 0xef4444);
    this.teamRingMat = new THREE.MeshBasicMaterial({
      map: getSoftRingTex(),
      color: ringColor,
      transparent: true,
      opacity: this.isMajorUnit ? 0.56 : 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.teamRing = new THREE.Mesh(SHARED_RING_GEO, this.teamRingMat);
    this.teamRing.position.y = 0.036;
    this.teamRing.scale.setScalar(Math.max(0.85, unit.scale * 0.92));
    this.root.add(this.teamRing);

    if (unit.isElite || unit.isMythic || unit.isBoss) {
      const auraMat = new THREE.MeshBasicMaterial({
        color: unit.isMythic ? 0xfde047 : unit.isBoss ? 0xf97316 : 0xfbbf24,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      this.eliteHalo = new THREE.Mesh(SHARED_AURA_GEO, auraMat);
      this.eliteHalo.position.y = 0.055;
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

  public update(
    unit: UnitInstance,
    registry: ModelRegistry,
    castShadow: boolean,
    cameraQuat: THREE.Quaternion,
    dt: number,
    elapsed: number,
    targetPos?: { x: number; z: number } | null,
    isEpicTheme = true,
  ): void {
    this.swapIfReady(registry, castShadow);

    this.root.position.set(unit.x, 0, unit.z);

    // Subtle diffused ground glow in Epic mode; crisper tech ring in Sci-Fi mode
    const desiredRingOp = this.isMajorUnit
      ? (isEpicTheme ? 0.52 : 0.78)
      : (isEpicTheme ? 0.34 : 0.62);
    if (this.teamRingMat.opacity !== desiredRingOp) {
      this.teamRingMat.opacity = desiredRingOp;
    }

    // Smooth 2D yaw turning toward target or actual movement vector (zero instant ±90° snapping!)
    const dispX = unit.x - this.prevX;
    const dispZ = unit.z - this.prevZ;
    this.prevX = unit.x;
    this.prevZ = unit.z;

    let desiredYaw = unit.facing >= 0 ? Math.PI / 2 : -Math.PI / 2;
    if (!unit.dead) {
      if (targetPos && Math.hypot(targetPos.x - unit.x, targetPos.z - unit.z) > 0.25) {
        desiredYaw = Math.atan2(targetPos.x - unit.x, targetPos.z - unit.z);
      } else if (Math.hypot(dispX, dispZ) > 0.015) {
        desiredYaw = Math.atan2(dispX, dispZ);
      }
      const alpha = dt > 0 ? Math.min(1, dt * 10) : 1;
      this.smoothYaw += shortestAngleDiff(this.smoothYaw, desiredYaw) * alpha;
    }
    this.modelWrap.rotation.y = this.smoothYaw;

    // Trigger clip transitions & re-trigger attack clip on every consecutive attackSeq
    const desired = unit.dead ? 'death' : unit.animState;
    const forceAttackReplay = !unit.dead && unit.attackSeq !== this.lastAttackSeq;
    const chargeChanged = unit.isCharging !== this.lastChargeFlag;
    this.lastChargeFlag = unit.isCharging;

    if (forceAttackReplay) {
      this.lastAttackSeq = unit.attackSeq;
      this.currentAnim = 'attack';
      this.lungeTimer = LUNGE_DUR;
      this.playAnim('attack', true, unit.y > 0.2, unit.isCharging);
    } else if (desired !== this.currentAnim) {
      this.currentAnim = desired;
      this.playAnim(desired, false, unit.y > 0.2 && desired === 'move', unit.isCharging);
    } else if (chargeChanged && this.currentAnim === 'move') {
      const moveActions = this.model.clips['move'];
      if (moveActions) {
        for (const a of moveActions) {
          a.timeScale = unit.isCharging ? 1.45 : unit.y > 0.2 ? 1.25 : 1.0;
        }
      }
    }

    // Trigger recoil hop on fresh hit flash
    if (!unit.dead && unit.hitFlashTimer > this.lastHitFlash + 0.03) {
      this.recoilTimer = RECOIL_DUR;
    }
    this.lastHitFlash = unit.hitFlashTimer;
    if (this.lungeTimer > 0) this.lungeTimer = Math.max(0, this.lungeTimer - dt);
    if (this.recoilTimer > 0) this.recoilTimer = Math.max(0, this.recoilTimer - dt);

    // Gentle living breathing & hover bob
    const isAir = unit.y > 0.2;
    const flyBob = isAir ? Math.sin(elapsed * 3.8 + unit.uid * 1.1) * 0.20 : 0;
    const breathScale = !unit.dead ? 1 + Math.sin(elapsed * 2.6 + unit.uid * 1.3) * 0.018 : 1;

    // Hero-scale readability matching the oblique 42° warfield camera
    const relScale = unit.isElite
      ? 1.52
      : unit.isBoss
        ? 1.46
        : unit.isMythic
          ? 1.42
          : Math.max(1.02, Math.min(1.36, unit.scale * 1.12));

    // Nonlinear 3-phase attack choreography: windup coil (0..0.28) -> explosive lunge (0.28..0.55) -> recovery (0.55..1.0)
    let lungeFwd = 0;
    let lungePitch = 0;
    let lungeStretch = 0;
    if (this.lungeTimer > 0 && !unit.dead) {
      const p = 1 - this.lungeTimer / LUNGE_DUR;
      if (p < 0.28) {
        const w = Math.sin((p / 0.28) * Math.PI * 0.5);
        lungeFwd = -0.18 * w;
        lungePitch = -0.14 * w;
        lungeStretch = -0.05 * w;
      } else if (p < 0.55) {
        const s = (p - 0.28) / 0.27;
        const whip = 1 - Math.pow(1 - s, 3);
        lungeFwd = -0.18 + whip * 0.70;
        lungePitch = -0.14 + whip * 0.42;
        lungeStretch = -0.05 + whip * 0.13;
      } else {
        const r = (p - 0.55) / 0.45;
        const ease = 1 - Math.pow(r, 2);
        lungeFwd = 0.52 * ease;
        lungePitch = 0.28 * ease;
        lungeStretch = 0.08 * ease;
      }
    }

    const recoilP = this.recoilTimer > 0 && !unit.dead ? this.recoilTimer / RECOIL_DUR : 0;
    const recoilArc = Math.sin(recoilP * Math.PI);

    // Move along local +Z heading so lunge always strikes directly toward the turned target
    let xOff = Math.sin(this.smoothYaw) * (lungeFwd - recoilP * 0.28);
    let zOff = Math.cos(this.smoothYaw) * (lungeFwd - recoilP * 0.28);
    let yOff = unit.y + flyBob + recoilArc * 0.18;
    let pitchX = lungePitch - recoilP * 0.20 + (unit.isCharging && !unit.dead ? 0.11 : 0);

    const sxz = (1 - lungeStretch * 0.4 + recoilP * 0.12) * (1 / Math.sqrt(breathScale));
    const sy = (1 + lungeStretch + -recoilP * 0.14) * breathScale;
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
      xOff = -Math.sin(this.smoothYaw) * tumble * 0.48;
      zOff = -Math.cos(this.smoothYaw) * tumble * 0.48;
      pitchX = -tumble * 1.1;
      if (unit.deathTimer < 0.38) {
        yOff += Math.sin(tumble * Math.PI) * 0.25;
      } else if (unit.deathTimer > 3.2) {
        yOff -= (unit.deathTimer - 3.2) * 1.4;
      }
    }

    this.modelWrap.position.set(xOff, yOff, zOff);
    this.modelWrap.rotation.x = pitchX;
  }

  private playAnim(slot: string, forceReset = false, fastFly = false, isCharging = false): void {
    const actions = this.model.clips[slot] ?? (slot === 'move' ? this.model.clips['idle'] : undefined);
    if (!actions || actions.length === 0) return;
    for (const [k, list] of Object.entries(this.model.clips)) {
      if (k === slot) continue;
      for (const a of list) {
        if (!actions.includes(a)) a.fadeOut(0.14);
      }
    }
    const speed = isCharging && slot === 'move' ? 1.45 : fastFly ? 1.25 : 1.0;
    for (const a of actions) {
      a.timeScale = speed;
      if (forceReset) {
        a.reset().fadeIn(0.08).play();
      } else {
        a.reset().fadeIn(0.14).play();
      }
    }
  }

  private disposeModel(): void {
    for (const mixer of this.model.mixers) mixer.stopAllAction();
    for (const m of this.model.materials) m.dispose();
  }

  public dispose(): void {
    this.disposeModel();
    this.teamRingMat.dispose();
    (this.shieldBubble.material as THREE.Material).dispose();
    if (this.eliteHalo) (this.eliteHalo.material as THREE.Material).dispose();
    this.hpFgMat.dispose();
  }
}
