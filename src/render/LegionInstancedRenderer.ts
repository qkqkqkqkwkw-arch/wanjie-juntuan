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
const HAND_GRIP_Y = -0.47;
const HAND_GRIP_Z = 0.22;
const SLASH_DUR = 0.46;
const RECOIL_DUR = 0.24;

function shortestAngleDiff(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function normGeo(raw: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!raw.hasAttribute('normal')) {
    raw.computeVertexNormals();
  }
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!g.hasAttribute('uv')) {
    const count = g.attributes.position.count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  }
  return g;
}

function safeMerge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normed = parts.map(normGeo);
  for (const raw of parts) raw.dispose();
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

function capAt(r: number, len: number, capSeg: number, radSeg: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1): THREE.BufferGeometry {
  const g = new THREE.CapsuleGeometry(r, len, capSeg, radSeg);
  if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz);
  if (rx || ry || rz) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  if (x || y || z) g.translate(x, y, z);
  return g;
}

function sphAt(r: number, wSeg: number, hSeg: number, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(r, wSeg, hSeg);
  if (sx !== 1 || sy !== 1 || sz !== 1) g.scale(sx, sy, sz);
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

function makeMetalBumpTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, 128, 128);
  let s = 4219;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
  for (let i = 0; i < 600; i++) {
    const v = Math.floor(105 + rnd() * 52);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(rnd() * 128, rnd() * 128, 8 + rnd() * 24, 1 + rnd() * 2);
  }
  for (let i = 0; i < 320; i++) {
    const v = Math.floor(92 + rnd() * 72);
    ctx.fillStyle = `rgba(${v},${v},${v},0.45)`;
    ctx.beginPath();
    ctx.arc(rnd() * 128, rnd() * 128, 1 + rnd() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeClothBumpTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#7e7e7e';
  ctx.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 4) {
    ctx.fillStyle = y % 8 === 0 ? '#969696' : '#686868';
    ctx.fillRect(0, y, 128, 2);
  }
  for (let x = 0; x < 128; x += 4) {
    ctx.fillStyle = x % 8 === 0 ? 'rgba(155,155,155,0.5)' : 'rgba(90,90,90,0.5)';
    ctx.fillRect(x, 0, 2, 128);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function makeSoftShadowTex(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(8,10,14,0.52)');
  grad.addColorStop(0.5, 'rgba(8,10,14,0.22)');
  grad.addColorStop(1, 'rgba(8,10,14,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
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
  // Smooth anatomical armored cuirass (LatheGeometry + rounded shoulder pauldrons + gorget)
  const torsoPts = [
    new THREE.Vector2(0.01, -0.06),
    new THREE.Vector2(0.28, -0.06),
    new THREE.Vector2(0.25, 0.08),
    new THREE.Vector2(0.22, 0.22),
    new THREE.Vector2(0.29, 0.42),
    new THREE.Vector2(0.27, 0.56),
    new THREE.Vector2(0.14, 0.62),
    new THREE.Vector2(0.01, 0.62),
  ];
  const cuirass = new THREE.LatheGeometry(torsoPts, 10);
  cuirass.scale(1.06, 1.0, 0.72);
  const torso = safeMerge([
    cuirass,
    sphAt(0.16, 10, 6, -0.32, 0.48, 0, 1.15, 0.88, 1.0, 0, 0, 0.25), // rounded left pauldron
    sphAt(0.16, 10, 6, 0.32, 0.48, 0, 1.15, 0.88, 1.0, 0, 0, -0.25), // rounded right pauldron
    cylAt(0.24, 0.26, 0.11, 10, 0, 0.03, 0, 0, 0, 0),               // belt & fauld rim
    cylAt(0.15, 0.19, 0.08, 10, 0, 0.60, 0),                        // gorget collar
  ]);

  // Smooth domed medieval sallet / barbute helm
  const helmPts = [
    new THREE.Vector2(0.01, 0.0),
    new THREE.Vector2(0.18, 0.0),
    new THREE.Vector2(0.195, 0.14),
    new THREE.Vector2(0.19, 0.26),
    new THREE.Vector2(0.14, 0.35),
    new THREE.Vector2(0.01, 0.40),
  ];
  const helmBowl = new THREE.LatheGeometry(helmPts, 10);
  const helm = safeMerge([
    helmBowl,
    cylAt(0.205, 0.225, 0.045, 10, 0, 0.17, 0.02, 0.15, 0, 0),     // sculpted visor brim
    boxAt(0.12, 0.16, 0.08, 0, 0.10, 0.17, 0.08, 0, 0),             // nasal faceguard
  ]);

  // Flowing helmet crest plume
  const plume = safeMerge([
    capAt(0.048, 0.18, 4, 6, 0, 0.08, -0.05, 1.25, 0, 0, 0.8, 1, 1),
    coneAt(0.052, 0.20, 6, 0, 0.03, -0.23, -1.45, 0, 0),
  ]);

  // Tapered draped mantle cloak with smooth shoulder rounding
  const cape = safeMerge([
    sphAt(0.22, 8, 5, 0, -0.02, 0, 1.0, 0.28, 0.32),
    boxAt(0.35, 0.36, 0.04, 0, -0.20, 0.0, 0.04, 0, 0),
    boxAt(0.42, 0.42, 0.035, 0, -0.56, -0.025, 0.08, 0, 0),
  ]);

  // Articulated arm: shoulder pivot (0,0,0) -> elbow (0,-0.26,0.03) -> gauntlet wrist (0,-0.47,0.22)
  const arm = safeMerge([
    sphAt(0.085, 8, 6, 0, -0.01, 0),                                // shoulder joint ball
    capAt(0.072, 0.16, 4, 7, 0, -0.14, 0.015, -0.11, 0, 0),         // upper arm
    sphAt(0.076, 8, 6, 0, -0.26, 0.03),                             // elbow cop
    capAt(0.062, 0.17, 4, 7, 0, -0.37, 0.125, -0.78, 0, 0),         // vambrace forearm
    sphAt(0.072, 8, 6, 0, HAND_GRIP_Y, HAND_GRIP_Z),                // armored gauntlet fist
  ]);

  // Smooth sculpted leg: hip pivot (0,0,0) -> boot sole y=-0.56
  const leg = safeMerge([
    capAt(0.088, 0.16, 4, 7, 0, -0.15, 0),                          // thigh cuisse
    sphAt(0.09, 8, 6, 0, -0.28, 0.02),                              // poleyn knee cop
    capAt(0.072, 0.16, 4, 7, 0, -0.40, 0),                          // shin greave
    boxAt(0.15, 0.10, 0.24, 0, -0.51, 0.05),                        // sabaton boot (bottom -0.56)
  ]);

  const sword = safeMerge([
    cylAt(0.028, 0.028, 0.22, 6, 0, 0.02, 0),                       // grip
    boxAt(0.28, 0.048, 0.08, 0, 0.14, 0),                           // crossguard
    boxAt(0.082, 0.88, 0.03, 0, 0.60, 0),                           // blade
    coneAt(0.052, 0.22, 4, 0, 1.14, 0, 0, Math.PI / 4, 0),          // tip
  ]);

  const halberd = safeMerge([
    cylAt(0.028, 0.034, 2.35, 8, 0, 0.85, 0),
    boxAt(0.042, 0.36, 0.28, 0, 1.72, 0.14),
    coneAt(0.052, 0.46, 4, 0, 2.18, 0),
  ]);

  const axe = safeMerge([
    cylAt(0.032, 0.036, 1.05, 8, 0, 0.36, 0),
    boxAt(0.052, 0.34, 0.32, 0, 0.72, 0.15),
    boxAt(0.052, 0.22, 0.16, 0, 0.72, -0.09),
  ]);

  const lance = safeMerge([
    cylAt(0.022, 0.075, 2.95, 8, 0, 0, 1.18, Math.PI / 2, 0, 0),
    cylAt(0.13, 0.10, 0.16, 10, 0, 0, -0.14, Math.PI / 2, 0, 0),
    boxAt(0.02, 0.22, 0.56, 0, -0.14, 1.72),
  ]);

  const bow = safeMerge([
    capAt(0.032, 0.44, 3, 6, 0, 0.26, 0.12, -0.34, 0, 0),
    capAt(0.032, 0.44, 3, 6, 0, -0.26, 0.12, 0.34, 0, 0),
    cylAt(0.036, 0.036, 0.18, 6, 0, 0, 0.22),
    boxAt(0.012, 0.96, 0.012, 0, 0, -0.06),
  ]);

  const staff = safeMerge([
    cylAt(0.028, 0.034, 1.85, 8, 0, 0.72, 0),
    new THREE.OctahedronGeometry(0.15, 1).translate(0, 1.76, 0),
  ]);

  const shield = safeMerge([
    boxAt(0.46, 0.66, 0.07, 0, 0.08, 0),
    coneAt(0.24, 0.34, 4, 0, -0.39, 0, Math.PI, Math.PI / 4, 0),
    sphAt(0.09, 8, 6, 0, 0.06, 0.04, 1, 1, 0.55),                   // central boss
  ]);

  // Smooth anatomical warhorse torso, muscular haunches, chest & flowing tail
  const mountBody = safeMerge([
    capAt(0.29, 0.88, 5, 10, 0, 0.95, -0.04, Math.PI / 2, 0, 0, 0.96, 1.0, 1.04),
    sphAt(0.28, 9, 7, 0, 0.98, 0.42, 0.96, 1.02, 1.05),             // muscular chest
    sphAt(0.30, 9, 7, 0, 0.98, -0.48, 0.98, 1.05, 1.08),            // hindquarters
    boxAt(0.30, 0.14, 0.48, 0, 1.24, -0.04),                        // saddle seat
    capAt(0.065, 0.46, 3, 6, 0, 0.78, -0.86, -0.38, 0, 0),          // curved flowing tail
  ]);

  // Smooth draped heraldic caparison barding hugging flanks & chest
  const mountBarding = safeMerge([
    boxAt(0.62, 0.42, 0.92, 0, 0.95, -0.04),
    boxAt(0.56, 0.38, 0.24, 0, 0.92, 0.62),
    sphAt(0.32, 8, 6, 0, 1.08, -0.04, 1.0, 0.42, 1.48),
  ]);

  // Sculpted arched equine neck + tapered head + mane + ears
  const mountNeckHead = safeMerge([
    capAt(0.15, 0.48, 4, 8, 0, 1.32, 0.68, 0.46, 0, 0, 0.88, 1.0, 1.15),
    capAt(0.115, 0.36, 4, 8, 0, 1.56, 1.00, 1.28, 0, 0, 0.92, 1.0, 0.95),
    boxAt(0.06, 0.42, 0.10, 0, 1.44, 0.56, 0.42, 0, 0),             // mane crest
    coneAt(0.045, 0.18, 5, -0.08, 1.76, 0.82, -0.15, 0, 0.12),
    coneAt(0.045, 0.18, 5, 0.08, 1.76, 0.82, -0.15, 0, -0.12),
  ]);

  // Smooth articulated equine leg with fetlock & hoof (bottom -0.86)
  const mountLeg = safeMerge([
    capAt(0.085, 0.32, 4, 7, 0, -0.22, 0),
    sphAt(0.072, 7, 5, 0, -0.42, 0.01),
    capAt(0.056, 0.30, 4, 7, 0, -0.60, 0.02),
    cylAt(0.068, 0.082, 0.11, 7, 0, -0.805, 0.03),                  // hoof
  ]);

  const bannerPole = safeMerge([
    cylAt(0.024, 0.032, 3.65, 8, 0, 1.82, 0),
    coneAt(0.075, 0.28, 6, 0, 3.74, 0),
    boxAt(0.09, 0.048, 0.92, 0, 3.44, -0.44),
  ]);

  const bannerCloth = safeMerge([
    boxAt(0.035, 0.56, 0.82, 0, 0.28, -0.42),
    coneAt(0.14, 0.48, 4, 0, 0.40, -1.04, -Math.PI / 2, Math.PI / 4, 0),
    coneAt(0.14, 0.48, 4, 0, 0.14, -1.04, -Math.PI / 2, Math.PI / 4, 0),
  ]);

  const shadow = new THREE.PlaneGeometry(1.5, 1.5);
  shadow.rotateX(-Math.PI / 2);

  return {
    torso, helm, plume, cape, arm, leg,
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
  smoothYaw: number;
  moveBlend: number;
  chargeBlend: number;
  prevX: number;
  prevZ: number;
  deathVariant: number;
  breathOffset: number;
  yawInitialized: boolean;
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
  private textures: THREE.Texture[] = [];

  private torsoM: THREE.InstancedMesh;
  private helmM: THREE.InstancedMesh;
  private plumeM: THREE.InstancedMesh;
  private capeM: THREE.InstancedMesh;
  private armLM: THREE.InstancedMesh;
  private armRM: THREE.InstancedMesh;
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
  private armObj = new THREE.Object3D();
  private gripObj = new THREE.Object3D();
  private tmpMat = new THREE.Matrix4();
  private tmpArmLMat = new THREE.Matrix4();
  private tmpArmRMat = new THREE.Matrix4();
  private tmpColor = new THREE.Color();
  private flashColor = new THREE.Color(0xffffff);
  private finialColor = new THREE.Color(0xd4a942);

  constructor() {
    this.geos = buildSculptedGeos();

    const metalBump = makeMetalBumpTex();
    const clothBump = makeClothBumpTex();
    const softShadowTex = makeSoftShadowTex();
    this.textures.push(metalBump, clothBump, softShadowTex);

    const metalMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, metalness: 0.56, roughness: 0.36, envMapIntensity: 0.72,
      bumpMap: metalBump, bumpScale: 0.04,
    });
    const brightMetalMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, metalness: 0.72, roughness: 0.28, envMapIntensity: 0.85,
      bumpMap: metalBump, bumpScale: 0.03,
    });
    const clothMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, metalness: 0.06, roughness: 0.86, envMapIntensity: 0.26, side: THREE.DoubleSide,
      bumpMap: clothBump, bumpScale: 0.05,
    });
    const mountMat = new THREE.MeshStandardMaterial({
      color: 0xffffff, metalness: 0.06, roughness: 0.80, envMapIntensity: 0.28,
      bumpMap: clothBump, bumpScale: 0.025,
    });
    const shadowMat = new THREE.MeshBasicMaterial({
      map: softShadowTex, transparent: true, opacity: 0.82, depthWrite: false,
    });

    this.mats.push(metalMat, brightMetalMat, clothMat, mountMat, shadowMat);

    this.torsoM = makeInstMesh(this.geos.torso, metalMat, true, true);
    this.helmM = makeInstMesh(this.geos.helm, brightMetalMat, false, false);
    this.plumeM = makeInstMesh(this.geos.plume, clothMat, false, false);
    this.capeM = makeInstMesh(this.geos.cape, clothMat, false, false);
    this.armLM = makeInstMesh(this.geos.arm, metalMat, false, false);
    this.armRM = makeInstMesh(this.geos.arm, metalMat, false, false);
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
      this.torsoM, this.helmM, this.plumeM, this.capeM,
      this.armLM, this.armRM, this.legLM, this.legRM,
      this.swordM, this.halberdM, this.axeM, this.lanceM, this.bowM, this.staffM,
      this.shieldM,
      this.mountBodyM, this.mountBardingM, this.mountHeadM,
      this.mountLegFL, this.mountLegFR, this.mountLegBL, this.mountLegBR,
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
    parentMat?: THREE.Matrix4,
  ): number {
    if (idx >= MAX_INST) return idx;
    this.partObj.position.set(px, py, pz);
    this.partObj.rotation.order = 'YXZ';
    this.partObj.rotation.set(rx, ry, rz);
    this.partObj.scale.set(sx, sy, sz);
    this.partObj.updateMatrix();
    this.tmpMat.multiplyMatrices(parentMat ?? this.rootObj.matrix, this.partObj.matrix);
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

  private pushArm(
    mesh: THREE.InstancedMesh,
    idx: number,
    outArmMat: THREE.Matrix4,
    px: number, py: number, pz: number,
    rx: number, ry: number, rz: number,
    colorHex: number,
    flash: boolean,
  ): number {
    if (idx >= MAX_INST) return idx;
    this.armObj.position.set(px, py, pz);
    this.armObj.rotation.order = 'YXZ';
    this.armObj.rotation.set(rx, ry, rz);
    this.armObj.scale.set(1, 1, 1);
    this.armObj.updateMatrix();
    outArmMat.multiplyMatrices(this.rootObj.matrix, this.armObj.matrix);
    mesh.setMatrixAt(idx, outArmMat);
    if (flash) {
      mesh.setColorAt(idx, this.flashColor);
    } else {
      this.tmpColor.setHex(colorHex);
      mesh.setColorAt(idx, this.tmpColor);
    }
    return idx + 1;
  }

  private pushHandAttachment(
    mesh: THREE.InstancedMesh,
    idx: number,
    armMat: THREE.Matrix4,
    ox: number, oy: number, oz: number,
    rx: number, ry: number, rz: number,
    colorHex: number,
    flash: boolean,
  ): number {
    if (idx >= MAX_INST) return idx;
    this.gripObj.position.set(ox, HAND_GRIP_Y + oy, HAND_GRIP_Z + oz);
    this.gripObj.rotation.order = 'YXZ';
    this.gripObj.rotation.set(rx, ry, rz);
    this.gripObj.scale.set(1, 1, 1);
    this.gripObj.updateMatrix();
    this.tmpMat.multiplyMatrices(armMat, this.gripObj.matrix);
    mesh.setMatrixAt(idx, this.tmpMat);
    if (flash) {
      mesh.setColorAt(idx, this.flashColor);
    } else {
      this.tmpColor.setHex(colorHex);
      mesh.setColorAt(idx, this.tmpColor);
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
    unitLookup?: Map<number, UnitInstance>,
  ): void {
    this.torsoM.castShadow = shadowsEnabled;
    this.shieldM.castShadow = shadowsEnabled;
    this.mountBodyM.castShadow = shadowsEnabled;

    let cTorso = 0, cHelm = 0, cPlume = 0, cCape = 0;
    let cArmL = 0, cArmR = 0, cLegL = 0, cLegR = 0;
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
        const initYaw = u.facing >= 0 ? Math.PI / 2 : -Math.PI / 2;
        st = {
          lastSeq: u.attackSeq,
          slashTimer: u.animState === 'attack' ? SLASH_DUR * (0.45 + ((u.uid * 17) % 10) * 0.04) : 0,
          lastHitFlash: 0,
          recoilTimer: 0,
          smoothYaw: initYaw,
          moveBlend: u.animState === 'move' ? 1 : 0,
          chargeBlend: u.isCharging ? 1 : 0,
          prevX: u.x,
          prevZ: u.z,
          deathVariant: u.uid % 3,
          breathOffset: (u.uid * 1.73) % (Math.PI * 2),
          yawInitialized: false,
        };
        this.animStates.set(u.uid, st);
      }

      if (!u.dead && u.attackSeq !== st.lastSeq) {
        st.lastSeq = u.attackSeq;
        st.slashTimer = SLASH_DUR;
      }
      if (!u.dead && u.hitFlashTimer > st.lastHitFlash + 0.03) {
        st.recoilTimer = RECOIL_DUR;
      }
      st.lastHitFlash = u.hitFlashTimer;
      if (st.slashTimer > 0) st.slashTimer = Math.max(0, st.slashTimer - dt);
      if (st.recoilTimer > 0) st.recoilTimer = Math.max(0, st.recoilTimer - dt);

      const dispX = u.x - st.prevX;
      const dispZ = u.z - st.prevZ;
      st.prevX = u.x;
      st.prevZ = u.z;

      const pal = getPalette(u.defId, u.modelId, u.team);
      const cls = classifyUnitVisual(u.defId, u.modelId);
      const isMounted = cls.mount !== 'none';
      const isWolf = cls.mount === 'wolf';
      const sc = Math.max(0.76, Math.min(1.5, u.scale));
      const flash = !u.dead && u.hitFlashTimer > 0;
      const chargeNow = !u.dead && (u.isCharging || (u.team === 'ally' && chargeOrderActive));
      const shieldBrace = !u.dead && u.team === 'ally' && shieldWallActive && cls.hasShield;
      const poseJitter = ((u.uid % 7) - 3) * 0.04;

      // Smoothly blend movement & charge weights (zero instant snapping!)
      const isMoving = !u.dead && u.animState === 'move';
      const blendRate = dt > 0 ? Math.min(1, dt * 8.5) : 1;
      st.moveBlend += ((isMoving ? 1 : 0) - st.moveBlend) * blendRate;
      st.chargeBlend += ((chargeNow ? 1 : 0) - st.chargeBlend) * blendRate;

      // Smooth 2D target/displacement yaw turning
      let desiredYaw = u.facing >= 0 ? Math.PI / 2 : -Math.PI / 2;
      if (!u.dead) {
        const tgt = u.targetUid !== null && unitLookup ? unitLookup.get(u.targetUid) : undefined;
        if (tgt && !tgt.dead && Math.hypot(tgt.x - u.x, tgt.z - u.z) > 0.2) {
          desiredYaw = Math.atan2(tgt.x - u.x, tgt.z - u.z);
        } else if (Math.hypot(dispX, dispZ) > 0.015) {
          desiredYaw = Math.atan2(dispX, dispZ);
        } else {
          desiredYaw += poseJitter * 0.5;
        }
      }
      const turnDiff = shortestAngleDiff(st.smoothYaw, desiredYaw);
      if (!u.dead) {
        if (!st.yawInitialized || dt === 0) {
          st.smoothYaw = desiredYaw;
          st.yawInitialized = true;
        } else {
          st.smoothYaw += turnDiff * Math.min(1, dt * 10);
        }
      }

      // Soft Gaussian ground contact shadow
      if (!u.dead) {
        const sScale = isMounted ? sc * 1.48 : sc * 0.94;
        this.rootObj.position.set(u.x, 0.03, u.z);
        this.rootObj.rotation.set(0, st.smoothYaw, 0);
        this.rootObj.scale.set(sScale, 1, isMounted ? sScale * 1.42 : sScale);
        this.rootObj.updateMatrix();
        cShadow = this.pushPart(this.shadowM, cShadow, 0, 0, 0, 0, 0, 0, 0xffffff, false);
      }

      // Living breathing & stride bob
      const phase = elapsed * (10.5 + st.chargeBlend * 5.0) + u.uid * 1.37;
      const breath = !u.dead ? Math.sin(elapsed * 2.8 + st.breathOffset) * 0.025 : 0;
      const bob = Math.abs(Math.sin(phase)) * (isMounted ? 0.14 : 0.075) * st.moveBlend;

      // Nonlinear 3-phase attack choreography (windup 0..0.28 -> whip strike 0.28..0.52 -> recovery 0.52..1.0)
      const slashActive = !u.dead && st.slashTimer > 0;
      const pSlash = slashActive ? 1 - st.slashTimer / SLASH_DUR : -1;
      let lungeFwd = 0;
      let torsoYaw = Math.sin(elapsed * 1.9 + st.breathOffset) * 0.04 + poseJitter;
      let torsoPitch = st.chargeBlend * 0.14 + Math.sin(phase * 2) * 0.03 * st.moveBlend;
      let armRX = -0.35 + breath * 1.4;
      let armRY = 0;
      let armRZ = 0.08;
      let armLX = cls.hasShield ? -0.58 : -0.25 - breath * 1.2;
      let armLY = cls.hasShield ? -0.32 : 0;
      let armLZ = cls.hasShield ? -0.18 : -0.08;
      let weaponPitch = 0.28;
      let weaponRoll = 0;

      if (slashActive) {
        let strikeCurve = 0; // -1 = full windup back, +1 = full follow-through forward
        if (pSlash < 0.28) {
          strikeCurve = -Math.sin((pSlash / 0.28) * Math.PI * 0.5);
        } else if (pSlash < 0.52) {
          const s = (pSlash - 0.28) / 0.24;
          const whip = 1 - Math.pow(1 - s, 3);
          strikeCurve = -1 + whip * 2.15;
          lungeFwd = whip * (isMounted ? 0.22 : 0.36);
        } else {
          const r = (pSlash - 0.52) / 0.48;
          const ease = 1 - Math.pow(r, 2);
          strikeCurve = 1.15 * ease;
          lungeFwd = (isMounted ? 0.22 : 0.36) * ease;
        }

        if (cls.weapon === 'bow') {
          // Archer raises left bow arm straight, draws right string arm back to cheek then snaps
          const draw = pSlash < 0.42 ? Math.sin((pSlash / 0.42) * Math.PI * 0.5) : 1 - Math.min(1, (pSlash - 0.42) / 0.18);
          armLX = -1.42;
          armLY = 0.10;
          armRX = -1.35 + draw * 0.52;
          armRY = -0.32 * draw;
          torsoYaw = -0.28 * draw;
        } else if (cls.weapon === 'lance') {
          // Couch & thrust war-lance forward
          torsoPitch += 0.14 * Math.max(0, strikeCurve);
          armRX = -1.18 + strikeCurve * 0.28;
          armRY = 0;
          weaponPitch = -0.35 + strikeCurve * 0.22;
        } else if (cls.weapon === 'staff') {
          // Raise & channel arcane bolt forward
          armRX = -1.55 + Math.max(0, strikeCurve) * 0.85;
          torsoPitch += 0.10 * Math.max(0, strikeCurve);
          weaponPitch = 0.42;
        } else if (u.comboIndex === 0) {
          // Overhead cleave
          torsoYaw = -strikeCurve * 0.45;
          torsoPitch += strikeCurve * 0.22;
          armRX = -1.85 + strikeCurve * 1.45;
          armRZ = 0.18;
          weaponPitch = 0.55;
        } else if (u.comboIndex === 1) {
          // Horizontal backhand sweep
          torsoYaw = strikeCurve * 0.72;
          armRX = -1.05;
          armRY = -strikeCurve * 1.15;
          armRZ = 0.35;
          weaponPitch = 0.92;
          weaponRoll = -0.6;
        } else {
          // Forward shield-bash & thrust
          torsoYaw = strikeCurve * 0.28;
          armRX = -0.95 - strikeCurve * 0.52;
          armLX = cls.hasShield ? -0.95 - Math.max(0, strikeCurve) * 0.45 : armLX;
          weaponPitch = 1.12;
        }
      } else {
        // Natural counter-phase arm swing during march / gallop
        const armStride = Math.sin(phase) * 0.58 * st.moveBlend;
        armRX += cls.weapon === 'lance' ? -0.58 : cls.weapon === 'bow' ? -0.78 : -armStride;
        armLX += cls.hasShield ? (shieldBrace ? -0.45 : armStride * 0.32) : armStride;
        if (cls.weapon === 'bow') {
          armLX = -1.12;
          armRX = -0.95;
        }
      }

      // Impact recoil spring
      const recoilP = st.recoilTimer > 0 && !u.dead ? Math.sin((st.recoilTimer / RECOIL_DUR) * Math.PI) : 0;
      if (recoilP > 0) {
        torsoPitch -= recoilP * 0.32;
        torsoYaw += recoilP * 0.25 * (u.uid % 2 === 0 ? 1 : -1);
        if (cls.hasShield) armLX -= recoilP * 0.45;
      }

      // Root transform: smooth turn-bank roll, lunge along heading, tumbling airborne launch, 3 ragdoll deaths
      let rootPitch = 0;
      let rootRoll = u.dead ? 0 : Math.max(-0.22, Math.min(0.22, -turnDiff * 0.35 * st.moveBlend));
      let rootY = u.y;
      let sink = 0;

      if (u.dead) {
        const collapse = Math.min(1, u.deathTimer / 0.34);
        const easeC = 1 - Math.pow(1 - collapse, 2);
        if (st.deathVariant === 0) {
          rootPitch = -easeC * (Math.PI * 0.49);
          rootRoll = ((u.uid % 3) - 1) * 0.22 * easeC;
        } else if (st.deathVariant === 1) {
          rootPitch = easeC * (Math.PI * 0.48);
          rootRoll = 0.28 * easeC;
        } else {
          rootPitch = -easeC * 0.35;
          rootRoll = (u.uid % 2 === 0 ? 1 : -1) * easeC * (Math.PI * 0.47);
        }
        if (u.deathTimer > 3.5) {
          sink = (u.deathTimer - 3.5) * 0.65;
        }
        rootY = Math.max(-0.5, u.y - sink + (1 - easeC) * 0.16);
      } else if (u.isAirborneKnockback) {
        rootPitch = elapsed * 13.5 + u.uid;
        rootRoll = Math.sin(elapsed * 9.5 + u.uid) * 0.9;
      } else {
        rootPitch = st.chargeBlend * 0.11 - recoilP * 0.18;
      }

      const fwdX = Math.sin(st.smoothYaw) * (lungeFwd - recoilP * 0.20);
      const fwdZ = Math.cos(st.smoothYaw) * (lungeFwd - recoilP * 0.20);
      this.rootObj.position.set(u.x + fwdX, rootY + bob, u.z + fwdZ);
      this.rootObj.rotation.order = 'YXZ';
      this.rootObj.rotation.set(rootPitch, st.smoothYaw, rootRoll);
      this.rootObj.scale.setScalar(sc);
      this.rootObj.updateMatrix();

      const riderY = isMounted ? (isWolf ? 0.92 : 1.24) : 0.62;
      const riderZ = isMounted ? -0.06 : 0;

      // Mount (True 4-beat asymmetric warhorse gallop + rearing surge on lance impact!)
      if (isMounted) {
        const mScale = isWolf ? 0.72 : 1.0;
        const gallopPitch = Math.sin(phase - 0.5) * (0.09 + st.chargeBlend * 0.06) * st.moveBlend;
        const rearSurge = slashActive && pSlash >= 0.25 && pSlash < 0.58 ? -0.22 : 0;
        const mPitch = gallopPitch + rearSurge + st.chargeBlend * 0.06;
        const amp = (0.58 + st.chargeBlend * 0.34) * st.moveBlend;

        const flRot = u.dead ? -0.45 : Math.sin(phase) * amp;
        const frRot = u.dead ? 0.32 : Math.sin(phase + Math.PI * 0.28) * amp;
        const blRot = u.dead ? -0.35 : Math.sin(phase + Math.PI * 1.05) * amp * 0.92;
        const brRot = u.dead ? 0.42 : Math.sin(phase + Math.PI * 1.33) * amp * 0.92;
        const neckBob = u.dead ? 0.18 : -Math.sin(phase - 0.8) * 0.14 * st.moveBlend + rearSurge * 0.45;

        cMBody = this.pushPart(this.mountBodyM, cMBody, 0, 0, 0, mPitch, 0, 0, pal.mount, flash, mScale, mScale, mScale);
        if (!isWolf) {
          cMBard = this.pushPart(this.mountBardingM, cMBard, 0, 0, 0, mPitch, 0, 0, pal.cape, flash, mScale, mScale, mScale);
        }
        cMHead = this.pushPart(this.mountHeadM, cMHead, 0, 0, 0, mPitch + neckBob, 0, 0, pal.mount, flash, mScale, mScale, mScale);
        cMFL = this.pushPart(this.mountLegFL, cMFL, -0.22 * mScale, 0.86 * mScale, 0.50 * mScale, flRot, 0, 0, pal.mount, flash, mScale, mScale, mScale);
        cMFR = this.pushPart(this.mountLegFR, cMFR, 0.22 * mScale, 0.86 * mScale, 0.50 * mScale, frRot, 0, 0, pal.mount, flash, mScale, mScale, mScale);
        cMBL = this.pushPart(this.mountLegBL, cMBL, -0.22 * mScale, 0.86 * mScale, -0.54 * mScale, blRot, 0, 0, pal.mount, flash, mScale, mScale, mScale);
        cMBR = this.pushPart(this.mountLegBR, cMBR, 0.22 * mScale, 0.86 * mScale, -0.54 * mScale, brRot, 0, 0, pal.mount, flash, mScale, mScale, mScale);
      } else {
        // Articulated Legs with smooth blend & airborne/death splay
        const legSwing = u.dead
          ? 0.32
          : u.isAirborneKnockback
            ? Math.sin(elapsed * 22 + u.uid) * 0.85
            : Math.sin(phase) * 0.72 * st.moveBlend;
        const brace = !u.dead && st.moveBlend < 0.2 ? 0.14 : 0;
        cLegL = this.pushPart(this.legLM, cLegL, -0.14, 0.56, -brace * 0.5, legSwing + brace, 0, u.dead ? -0.25 : 0, pal.armor, flash);
        cLegR = this.pushPart(this.legRM, cLegR, 0.14, 0.56, brace * 0.5, -legSwing - brace, 0, u.dead ? 0.25 : 0, pal.armor, flash);
      }

      // Torso, Greathelm, Plume, Draped Cloak
      const torsoY = riderY + breath;
      cTorso = this.pushPart(this.torsoM, cTorso, 0, torsoY, riderZ, torsoPitch, torsoYaw, 0, pal.armor, flash);
      cHelm = this.pushPart(this.helmM, cHelm, 0, torsoY + 0.60, riderZ + torsoPitch * 0.22, torsoPitch * 0.7, torsoYaw, 0, pal.trim, flash);
      cPlume = this.pushPart(this.plumeM, cPlume, 0, torsoY + 0.94, riderZ + torsoPitch * 0.22, torsoPitch * 0.5 + Math.sin(phase * 2) * 0.08 * st.moveBlend, torsoYaw, 0, pal.plume, flash);
      if (cls.hasCape) {
        const capeTilt = 0.08 + st.moveBlend * 0.12 + st.chargeBlend * 0.12 + Math.sin(elapsed * 6.2 + u.uid) * (0.04 + st.moveBlend * 0.05);
        cCape = this.pushPart(this.capeM, cCape, 0, torsoY + 0.52, riderZ - 0.17, capeTilt, torsoYaw * 0.35, 0, pal.cape, flash);
      }

      // Articulated Left & Right Arms (parented to unit root, shifted with torsoYaw)
      const sinT = Math.sin(torsoYaw);
      const cosT = Math.cos(torsoYaw);
      const shoulderY = torsoY + 0.48;
      const shOff = 0.34;
      const lx = cosT * shOff;
      const lz = riderZ - sinT * shOff;
      const rx = -cosT * shOff;
      const rz = riderZ + sinT * shOff;

      if (u.dead) {
        armLX = -0.25;
        armLZ = -0.65;
        armRX = 0.18;
        armRZ = 0.68;
      } else if (u.isAirborneKnockback) {
        armLX = -1.6 + Math.sin(elapsed * 20 + u.uid) * 0.6;
        armRX = -1.6 - Math.sin(elapsed * 20 + u.uid) * 0.6;
      }

      // Note: unit facing +Z -> +X is left shoulder (shield), -X is right shoulder (weapon)
      cArmL = this.pushArm(this.armLM, cArmL, this.tmpArmLMat, lx, shoulderY, lz, armLX, armLY + torsoYaw, armLZ, pal.armor, flash);
      cArmR = this.pushArm(this.armRM, cArmR, this.tmpArmRMat, rx, shoulderY, rz, armRX, armRY + torsoYaw, armRZ, pal.armor, flash);

      // Hand-attached Shield (glued directly to Left gauntlet wrist!)
      if (cls.hasShield) {
        const shRotY = shieldBrace ? 0.06 : -0.35;
        cShield = this.pushHandAttachment(this.shieldM, cShield, this.tmpArmLMat, 0.04, 0.04, 0.08, 0.35, shRotY, 0, pal.shield, flash);
      }

      // Hand-attached Weapons (glued directly to Right gauntlet wrist, Bow on Left hand!)
      if (cls.weapon === 'sword') {
        cSword = this.pushHandAttachment(this.swordM, cSword, this.tmpArmRMat, 0, 0, 0, weaponPitch, 0, weaponRoll, pal.weapon, flash);
      } else if (cls.weapon === 'halberd') {
        cHalberd = this.pushHandAttachment(this.halberdM, cHalberd, this.tmpArmRMat, 0, -0.18, 0, weaponPitch * 0.8, 0, weaponRoll * 0.5, pal.weapon, flash);
      } else if (cls.weapon === 'axe') {
        cAxe = this.pushHandAttachment(this.axeM, cAxe, this.tmpArmRMat, 0, 0, 0, weaponPitch, 0, weaponRoll, pal.weapon, flash);
      } else if (cls.weapon === 'dualaxe') {
        cAxe = this.pushHandAttachment(this.axeM, cAxe, this.tmpArmRMat, 0, 0, 0, weaponPitch, 0, weaponRoll, pal.weapon, flash);
        cAxe = this.pushHandAttachment(this.axeM, cAxe, this.tmpArmLMat, 0, 0, 0, weaponPitch - 0.12, 0, -weaponRoll, pal.weapon, flash);
      } else if (cls.weapon === 'lance') {
        cLance = this.pushHandAttachment(this.lanceM, cLance, this.tmpArmRMat, -0.04, 0.04, 0.02, weaponPitch + 0.95, 0, 0, pal.weapon, flash);
      } else if (cls.weapon === 'bow') {
        cBow = this.pushHandAttachment(this.bowM, cBow, this.tmpArmLMat, 0, 0.02, 0.04, 1.35, 0, 0, pal.weapon, flash);
      } else if (cls.weapon === 'staff') {
        cStaff = this.pushHandAttachment(this.staffM, cStaff, this.tmpArmRMat, 0, -0.22, 0, weaponPitch, 0, 0, pal.weapon, flash);
      }

      // Tall fluttering swallowtail regiment standard banner for squad captains
      if (u.hasBanner && !u.dead) {
        const wave = Math.sin(elapsed * 6.5 + u.uid) * 0.22;
        cBPole = this.pushPart(this.bannerPoleM, cBPole, -0.28, torsoY - 0.1, riderZ - 0.26, -0.04, 0, 0, this.finialColor, false);
        cBCloth = this.pushPart(this.bannerClothM, cBCloth, -0.28, torsoY + 2.74, riderZ - 0.30, -0.04, wave, 0, pal.banner, false);
      }
    }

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
    finalize(this.armLM, cArmL);
    finalize(this.armRM, cArmR);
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
    zero(this.armLM); zero(this.armRM); zero(this.legLM); zero(this.legRM);
    zero(this.swordM); zero(this.halberdM); zero(this.axeM); zero(this.lanceM);
    zero(this.bowM); zero(this.staffM); zero(this.shieldM);
    zero(this.mountBodyM); zero(this.mountBardingM); zero(this.mountHeadM);
    zero(this.mountLegFL); zero(this.mountLegFR); zero(this.mountLegBL); zero(this.mountLegBR);
    zero(this.bannerPoleM); zero(this.bannerClothM); zero(this.shadowM);
  }

  public dispose(): void {
    for (const g of Object.values(this.geos)) g.dispose();
    for (const m of this.mats) m.dispose();
    for (const t of this.textures) t.dispose();
  }
}

/** Shared articulated portrait preview matching the 3D battlefield soldiers 1:1 */
export function createInstancedPortraitPreview(def: UnitDefinition): THREE.Group {
  const root = new THREE.Group();
  const pal = getPalette(def.id, def.modelId, 'ally');
  const cls = classifyUnitVisual(def.id, def.modelId);
  const geos = buildSculptedGeos();

  const armorMat = new THREE.MeshStandardMaterial({ color: pal.armor, metalness: 0.56, roughness: 0.36, envMapIntensity: 0.72 });
  const trimMat = new THREE.MeshStandardMaterial({ color: pal.trim, metalness: 0.72, roughness: 0.28, envMapIntensity: 0.85 });
  const plumeMat = new THREE.MeshStandardMaterial({ color: pal.plume, metalness: 0.06, roughness: 0.86 });
  const capeMat = new THREE.MeshStandardMaterial({ color: pal.cape, metalness: 0.06, roughness: 0.86, side: THREE.DoubleSide });
  const weaponMat = new THREE.MeshStandardMaterial({ color: pal.weapon, metalness: 0.72, roughness: 0.28, envMapIntensity: 0.85 });
  const shieldMat = new THREE.MeshStandardMaterial({ color: pal.shield, metalness: 0.56, roughness: 0.34 });
  const mountMat = new THREE.MeshStandardMaterial({ color: pal.mount, metalness: 0.06, roughness: 0.80 });

  const isMounted = cls.mount !== 'none';
  const isWolf = cls.mount === 'wolf';
  const riderY = isMounted ? (isWolf ? 0.92 : 1.24) : 0.62;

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
    for (const [lx, lz] of [[-0.22, 0.50], [0.22, 0.50], [-0.22, -0.54], [0.22, -0.54]]) {
      const ml = new THREE.Mesh(geos.mountLeg, mountMat);
      ml.position.set(lx * ms, 0.86 * ms, lz * ms);
      ml.scale.setScalar(ms);
      root.add(ml);
    }
  } else {
    const lL = new THREE.Mesh(geos.leg, armorMat); lL.position.set(-0.14, 0.56, 0);
    const lR = new THREE.Mesh(geos.leg, armorMat); lR.position.set(0.14, 0.56, 0);
    root.add(lL, lR);
  }

  const torso = new THREE.Mesh(geos.torso, armorMat); torso.position.set(0, riderY, 0);
  const helm = new THREE.Mesh(geos.helm, trimMat); helm.position.set(0, riderY + 0.60, 0);
  const plume = new THREE.Mesh(geos.plume, plumeMat); plume.position.set(0, riderY + 0.94, 0);
  root.add(torso, helm, plume);
  if (cls.hasCape) {
    const cape = new THREE.Mesh(geos.cape, capeMat);
    cape.position.set(0, riderY + 0.52, -0.17);
    cape.rotation.x = 0.14;
    root.add(cape);
  }

  const armL = new THREE.Group();
  armL.position.set(0.34, riderY + 0.48, 0);
  armL.rotation.set(cls.weapon === 'bow' ? -1.12 : cls.hasShield ? -0.58 : -0.25, cls.hasShield ? -0.32 : 0, -0.12);
  armL.add(new THREE.Mesh(geos.arm, armorMat));

  const armR = new THREE.Group();
  armR.position.set(-0.34, riderY + 0.48, 0);
  armR.rotation.set(cls.weapon === 'lance' ? -0.95 : -0.45, 0, 0.08);
  armR.add(new THREE.Mesh(geos.arm, armorMat));

  if (cls.hasShield) {
    const sh = new THREE.Mesh(geos.shield, shieldMat);
    sh.position.set(0.04, HAND_GRIP_Y + 0.04, HAND_GRIP_Z + 0.08);
    sh.rotation.set(0.35, -0.35, 0);
    armL.add(sh);
  }

  if (cls.weapon === 'bow') {
    const w = new THREE.Mesh(geos.bow, weaponMat);
    w.position.set(0, HAND_GRIP_Y + 0.02, HAND_GRIP_Z + 0.04);
    w.rotation.x = 1.35;
    armL.add(w);
  } else {
    const weapGeo =
      cls.weapon === 'halberd' ? geos.halberd
      : cls.weapon === 'axe' || cls.weapon === 'dualaxe' ? geos.axe
      : cls.weapon === 'lance' ? geos.lance
      : cls.weapon === 'staff' ? geos.staff
      : geos.sword;
    const w = new THREE.Mesh(weapGeo, weaponMat);
    w.position.set(0, HAND_GRIP_Y + (cls.weapon === 'halberd' || cls.weapon === 'staff' ? -0.18 : 0), HAND_GRIP_Z);
    w.rotation.x = cls.weapon === 'lance' ? 1.15 : 0.28;
    armR.add(w);
    if (cls.weapon === 'dualaxe') {
      const w2 = new THREE.Mesh(geos.axe, weaponMat);
      w2.position.set(0, HAND_GRIP_Y, HAND_GRIP_Z);
      w2.rotation.x = 0.25;
      armL.add(w2);
    }
  }

  root.add(armL, armR);
  return root;
}
