import { ArmorType, DamageType, RuneItem, TraitId, UnitDefinition, UnitStats, GlobalRunMods } from './types';

/** 4x4+ damage type vs armor type multiplier matrix */
export const COUNTER_MATRIX: Record<DamageType, Record<ArmorType, number>> = {
  physical: {
    light: 1.2,
    heavy: 0.8,
    behemoth: 0.95,
    magic: 1.15,
    building: 0.9,
  },
  magic: {
    light: 1.05,
    heavy: 1.35,
    behemoth: 1.05,
    magic: 0.7,
    building: 0.9,
  },
  siege: {
    light: 0.85,
    heavy: 1.45,
    behemoth: 1.3,
    magic: 1.1,
    building: 1.6,
  },
  true: {
    light: 1.0,
    heavy: 1.0,
    behemoth: 1.0,
    magic: 1.0,
    building: 1.0,
  },
};

export const ARMOR_TYPE_LABELS: Record<ArmorType, string> = {
  light: '轻甲',
  heavy: '重甲',
  behemoth: '巨兽',
  magic: '魔甲',
  building: '建筑',
};

export const DAMAGE_TYPE_LABELS: Record<DamageType, string> = {
  physical: '物理',
  magic: '魔法',
  siege: '攻城',
  true: '真实',
};

/** Physical damage reduction multiplier from armor after shred */
export function calcArmorMultiplier(armor: number, shred = 0): number {
  const eff = Math.max(0, armor - shred);
  return 100 / (100 + eff);
}

/** Magic damage reduction multiplier from magic resistance */
export function calcMagicResMultiplier(magicRes: number): number {
  const eff = Math.max(0, magicRes);
  return 100 / (100 + eff);
}

export function getCounterMultiplier(damageType: DamageType, armorType: ArmorType): number {
  return COUNTER_MATRIX[damageType][armorType] ?? 1.0;
}

/** Full hit damage formula */
export function calcDamage(params: {
  rawAttack: number;
  damageType: DamageType;
  targetArmorType: ArmorType;
  targetArmor: number;
  targetArmorShred?: number;
  targetMagicRes: number;
  attackerTraits?: TraitId[];
  targetTraits?: TraitId[];
  isMelee?: boolean;
  isCrit?: boolean;
  critMult?: number;
  bonusMult?: number;
}): number {
  const {
    rawAttack,
    damageType,
    targetArmorType,
    targetArmor,
    targetArmorShred = 0,
    targetMagicRes,
    attackerTraits = [],
    targetTraits = [],
    isMelee = false,
    isCrit = false,
    critMult = 1.75,
    bonusMult = 1.0,
  } = params;

  let dmg = rawAttack * bonusMult;
  dmg *= getCounterMultiplier(damageType, targetArmorType);

  if (damageType === 'physical' || damageType === 'siege') {
    dmg *= calcArmorMultiplier(targetArmor, targetArmorShred);
  } else if (damageType === 'magic') {
    dmg *= calcMagicResMultiplier(targetMagicRes);
  }

  // 【攻城破坏】对建筑额外 1.65×
  if (targetArmorType === 'building' && attackerTraits.includes('siege_breaker')) {
    dmg *= 1.65;
  }

  // 【铁壁】正面物理伤害减免 25%
  if (isMelee && (damageType === 'physical' || damageType === 'siege') && targetTraits.includes('iron_wall')) {
    dmg *= 0.75;
  }

  if (isCrit) {
    dmg *= critMult;
  }

  return Math.max(1, Math.round(dmg));
}

export function calcKnockbackDistance(attackerKnockback: number, targetMass: number, targetTraits: TraitId[]): number {
  if (targetTraits.includes('behemoth_unstoppable')) return 0;
  return Math.max(0, (attackerKnockback - targetMass) * 0.12);
}

/** Check whether an attacker can hit an airborne target */
export function canAttackTarget(attackerRange: number, attackerTraits: TraitId[], targetTraits: TraitId[]): boolean {
  if (!targetTraits.includes('airborne')) return true;
  if (attackerTraits.includes('airborne')) return true;
  return attackerRange >= 4.5;
}

/** Compute effective unit stats after star upgrade, runes, and global run modifiers */
export function computeEffectiveUnitStats(
  def: UnitDefinition,
  starLevel: number,
  runes: RuneItem[],
  mods: GlobalRunMods,
): { stats: UnitStats; traits: TraitId[]; squadCount: number; dps: number; ehpPhys: number; ehpMagic: number; squadPower: number } {
  const starHpMult = 1 + (starLevel - 1) * 0.24;
  const starAtkMult = 1 + (starLevel - 1) * 0.22;
  const starArmorAdd = (starLevel - 1) * 6;
  const starMrAdd = (starLevel - 1) * 4;

  let hpPct = mods.hpPct;
  let atkPct = mods.atkPct;
  let atkSpeedPct = mods.atkSpeedPct;
  let armorFlat = mods.armorFlat + starArmorAdd;
  let magicResFlat = starMrAdd;
  let critFlat = mods.critFlat;

  const traitSet = new Set<TraitId>(def.traits);
  for (const rune of runes) {
    hpPct += rune.hpPct;
    atkPct += rune.atkPct;
    atkSpeedPct += rune.atkSpeedPct;
    armorFlat += rune.armorFlat;
    magicResFlat += rune.magicResFlat;
    critFlat += rune.critChanceFlat;
    if (rune.traitId) traitSet.add(rune.traitId);
    if (rune.extraTraitId) traitSet.add(rune.extraTraitId);
  }

  const traits = Array.from(traitSet);
  const bonusMass = traits.includes('behemoth_unstoppable') && !def.traits.includes('behemoth_unstoppable') ? 60 : 0;

  const stats: UnitStats = {
    maxHp: Math.round(def.stats.maxHp * starHpMult * (1 + hpPct)),
    attack: Math.round(def.stats.attack * starAtkMult * (1 + atkPct)),
    attackSpeed: Number((def.stats.attackSpeed * (1 + atkSpeedPct)).toFixed(2)),
    range: def.stats.range,
    moveSpeed: def.stats.moveSpeed,
    armor: Math.round(def.stats.armor + armorFlat),
    magicRes: Math.round(def.stats.magicRes + magicResFlat),
    critChance: Math.min(0.85, Number((def.stats.critChance + critFlat).toFixed(3))),
    critMult: def.stats.critMult,
    knockback: def.stats.knockback,
    mass: def.stats.mass + bonusMass,
    aoeRadius: def.stats.aoeRadius,
    projectileSpeed: def.stats.projectileSpeed,
    flightHeight: def.stats.flightHeight,
  };

  const expectedCrit = 1 + stats.critChance * (stats.critMult - 1);
  const dps = Math.round(stats.attack * stats.attackSpeed * expectedCrit);
  const ehpPhys = Math.round(stats.maxHp / calcArmorMultiplier(stats.armor));
  const ehpMagic = Math.round(stats.maxHp / calcMagicResMultiplier(stats.magicRes));
  const squadCount = def.isMythic ? def.squadCount : def.squadCount + (def.tier <= 2 ? mods.squadBonus : 0);
  const avgEhp = (ehpPhys + ehpMagic) * 0.5;
  const squadPower = Math.round(squadCount * (avgEhp * 0.12 + dps * 2.2) * (1 + traits.length * 0.08));

  return { stats, traits, squadCount, dps, ehpPhys, ehpMagic, squadPower };
}

export function calcUpgradeCost(def: UnitDefinition, currentStar: number): { gold: number; soul: number } {
  const baseGold = Math.max(45, Math.round(def.costGold * 1.4));
  const baseSoul = Math.max(8, Math.round((def.costSoul + 6) * 1.3));
  if (currentStar <= 10) {
    return {
      gold: Math.round(baseGold * Math.pow(1.48, currentStar - 1)),
      soul: Math.round(baseSoul * Math.pow(1.42, currentStar - 1)),
    };
  }
  const extra = currentStar - 10;
  return {
    gold: Math.round(baseGold * Math.pow(1.48, 9) * (1 + extra * 0.28)),
    soul: Math.round(baseSoul * Math.pow(1.42, 9) * (1 + extra * 0.24)),
  };
}
