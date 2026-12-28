import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { UnitDefinition, UnitInstance } from '../core/types';

export const SKINNED_TITAN_MODELS = new Set([
  'war_bull',
  'demon_bull',
  'behemoth',
  'triceratops',
  'mech_holy',
  'mech_astral',
  'mech_lich',
  'holy_dragon',
  'abyss_dragon',
  'calamity_dragon',
  'spider',
]);

export function isInstancedLegionUnit(modelId: string): boolean {
  return !SKINNED_TITAN_MODELS.has(modelId);
}

const MAX_INST = 400;

function normGeo(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (g.hasAttribute('uv')) g.deleteAttribute('uv');
  if (!g.hasAttribute('normal')) g.computeVertexNormals();
  return g;
}

function safeMerge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normed = parts.map(normGeo);
  const merged = mergeGeometries(normed, false);
  for (const p of normed) p.dispose();
  if (!merged) {
    throw new Error('mergeGeometries failed in LegionInstancedRenderer');
  }
  return merged;
}

function boxAt(w: number, h: number, d: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  if (x || y || z) g.translate(x, y, z);
  return g;
}

function cylAt(rt: number, rb: number, h: number, seg: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg);
  if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  if (x || y || z) g.translate(x, y, z);
  return g;
}

function coneAt(r: number, h: number, seg: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(r, h, seg);
  if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  if (x || y || z) g.translate(x, y, z);
  return g;
}

interface Palette {
  armor: number;
  trim: number;
  plume: number;
  cape: number;
  weapon: number;
  shield: number;
  mount: number;
  banner: number;
}

function getPalette(defId: string, modelId: string, team: 'ally' | 'enemy'): Palette {
  const isAlly = team === 'ally';
  if (defId === 'iron_infantry' || modelId === 'iron_infantry') {
    return isAlly
      ? { armor: 0x6b88ab, trim: 0xd4a942, plume: 0x2563eb, cape: 0x1d4ed8, weapon: 0xe2e8f0, shield: 0x1e40af, mount: 0x64748b, banner: 0x2563eb }
      : { armor: 0x475569, trim: 0x991b1b, plume: 0xdc2626, cape: 0x7f1d1d, weapon: 0x94a3b8, shield: 0x450a0a, mount: 0x334155, banner: 0x991b1b };
  }
  if (defId === 'longbow_ranger' || modelId === 'ranger') {
    return isAlly
      ? { armor: 0x1e6b5e, trim: 0xd1b36b, plume: 0x14b8a6, cape: 0x0f766e, weapon: 0x92643a, shield: 0x0f766e, mount: 0x64748b, banner: 0x0d9488 }
      : { armor: 0x4c1d4b, trim: 0x9d174d, plume: 0xec4899, cape: 0x581c87, weapon: 0x6b21a8, shield: 0x581c87, mount: 0x334155, banner: 0x9d174d };
  }
  if (defId === 'paladin' || modelId === 'paladin') {
    return isAlly
      ? { armor: 0xcbd5e1, trim: 0xeab308, plume: 0xfacc15, cape: 0x1e3a8a, weapon: 0xf8fafc, shield: 0xfbbf24, mount: 0xe2e8f0, banner: 0xeab308 }
      : { armor: 0x3f3f46, trim: 0xb91c1c, plume: 0xef4444, cape: 0x450a0a, weapon: 0xcbd5e1, shield: 0x7f1d1d, mount: 0x27272a, banner: 0xb91c1c };
  }
  if (defId === 'royal_cavalry' || modelId === 'royal_cavalry') {
    return isAlly
      ? { armor: 0xcbd5e1, trim: 0xf59e0b, plume: 0x38bdf8, cape: 0x1e3a8a, weapon: 0xe2e8f0, shield: 0x1d4ed8, mount: 0x7c4d2b, banner: 0x2563eb }
      : { armor: 0x3b3545, trim: 0xdc2626, plume: 0xf43f5e, cape: 0x7f1d1d, weapon: 0x94a3b8, shield: 0x7f1d1d, mount: 0x3c2924, banner: 0xb91c1c };
  }
  if (defId === 'hell_knight' || modelId === 'hell_knight' || defId === 'hell_charger' || modelId === 'hell_charger') {
    return isAlly
      ? { armor: 0x2d2438, trim: 0xf97316, plume: 0xfb923c, cape: 0x7c2d12, weapon: 0xfdba74, shield: 0x9a3412, mount: 0x241d29, banner: 0xea580c }
      : { armor: 0x231829, trim: 0xe11d48, plume: 0xf43f5e, cape: 0x881337, weapon: 0xfb7185, shield: 0x4c0519, mount: 0x1d1421, banner: 0xbe123c };
  }
  if (defId === 'wolf_rider' || modelId === 'wolf_rider') {
    return isAlly
      ? { armor: 0x78553a, trim: 0xf59e0b, plume: 0xea580c, cape: 0x9a3412, weapon: 0xcbd5e1, shield: 0x7c2d12, mount: 0x6b7280, banner: 0xea580c }
      : { armor: 0x573b33, trim: 0xdc2626, plume: 0xef4444, cape: 0x7f1d1d, weapon: 0x94a3b8, shield: 0x450a0a, mount: 0x4b5563, banner: 0x991b1b };
  }
  if (defId === 'berserker_orc' || modelId === 'barbarian') {
    return isAlly
      ? { armor: 0x8a523c, trim: 0xd97706, plume: 0xef4444, cape: 0x7f1d1d, weapon: 0xcbd5e1, shield: 0x92400e, mount: 0x6b5344, banner: 0xd97706 }
      : { armor: 0x5c362e, trim: 0xb91c1c, plume: 0xf97316, cape: 0x450a0a, weapon: 0x94a3b8, shield: 0x450a0a, mount: 0x4a3731, banner: 0xb91c1c };
  }
  if (defId === 'archmage' || modelId === 'archmage') {
    return isAlly
      ? { armor: 0x2563eb, trim: 0x38bdf8, plume: 0x7dd3fc, cape: 0x1e40af, weapon: 0x38bdf8, shield: 0x1e3a8a, mount: 0x64748b, banner: 0x0284c7 }
      : { armor: 0x3730a3, trim: 0xc084fc, plume: 0xa855f7, cape: 0x4c1d95, weapon: 0xa855f7, shield: 0x3b0764, mount: 0x334155, banner: 0x7e22ce };
  }
  if (defId === 'necromancer' || modelId === 'necromancer') {
    return isAlly
      ? { armor: 0x4c1d95, trim: 0xc084fc, plume: 0xe879f9, cape: 0x3b0764, weapon: 0xd8b4fe, shield: 0x581c87, mount: 0x334155, banner: 0x9333ea }
      : { armor: 0x2e1065, trim: 0xe879f9, plume: 0xf0abfc, cape: 0x1e1b4b, weapon: 0xe879f9, shield: 0x3b0764, mount: 0x1e1b4b, banner: 0x7e22ce };
  }
  if (defId === 'skeleton_archer' || modelId === 'skeleton_archer') {
    return isAlly
      ? { armor: 0x7c8a9e, trim: 0x38bdf8, plume: 0x60a5fa, cape: 0x334155, weapon: 0x94a3b8, shield: 0x334155, mount: 0x475569, banner: 0x3b82f6 }
      : { armor: 0x9aa2b0, trim: 0xa855f7, plume: 0x9333ea, cape: 0x3b0764, weapon: 0x64748b, shield: 0x3b0764, mount: 0x334155, banner: 0x7e22ce };
  }
  // Skeleton guard / minion / default
  return isAlly
    ? { armor: 0x8da0b8, trim: 0x38bdf8, plume: 0x0ea5e9, cape: 0x1e3a8a, weapon: 0xe2e8f0, shield: 0x0369a1, mount: 0x475569, banner: 0x0284c7 }
    : { armor: 0x9c98a6, trim: 0x7e22ce, plume: 0x9333ea, cape: 0x3f1d45, weapon: 0x94a3b8, shield: 0x3b1f47, mount: 0x334155, banner: 0x7e22ce };
}

type WeaponKind = 'sword' | 'halberd' | 'axe' | 'dualaxe' | 'lance' | 'bow' | 'staff';

function classifyUnitVisual(defId: string, modelId: string): { weapon: WeaponKind; hasShield: boolean; hasCape: boolean; mount: 'none' | 'horse' | 'wolf' } {
  if (defId === 'royal_cavalry' || modelId === 'royal_cavalry') return { weapon: 'lance', hasShield: true, hasCape: true, mount: 'horse' };
  if (defId === 'hell_knight' || modelId === 'hell_knight' || defId === 'hell_charger' || modelId === 'hell_charger') return { weapon: 'lance', hasShield: true, hasCape: true, mount: 'horse' };
  if (defId === 'wolf_rider' || modelId === 'wolf_rider') return { weapon: 'axe', hasShield: false, hasCape: true, mount: 'wolf' };
  if (defId === 'paladin' || modelId === 'paladin') return { weapon: 'halberd', hasShield: false, hasCape: true, mount: 'none' };
  if (defId === 'berserker_orc' || modelId === 'barbarian') return { weapon: 'dualaxe', hasShield: false, hasCape: false, mount: 'none' };
  if (defId === 'longbow_ranger' || modelId === 'ranger') return { weapon: 'bow', hasShield: false, hasCape: true, mount: 'none' };
  if (defId === 'skeleton_archer' || modelId === 'skeleton_archer') return { weapon: 'bow', hasShield: false, hasCape: false, mount: 'none' };
  if (defId === 'archmage' || modelId === 'archmage' || defId === 'necromancer' || modelId === 'necromancer') return { weapon: 'staff', hasShield: false, hasCape: true, mount: 'none' };
  if (defId === 'skeleton_minion' || modelId === 'skeleton_minion') return { weapon: 'sword', hasShield: false, hasCape: false, mount: 'none' };
  return { weapon: 'sword', hasShield: true, hasCape: false, mount: 'none' };
}

function buildSculptedGeos() {
  const torso = safeMerge([
    boxAt(0.56, 0.62, 0.34, 0, 0.31, 0),          // armored cuirass
    boxAt(0.24, 0.22, 0.32, -0.34, 0.50, 0, 0, 0, 0.18), // left pauldron
    boxAt(0.24, 0.22, 0.32, 0.34, 0.50, 0, 0, 0, -0.18), // right pauldron
    boxAt(0.58, 0.18, 0.36, 0, 0.02, 0),          // waist tasset / belt
    boxAt(0.18, 0.10, 0.40, 0, 0.34, 0.04),       // chest plate crest
  ]);

  const helm = safeMerge([
    cylAt(0.19, 0.22, 0.34, 8, 0, 0.17, 0),       // greathelm barrel
    boxAt(0.26, 0.06, 0.18, 0, 0.18, 0.14),       // armored visor brim
    coneAt(0.19, 0.14, 8, 0, 0.38, 0),            // helm apex
  ]);

  // Sculpted low-profile crest plume hugging the greathelm
  const plume = safeMerge([
    boxAt(0.075, 0.16, 0.28, 0, 0.07, -0.04, 0.16, 0, 0),
    coneAt(0.065, 0.18, 6, 0, 0.05, -0.22, -1.35, 0, 0),
  ]);

  // Tapered draped mantle cloak (narrower at shoulders, gently widening near hem)
  const cape = safeMerge([
    boxAt(0.36, 0.34, 0.05, 0, -0.17, 0),
    boxAt(0.42, 0.44, 0.045, 0, -0.54, -0.02),
  ]);

  const leg = safeMerge([
    boxAt(0.19, 0.46, 0.22, 0, -0.23, 0),
    boxAt(0.21, 0.14, 0.30, 0, -0.46, 0.05),      // armored sabaton boot
  ]);

  const sword = safeMerge([
    boxAt(0.08, 0.22, 0.08, 0, 0.04, 0),          // hilt
    boxAt(0.28, 0.06, 0.10, 0, 0.16, 0),          // crossguard
    boxAt(0.09, 0.92, 0.035, 0, 0.64, 0),         // blade
    coneAt(0.055, 0.20, 4, 0, 1.18, 0, 0, Math.PI / 4, 0), // tip
  ]);

  const halberd = safeMerge([
    cylAt(0.032, 0.038, 2.35, 6, 0, 0.85, 0),     // tall pole
    boxAt(0.05, 0.36, 0.28, 0, 1.72, 0.14),       // axe blade
    coneAt(0.055, 0.46, 4, 0, 2.18, 0),           // spear spike
  ]);

  const axe = safeMerge([
    cylAt(0.036, 0.04, 1.05, 6, 0, 0.36, 0),
    boxAt(0.06, 0.34, 0.32, 0, 0.72, 0.15),
    boxAt(0.06, 0.22, 0.16, 0, 0.72, -0.09),
  ]);

  const lance = safeMerge([
    cylAt(0.025, 0.085, 2.85, 6, 0, 0, 1.15, Math.PI / 2, 0, 0), // tapered forward lance (+Z)
    cylAt(0.14, 0.11, 0.16, 8, 0, 0, -0.15, Math.PI / 2, 0, 0),  // hand vamplate guard
    boxAt(0.02, 0.24, 0.56, 0, -0.14, 1.72),                     // fluttering pennant
  ]);

  const bow = safeMerge([
    boxAt(0.055, 0.56, 0.06, 0, 0.26, 0.12, -0.35, 0, 0),
    boxAt(0.055, 0.56, 0.06, 0, -0.26, 0.12, 0.35, 0, 0),
    boxAt(0.06, 0.24, 0.07, 0, 0, 0.22),
    boxAt(0.015, 0.96, 0.015, 0, 0, -0.08),
  ]);

  const staff = safeMerge([
    cylAt(0.032, 0.038, 1.85, 6, 0, 0.72, 0),
    new THREE.OctahedronGeometry(0.16, 0).translate(0, 1.76, 0),
  ]);

  const shield = safeMerge([
    boxAt(0.46, 0.72, 0.08, 0, 0.08, 0),
    coneAt(0.24, 0.32, 4, 0, -0.40, 0, Math.PI, Math.PI / 4, 0), // tapered kite tip
    boxAt(0.10, 0.70, 0.11, 0, 0.06, 0.02),       // central steel ridge
  ]);

  const mountBody = safeMerge([
    boxAt(0.58, 0.58, 1.52, 0, 0.92, -0.04),      // barrel chest
    boxAt(0.32, 0.15, 0.52, 0, 1.24, -0.04),      // saddle cantle
    boxAt(0.14, 0.54, 0.16, 0, 0.78, -0.88, -0.38, 0, 0), // tail
  ]);

  // Contrasting draped heraldic horse barding (flank caparison + chest breastplate)
  const mountBarding = safeMerge([
    boxAt(0.66, 0.44, 0.98, 0, 0.94, -0.04),
    boxAt(0.56, 0.40, 0.24, 0, 0.90, 0.66),
    boxAt(0.54, 0.18, 0.38, 0, 1.16, -0.04),
  ]);

  const mountNeckHead = safeMerge([
    boxAt(0.28, 0.64, 0.38, 0, 1.32, 0.74, 0.45, 0, 0),   // neck
    boxAt(0.26, 0.28, 0.62, 0, 1.56, 1.02, 0.28, 0, 0),   // snout + barding
    boxAt(0.08, 0.20, 0.10, -0.09, 1.76, 0.82),           // ear L
    boxAt(0.08, 0.20, 0.10, 0.09, 1.76, 0.82),            // ear R
  ]);

  const mountLeg = safeMerge([
    boxAt(0.17, 0.46, 0.20, 0, -0.23, 0),
    boxAt(0.14, 0.36, 0.16, 0, -0.60, 0.02),
    boxAt(0.18, 0.12, 0.20, 0, -0.82, 0.03),
  ]);

  // Banner pole with gilded crossbar & spearhead finial
  const bannerPole = safeMerge([
    cylAt(0.026, 0.034, 3.65, 6, 0, 1.82, 0),
    coneAt(0.075, 0.28, 4, 0, 3.74, 0),
    boxAt(0.10, 0.05, 0.92, 0, 3.44, -0.44),
  ]);

  // Swallowtail medieval war pennant trailing cleanly behind the pole
  const bannerCloth = safeMerge([
    boxAt(0.035, 0.56, 0.82, 0, 0.28, -0.42),
    coneAt(0.14, 0.48, 4, 0, 0.40, -1.04, -Math.PI / 2, Math.PI / 4, 0),
    coneAt(0.14, 0.48, 4, 0, 0.14, -1.04, -Math.PI / 2, Math.PI / 4, 0),
  ]);

  const shadow = new THREE.CircleGeometry(0.66, 12);
  shadow.rotateX(-Math.PI / 2);

  return {
    torso, helm, plume, cape, leg,
    sword, halberd, axe, lance, bow, staff,
    shield, mountBody, mountBarding, mountNeckHead, mountLeg,
    bannerPole, bannerCloth, shadow,
  };
}

interface UnitAnimState {
  lastSeq: number;
  slashTimer: number;
  lastHitFlash: number;
  recoilTimer: number;
}

function makeInstMesh(geo: THREE.BufferGeometry, mat: THREE.Material, castShadow = false, receiveShadow = false): THREE.InstancedMesh {
  const m = new THREE.InstancedMesh(geo, mat, MAX_INST);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.frustumCulled = false;
  m.castShadow = castShadow;
  m.receiveShadow = receiveShadow;
  m.count = 0;
  m.setColorAt(0, new THREE.Color(1, 1, 1));
  return m;
}

export class LegionInstancedRenderer {
  public group = new THREE.Group();
  private geos: ReturnType<typeof buildSculptedGeos>;
  private mats: THREE.Material[] = [];

  private torsoM: THREE.InstancedMesh;
  private helmM: THREE.InstancedMesh;
  private plumeM: THREE.InstancedMesh;
  private capeM: THREE.InstancedMesh;
  private legLM: THREE.InstancedMesh;
  private legRM: THREE.InstancedMesh;
  private swordM: THREE.InstancedMesh;
  private halberdM: THREE.InstancedMesh;
  private axeM: THREE.InstancedMesh;
  private lanceM: THREE.InstancedMesh;
  private bowM: THREE.InstancedMesh;
  private staffM: THREE.InstancedMesh;
  private shieldM: THREE.InstancedMesh;
  private mountBodyM: THREE.InstancedMesh;
  private mountBardingM: THREE.InstancedMesh;
  private mountHeadM: THREE.InstancedMesh;
  private mountLegFL: THREE.InstancedMesh;
  private mountLegFR: THREE.InstancedMesh;
  private mountLegBL: THREE.InstancedMesh;
  private mountLegBR: THREE.InstancedMesh;
  private bannerPoleM: THREE.InstancedMesh;
  private bannerClothM: THREE.InstancedMesh;
  private shadowM: THREE.InstancedMesh;

  private animStates = new Map<number, UnitAnimState>();

  // Zero-allocation scratch transforms
  private rootObj = new THREE.Object3D();
  private partObj = new THREE.Object3D();
  private tmpMat = new THREE.Matrix4();
  private tmpColor = new THREE.Color();
  private flashColor = new THREE.Color(0xffffff);
  private finialColor = new THREE.Color(0xd4a942);

  constructor() {
    this.geos = buildSculptedGeos();

    const metalMat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.58, roughness: 0.36, envMapIntensity: 0.72 });
    const brightMetalMat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.72, roughness: 0.28, envMapIntensity: 0.85 });
    const clothMat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.08, roughness: 0.82, envMapIntensity: 0.28, side: THREE.DoubleSide });
    const mountMat = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.08, roughness: 0.78, envMapIntensity: 0.30 });
    const shadowMat = new THREE.MeshBasicMaterial({ color: 0x050810, transparent: true, opacity: 0.34, depthWrite: false });

    this.mats.push(metalMat, brightMetalMat, clothMat, mountMat, shadowMat);

    this.torsoM = makeInstMesh(this.geos.torso, metalMat, true, true);
    this.helmM = makeInstMesh(this.geos.helm, brightMetalMat, false, false);
    this.plumeM = makeInstMesh(this.geos.plume, clothMat, false, false);
    this.capeM = makeInstMesh(this.geos.cape, clothMat, false, false);
    this.legLM = makeInstMesh(this.geos.leg, metalMat, false, false);
    this.legRM = makeInstMesh(this.geos.leg, metalMat, false, false);

    this.swordM = makeInstMesh(this.geos.sword, brightMetalMat, false, false);
    this.halberdM = makeInstMesh(this.geos.halberd, brightMetalMat, false, false);
    this.axeM = makeInstMesh(this.geos.axe, brightMetalMat, false, false);
    this.lanceM = makeInstMesh(this.geos.lance, brightMetalMat, false, false);
    this.bowM = makeInstMesh(this.geos.bow, clothMat, false, false);
    this.staffM = makeInstMesh(this.geos.staff, brightMetalMat, false, false);
    this.shieldM = makeInstMesh(this.geos.shield, metalMat, true, false);

    this.mountBodyM = makeInstMesh(this.geos.mountBody, mountMat, true, true);
    this.mountBardingM = makeInstMesh(this.geos.mountBarding, clothMat, false, false);
    this.mountHeadM = makeInstMesh(this.geos.mountNeckHead, mountMat, false, false);
    this.mountLegFL = makeInstMesh(this.geos.mountLeg, mountMat, false, false);
    this.mountLegFR = makeInstMesh(this.geos.mountLeg, mountMat, false, false);
    this.mountLegBL = makeInstMesh(this.geos.mountLeg, mountMat, false, false);
    this.mountLegBR = makeInstMesh(this.geos.mountLeg, mountMat, false, false);

    this.bannerPoleM = makeInstMesh(this.geos.bannerPole, brightMetalMat, false, false);
    this.bannerClothM = makeInstMesh(this.geos.bannerCloth, clothMat, false, false);
    this.shadowM = makeInstMesh(this.geos.shadow, shadowMat, false, false);

    this.group.add(
      this.torsoM, this.helmM, this.plumeM, this.capeM, this.legLM, this.legRM,
      this.swordM, this.halberdM, this.axeM, this.lanceM, this.bowM, this.staffM,
      this.shieldM,
      this.mountBodyM, this.mountBardingM, this.mountHeadM, this.mountLegFL, this.mountLegFR, this.mountLegBL, this.mountLegBR,
      this.bannerPoleM, this.bannerClothM, this.shadowM,
    );
  }

  private pushPart(
    mesh: THREE.InstancedMesh,
    idx: number,
    px: number, py: number, pz: number,
    rx: number, ry: number, rz: number,
    colorHex: number | THREE.Color,
    flash: boolean,
    sx = 1, sy = 1, sz = 1,
  ): number {
    if (idx >= MAX_INST) return idx;
    this.partObj.position.set(px, py, pz);
    this.partObj.rotation.set(rx, ry, rz);
    this.partObj.scale.set(sx, sy, sz);
    this.partObj.updateMatrix();
    this.tmpMat.multiplyMatrices(this.rootObj.matrix, this.partObj.matrix);
    mesh.setMatrixAt(idx, this.tmpMat);
    if (flash) {
      mesh.setColorAt(idx, this.flashColor);
    } else if (typeof colorHex === 'number') {
      this.tmpColor.setHex(colorHex);
      mesh.setColorAt(idx, this.tmpColor);
    } else {
      mesh.setColorAt(idx, colorHex);
    }
    return idx + 1;
  }

  public sync(
    units: UnitInstance[],
    dt: number,
    elapsed: number,
    chargeOrderActive: boolean,
    shieldWallActive: boolean,
    shadowsEnabled: boolean,
  ): void {
    this.torsoM.castShadow = shadowsEnabled;
    this.shieldM.castShadow = shadowsEnabled;
    this.mountBodyM.castShadow = shadowsEnabled;

    let cTorso = 0, cHelm = 0, cPlume = 0, cCape = 0, cLegL = 0, cLegR = 0;
    let cSword = 0, cHalberd = 0, cAxe = 0, cLance = 0, cBow = 0, cStaff = 0;
    let cShield = 0;
    let cMBody = 0, cMBard = 0, cMHead = 0, cMFL = 0, cMFR = 0, cMBL = 0, cMBR = 0;
    let cBPole = 0, cBCloth = 0, cShadow = 0;

    const seen = new Set<number>();

    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      seen.add(u.uid);

      let st = this.animStates.get(u.uid);
      if (!st) {
        st = { lastSeq: u.attackSeq, slashTimer: 0, lastHitFlash: 0, recoilTimer: 0 };
        this.animStates.set(u.uid, st);
      }
      if (!u.dead && u.attackSeq !== st.lastSeq) {
        st.lastSeq = u.attackSeq;
        st.slashTimer = 0.28;
      }
      if (!u.dead && u.hitFlashTimer > st.lastHitFlash + 0.03) {
        st.recoilTimer = 0.16;
      }
      st.lastHitFlash = u.hitFlashTimer;
      if (st.slashTimer > 0) st.slashTimer = Math.max(0, st.slashTimer - dt);
      if (st.recoilTimer > 0) st.recoilTimer = Math.max(0, st.recoilTimer - dt);

      const pal = getPalette(u.defId, u.modelId, u.team);
      const cls = classifyUnitVisual(u.defId, u.modelId);
      const isMounted = cls.mount !== 'none';
      const isWolf = cls.mount === 'wolf';
      const sc = Math.max(0.76, Math.min(1.5, u.scale));
      const flash = !u.dead && u.hitFlashTimer > 0;
      const chargeNow = !u.dead && (u.isCharging || (u.team === 'ally' && chargeOrderActive));
      const shieldBrace = !u.dead && u.team === 'ally' && shieldWallActive && cls.hasShield;
      const poseJitter = ((u.uid % 7) - 3) * 0.045;

      // Ground contact shadow
      if (!u.dead) {
        const sScale = isMounted ? sc * 1.48 : sc * 0.92;
        this.rootObj.position.set(u.x, 0.03, u.z);
        this.rootObj.rotation.set(0, u.facing >= 0 ? Math.PI / 2 : -Math.PI / 2, 0);
        this.rootObj.scale.set(sScale, 1, isMounted ? sScale * 1.4 : sScale);
        this.rootObj.updateMatrix();
        cShadow = this.pushPart(this.shadowM, cShadow, 0, 0, 0, 0, 0, 0, 0xffffff, false);
      }

      // Compute root transform (handles normal stride, airborne tumble, and fallen bodies!)
      const yaw = (u.facing >= 0 ? Math.PI / 2 : -Math.PI / 2) + (u.dead ? 0 : poseJitter * 0.65);
      let rootPitch = 0;
      let rootRoll = 0;
      let rootY = u.y;
      let sink = 0;
      const phase = elapsed * (chargeNow ? 15.5 : 10.5) + u.uid * 1.37;
      const isMoving = !u.dead && u.animState === 'move';
      const bob = isMoving ? Math.abs(Math.sin(phase)) * (isMounted ? 0.14 : 0.07) : 0;

      if (u.dead) {
        const collapse = Math.min(1, u.deathTimer / 0.28);
        rootPitch = -collapse * (Math.PI * 0.48);
        rootRoll = ((u.uid % 5) - 2) * 0.16 * collapse;
        if (u.deathTimer > 3.5) {
          sink = (u.deathTimer - 3.5) * 0.65;
        }
        rootY = Math.max(-0.5, u.y - sink + (1 - collapse) * 0.2);
      } else if (u.isAirborneKnockback) {
        rootPitch = elapsed * 14.0 + u.uid;
        rootRoll = Math.sin(elapsed * 9.0 + u.uid) * 0.85;
      } else if (chargeNow) {
        rootPitch = 0.14;
      } else if (st.recoilTimer > 0) {
        rootPitch = -0.22 * (st.recoilTimer / 0.16);
      }

      this.rootObj.position.set(u.x, rootY + bob, u.z);
      this.rootObj.rotation.order = 'YXZ';
      this.rootObj.rotation.set(rootPitch, yaw, rootRoll);
      this.rootObj.scale.setScalar(sc);
      this.rootObj.updateMatrix();

      // Dynamic attack slash choreography (3 distinct combos!)
      const slashT = st.slashTimer > 0 ? 1 - st.slashTimer / 0.28 : -1;
      let torsoYaw = poseJitter;
      let weaponPitch = poseJitter * 1.6;
      let weaponRoll = 0;
      let weaponZ = 0.24;
      if (slashT >= 0 && !u.dead) {
        const swing = Math.sin(slashT * Math.PI);
        if (u.comboIndex === 0) {
          // Overhead cleave
          torsoYaw = (slashT - 0.5) * 0.65;
          weaponPitch = -1.1 + slashT * 2.45;
          weaponRoll = -0.25;
        } else if (u.comboIndex === 1) {
          // Backhand horizontal sweep
          torsoYaw = (0.5 - slashT) * 0.88;
          weaponPitch = 0.95;
          weaponRoll = -1.0 + slashT * 2.1;
        } else {
          // Forward shield-bash thrust
          torsoYaw = 0.22 * swing;
          weaponPitch = 1.48;
          weaponZ = 0.24 + swing * 0.48;
        }
      }

      const riderY = isMounted ? (isWolf ? 0.95 : 1.32) : 0.62;
      const riderZ = isMounted ? -0.06 : 0;

      // Mount (4-beat galloping animation + heraldic horse barding!)
      if (isMounted) {
        const mScale = isWolf ? 0.72 : 1.0;
        const mPitch = !u.dead && st.slashTimer > 0.16 ? -0.14 : chargeNow ? 0.08 : 0;
        const stride = isMoving ? Math.sin(phase) * (chargeNow ? 0.82 : 0.55) : 0;
        const opp = isMoving ? Math.sin(phase + Math.PI * 0.85) * (chargeNow ? 0.82 : 0.55) : 0;

        cMBody = this.pushPart(this.mountBodyM, cMBody, 0, 0, 0, mPitch, 0, 0, pal.mount, flash, mScale, mScale, mScale);
        if (!isWolf) {
          cMBard = this.pushPart(this.mountBardingM, cMBard, 0, 0, 0, mPitch, 0, 0, pal.cape, flash, mScale, mScale, mScale);
        }
        cMHead = this.pushPart(this.mountHeadM, cMHead, 0, 0, 0, mPitch + (isMoving ? Math.sin(phase * 2) * 0.08 : 0), 0, 0, pal.mount, flash, mScale, mScale, mScale);
        cMFL = this.pushPart(this.mountLegFL, cMFL, -0.22 * mScale, 0.86 * mScale, 0.52 * mScale, stride, 0, 0, pal.mount, flash, mScale, mScale, mScale);
        cMFR = this.pushPart(this.mountLegFR, cMFR, 0.22 * mScale, 0.86 * mScale, 0.52 * mScale, opp, 0, 0, pal.mount, flash, mScale, mScale, mScale);
        cMBL = this.pushPart(this.mountLegBL, cMBL, -0.22 * mScale, 0.86 * mScale, -0.56 * mScale, opp * 0.9, 0, 0, pal.mount, flash, mScale, mScale, mScale);
        cMBR = this.pushPart(this.mountLegBR, cMBR, 0.22 * mScale, 0.86 * mScale, -0.56 * mScale, stride * 0.9, 0, 0, pal.mount, flash, mScale, mScale, mScale);
      } else {
        // Armored Legs swinging in counter-phase stride
        const legSwing = isMoving ? Math.sin(phase) * 0.72 : 0;
        cLegL = this.pushPart(this.legLM, cLegL, -0.15, 0.56, 0, legSwing, 0, 0, pal.armor, flash);
        cLegR = this.pushPart(this.legRM, cLegR, 0.15, 0.56, 0, -legSwing, 0, 0, pal.armor, flash);
      }

      // Torso, Greathelm, Plume, and draped Mantle Cloak (only on elites/cav/paladins/mages/rangers)
      cTorso = this.pushPart(this.torsoM, cTorso, 0, riderY, riderZ, chargeNow ? 0.12 : 0, torsoYaw, 0, pal.armor, flash);
      cHelm = this.pushPart(this.helmM, cHelm, 0, riderY + 0.62, riderZ + (chargeNow ? 0.05 : 0), chargeNow ? 0.08 : 0, torsoYaw, 0, pal.trim, flash);
      cPlume = this.pushPart(this.plumeM, cPlume, 0, riderY + 0.94, riderZ, isMoving ? -0.06 + Math.sin(phase * 2) * 0.06 : 0, torsoYaw, 0, pal.plume, flash);
      if (cls.hasCape) {
        const capeTilt = chargeNow ? 0.24 : isMoving ? 0.18 + Math.sin(elapsed * 6.5 + u.uid) * 0.05 : 0.08 + Math.sin(elapsed * 3.2 + u.uid) * 0.03;
        cCape = this.pushPart(this.capeM, cCape, 0, riderY + 0.54, riderZ - 0.19, capeTilt, torsoYaw * 0.4, 0, pal.cape, flash);
      }

      // Shield
      if (cls.hasShield) {
        const shZ = shieldBrace ? 0.42 : slashT >= 0 && u.comboIndex === 2 ? 0.48 : 0.26;
        const shY = shieldBrace ? riderY + 0.34 : riderY + 0.28;
        cShield = this.pushPart(this.shieldM, cShield, -0.38, shY, riderZ + shZ, shieldBrace ? 0.06 : 0, shieldBrace ? 0.08 : 0.48, 0, pal.shield, flash);
      }

      // Class-specific weapons
      const wx = 0.38;
      const wy = riderY + 0.34;
      const wz = riderZ + weaponZ;
      if (cls.weapon === 'sword') {
        cSword = this.pushPart(this.swordM, cSword, wx, wy, wz, 0.38 + weaponPitch, torsoYaw, weaponRoll, pal.weapon, flash);
      } else if (cls.weapon === 'halberd') {
        cHalberd = this.pushPart(this.halberdM, cHalberd, wx, wy - 0.16, wz, 0.22 + weaponPitch, torsoYaw, weaponRoll * 0.6, pal.weapon, flash);
      } else if (cls.weapon === 'axe') {
        cAxe = this.pushPart(this.axeM, cAxe, wx, wy, wz, 0.35 + weaponPitch, torsoYaw, weaponRoll, pal.weapon, flash);
      } else if (cls.weapon === 'dualaxe') {
        cAxe = this.pushPart(this.axeM, cAxe, wx, wy, wz, 0.32 + weaponPitch, torsoYaw, weaponRoll, pal.weapon, flash);
        cAxe = this.pushPart(this.axeM, cAxe, -wx, wy, wz, 0.32 - weaponPitch * 0.7, torsoYaw, -weaponRoll, pal.weapon, flash);
      } else if (cls.weapon === 'lance') {
        const lPitch = chargeNow ? 0.02 : slashT >= 0 ? -0.3 + slashT * 0.6 : -0.45;
        cLance = this.pushPart(this.lanceM, cLance, wx + 0.06, wy + 0.04, riderZ + 0.18 + (slashT >= 0 ? Math.sin(slashT * Math.PI) * 0.42 : 0), lPitch, 0, 0, pal.weapon, flash);
      } else if (cls.weapon === 'bow') {
        const drawTilt = slashT >= 0 ? 0.08 : 0.24;
        cBow = this.pushPart(this.bowM, cBow, -0.06, wy + 0.04, riderZ + 0.38, drawTilt, 0, 0, pal.weapon, flash);
      } else if (cls.weapon === 'staff') {
        cStaff = this.pushPart(this.staffM, cStaff, wx, wy - 0.2, wz, 0.12 + weaponPitch * 0.45, torsoYaw, 0, pal.weapon, flash);
      }

      // Tall fluttering swallowtail regiment standard banner for squad captains
      if (u.hasBanner && !u.dead) {
        const wave = Math.sin(elapsed * 6.5 + u.uid) * 0.18;
        cBPole = this.pushPart(this.bannerPoleM, cBPole, -0.32, riderY - 0.1, riderZ - 0.28, -0.04, 0, 0, this.finialColor, false);
        cBCloth = this.pushPart(this.bannerClothM, cBCloth, -0.32, riderY + 2.74, riderZ - 0.32, -0.04, wave, 0, pal.banner, false);
      }
    }

    // Prune dead animStates
    if (this.animStates.size > units.length + 32) {
      for (const uid of this.animStates.keys()) {
        if (!seen.has(uid)) this.animStates.delete(uid);
      }
    }

    const finalize = (m: THREE.InstancedMesh, count: number) => {
      m.count = count;
      if (count > 0) {
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
      }
    };

    finalize(this.torsoM, cTorso);
    finalize(this.helmM, cHelm);
    finalize(this.plumeM, cPlume);
    finalize(this.capeM, cCape);
    finalize(this.legLM, cLegL);
    finalize(this.legRM, cLegR);
    finalize(this.swordM, cSword);
    finalize(this.halberdM, cHalberd);
    finalize(this.axeM, cAxe);
    finalize(this.lanceM, cLance);
    finalize(this.bowM, cBow);
    finalize(this.staffM, cStaff);
    finalize(this.shieldM, cShield);
    finalize(this.mountBodyM, cMBody);
    finalize(this.mountBardingM, cMBard);
    finalize(this.mountHeadM, cMHead);
    finalize(this.mountLegFL, cMFL);
    finalize(this.mountLegFR, cMFR);
    finalize(this.mountLegBL, cMBL);
    finalize(this.mountLegBR, cMBR);
    finalize(this.bannerPoleM, cBPole);
    finalize(this.bannerClothM, cBCloth);
    finalize(this.shadowM, cShadow);
  }

  public clear(): void {
    this.animStates.clear();
    const zero = (m: THREE.InstancedMesh) => { m.count = 0; };
    zero(this.torsoM); zero(this.helmM); zero(this.plumeM); zero(this.capeM);
    zero(this.legLM); zero(this.legRM); zero(this.swordM); zero(this.halberdM);
    zero(this.axeM); zero(this.lanceM); zero(this.bowM); zero(this.staffM);
    zero(this.shieldM); zero(this.mountBodyM); zero(this.mountBardingM); zero(this.mountHeadM);
    zero(this.mountLegFL); zero(this.mountLegFR); zero(this.mountLegBL); zero(this.mountLegBR);
    zero(this.bannerPoleM); zero(this.bannerClothM); zero(this.shadowM);
  }

  public dispose(): void {
    for (const g of Object.values(this.geos)) g.dispose();
    for (const m of this.mats) m.dispose();
  }
}

/** Shared portrait geometry cache for offscreen 3D dock portraits */
export function createInstancedPortraitPreview(def: UnitDefinition): THREE.Group {
  const root = new THREE.Group();
  const pal = getPalette(def.id, def.modelId, 'ally');
  const cls = classifyUnitVisual(def.id, def.modelId);
  const geos = buildSculptedGeos();

  const armorMat = new THREE.MeshStandardMaterial({ color: pal.armor, metalness: 0.58, roughness: 0.36, envMapIntensity: 0.72 });
  const trimMat = new THREE.MeshStandardMaterial({ color: pal.trim, metalness: 0.72, roughness: 0.28, envMapIntensity: 0.85 });
  const plumeMat = new THREE.MeshStandardMaterial({ color: pal.plume, metalness: 0.08, roughness: 0.82 });
  const capeMat = new THREE.MeshStandardMaterial({ color: pal.cape, metalness: 0.08, roughness: 0.82, side: THREE.DoubleSide });
  const weaponMat = new THREE.MeshStandardMaterial({ color: pal.weapon, metalness: 0.72, roughness: 0.28, envMapIntensity: 0.85 });
  const shieldMat = new THREE.MeshStandardMaterial({ color: pal.shield, metalness: 0.58, roughness: 0.34 });
  const mountMat = new THREE.MeshStandardMaterial({ color: pal.mount, metalness: 0.08, roughness: 0.78 });

  const isMounted = cls.mount !== 'none';
  const isWolf = cls.mount === 'wolf';
  const riderY = isMounted ? (isWolf ? 0.95 : 1.32) : 0.62;

  if (isMounted) {
    const ms = isWolf ? 0.72 : 1.0;
    const mb = new THREE.Mesh(geos.mountBody, mountMat);
    const mh = new THREE.Mesh(geos.mountNeckHead, mountMat);
    mb.scale.setScalar(ms); mh.scale.setScalar(ms);
    root.add(mb, mh);
    if (!isWolf) {
      const bard = new THREE.Mesh(geos.mountBarding, capeMat);
      bard.scale.setScalar(ms);
      root.add(bard);
    }
    for (const [lx, lz] of [[-0.22, 0.52], [0.22, 0.52], [-0.22, -0.56], [0.22, -0.56]]) {
      const ml = new THREE.Mesh(geos.mountLeg, mountMat);
      ml.position.set(lx * ms, 0.86 * ms, lz * ms);
      ml.scale.setScalar(ms);
      root.add(ml);
    }
  } else {
    const lL = new THREE.Mesh(geos.leg, armorMat); lL.position.set(-0.15, 0.56, 0);
    const lR = new THREE.Mesh(geos.leg, armorMat); lR.position.set(0.15, 0.56, 0);
    root.add(lL, lR);
  }

  const torso = new THREE.Mesh(geos.torso, armorMat); torso.position.set(0, riderY, 0);
  const helm = new THREE.Mesh(geos.helm, trimMat); helm.position.set(0, riderY + 0.62, 0);
  const plume = new THREE.Mesh(geos.plume, plumeMat); plume.position.set(0, riderY + 0.94, 0);
  root.add(torso, helm, plume);
  if (cls.hasCape) {
    const cape = new THREE.Mesh(geos.cape, capeMat);
    cape.position.set(0, riderY + 0.54, -0.19);
    cape.rotation.x = 0.14;
    root.add(cape);
  }

  if (cls.hasShield) {
    const sh = new THREE.Mesh(geos.shield, shieldMat);
    sh.position.set(-0.38, riderY + 0.28, 0.26);
    sh.rotation.y = 0.48;
    root.add(sh);
  }
  const weapGeo =
    cls.weapon === 'halberd' ? geos.halberd
    : cls.weapon === 'axe' || cls.weapon === 'dualaxe' ? geos.axe
    : cls.weapon === 'lance' ? geos.lance
    : cls.weapon === 'bow' ? geos.bow
    : cls.weapon === 'staff' ? geos.staff
    : geos.sword;
  const w = new THREE.Mesh(weapGeo, weaponMat);
  w.position.set(0.38, riderY + 0.32, 0.24);
  if (cls.weapon === 'lance') w.rotation.x = -0.35;
  else if (cls.weapon !== 'bow') w.rotation.x = 0.25;
  root.add(w);
  if (cls.weapon === 'dualaxe') {
    const w2 = new THREE.Mesh(geos.axe, weaponMat);
    w2.position.set(-0.38, riderY + 0.32, 0.24);
    w2.rotation.x = 0.25;
    root.add(w2);
  }

  return root;
}
