import { TraitId, UnitInstance } from './types';

/** Compute dynamic attack speed bonus from blood_frenzy, undying_will, aura, and slow */
export function getEffectiveAttackSpeed(u: UnitInstance): number {
  let mult = 1 + u.auraAtkSpeedBonus;

  if (u.traits.includes('blood_frenzy')) {
    const missingPct = Math.max(0, 1 - u.hp / Math.max(1, u.maxHp));
    const steps = Math.floor(missingPct * 10);
    mult += steps * 0.12;
  }

  if (u.buffs.undyingTimer > 0) {
    mult += 0.5;
  }

  if (u.buffs.slowTimer > 0) {
    mult *= 0.8;
  }

  return Math.max(0.25, u.attackSpeed * mult);
}

/** Compute dynamic move speed accounting for frost slow */
export function getEffectiveMoveSpeed(u: UnitInstance): number {
  if (u.buffs.stunTimer > 0) return 0;
  let speed = u.moveSpeed;
  if (u.buffs.slowTimer > 0) speed *= 0.65;
  return speed;
}

/** Compute blood_frenzy lifesteal fraction */
export function getLifestealFraction(u: UnitInstance): number {
  if (!u.traits.includes('blood_frenzy')) return 0;
  const missingPct = Math.max(0, 1 - u.hp / Math.max(1, u.maxHp));
  const steps = Math.floor(missingPct * 10);
  return Math.min(0.45, steps * 0.04);
}

/** Compute execute bonus true damage if target below 28% HP */
export function getExecuteBonusDamage(attacker: UnitInstance, targetHp: number, targetMaxHp: number): number {
  if (!attacker.traits.includes('execute')) return 0;
  if (targetHp / Math.max(1, targetMaxHp) >= 0.28) return 0;
  return Math.round(attacker.attack * 0.55);
}

/** Check thorns reflection amount when melee hit lands */
export function getThornsReflect(defenderTraits: TraitId[], isMelee: boolean, dealtDamage: number): number {
  if (!isMelee || !defenderTraits.includes('thorns') || dealtDamage <= 0) return 0;
  return Math.max(1, Math.round(dealtDamage * 0.22));
}

/** Apply armor sunder stack on defender */
export function applyArmorSunder(target: UnitInstance): void {
  target.buffs.armorShredStacks = Math.min(5, target.buffs.armorShredStacks + 1);
  target.buffs.armorShredTimer = 6.0;
}

/** Apply frost slow on defender */
export function applyFrostSlow(target: UnitInstance): void {
  target.buffs.slowTimer = Math.max(target.buffs.slowTimer, 2.5);
}

/** Apply dragon breath burn DoT */
export function applyDragonBurn(target: UnitInstance, sourceTeam: UnitInstance['team']): void {
  target.buffs.burnTimer = 3.0;
  target.buffs.burnDps = Math.min(140, Math.max(target.buffs.burnDps, target.maxHp * 0.03));
  target.buffs.burnSourceTeam = sourceTeam;
}

/** Calculate drop rate & gold bounty multipliers when killer has treasure_hunter */
export function getTreasureHunterBonus(killerTraits: TraitId[]): { dropMult: number; goldMult: number } {
  if (!killerTraits.includes('treasure_hunter')) return { dropMult: 1.0, goldMult: 1.0 };
  return { dropMult: 1.6, goldMult: 1.35 };
}
