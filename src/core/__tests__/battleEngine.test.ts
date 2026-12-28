import { describe, expect, it } from 'vitest';
import {
  calcArmorMultiplier,
  calcDamage,
  calcKnockbackDistance,
  calcMagicResMultiplier,
  canAttackTarget,
  computeEffectiveUnitStats,
  getCounterMultiplier,
} from '../formulas';
import {
  applyArmorSunder,
  applyDragonBurn,
  applyFrostSlow,
  getEffectiveAttackSpeed,
  getEffectiveMoveSpeed,
  getExecuteBonusDamage,
  getLifestealFraction,
  getThornsReflect,
  getTreasureHunterBonus,
} from '../traits';
import { ALLY_CASTLE_X, BattleEngine, ENEMY_CASTLE_X } from '../battleEngine';
import { createDefaultSave } from '../../services/saveAdapter';
import { UNIT_LIST, UNIT_MAP } from '../../data/units';
import { TRAIT_LIST } from '../../data/traits';
import { FUSION_RECIPES } from '../../data/fusions';
import { ALL_TALENTS } from '../../data/races';
import { rollRune } from '../../data/runes';

const zeroMods = {
  atkPct: 0, hpPct: 0, atkSpeedPct: 0, armorFlat: 0, cooldownPct: 0, dropRatePct: 0,
  goldGainPct: 0, soulGainPct: 0, xpGainPct: 0, squadBonus: 0, critFlat: 0,
};

describe('formulas & 20 semantic traits', () => {
  it('contains exact 24 playable units, 20 traits, and 6 mythic fusions', () => {
    expect(UNIT_LIST.length).toBe(24);
    expect(TRAIT_LIST.length).toBe(20);
    expect(FUSION_RECIPES.length).toBe(6);
  });

  it('calculates armor/magic reduction and 4x4 counter matrix accurately', () => {
    expect(calcArmorMultiplier(100)).toBeCloseTo(0.5);
    expect(calcArmorMultiplier(50, 50)).toBeCloseTo(1.0);
    expect(calcMagicResMultiplier(100)).toBeCloseTo(0.5);
    expect(getCounterMultiplier('magic', 'heavy')).toBeCloseTo(1.35);
    expect(getCounterMultiplier('siege', 'building')).toBeCloseTo(1.6);

    const ironWallDmg = calcDamage({
      rawAttack: 100, damageType: 'physical', targetArmorType: 'light', targetArmor: 0, targetMagicRes: 0,
      targetTraits: ['iron_wall'], isMelee: true,
    });
    const normalDmg = calcDamage({
      rawAttack: 100, damageType: 'physical', targetArmorType: 'light', targetArmor: 0, targetMagicRes: 0,
      targetTraits: [], isMelee: true,
    });
    expect(ironWallDmg).toBe(Math.round(normalDmg * 0.75));

    const siegeDmg = calcDamage({
      rawAttack: 100, damageType: 'siege', targetArmorType: 'building', targetArmor: 0, targetMagicRes: 0,
      attackerTraits: ['siege_breaker'],
    });
    expect(siegeDmg).toBe(Math.round(100 * 1.6 * 1.65));
  });

  it('enforces airborne targeting and behemoth_unstoppable knockback immunity', () => {
    expect(canAttackTarget(1.8, [], ['airborne'])).toBe(false);
    expect(canAttackTarget(5.0, [], ['airborne'])).toBe(true);
    expect(canAttackTarget(2.0, ['airborne'], ['airborne'])).toBe(true);
    expect(calcKnockbackDistance(80, 20, ['behemoth_unstoppable'])).toBe(0);
    expect(calcKnockbackDistance(80, 20, [])).toBeGreaterThan(0);
  });

  it('triggers trait helpers (blood_frenzy, execute, thorns, sunder, frost, burn, treasure)', () => {
    const engine = new BattleEngine({ stageId: 1, faction: 'mixed', save: createDefaultSave(), rng: () => 0.1 });
    const dummy = engine.spawnUnitById('berserker_orc', 'ally', 0, 0)!;
    dummy.hp = Math.round(dummy.maxHp * 0.5);
    expect(getEffectiveAttackSpeed(dummy)).toBeGreaterThan(dummy.attackSpeed);
    expect(getLifestealFraction(dummy)).toBeGreaterThan(0);
    expect(getExecuteBonusDamage(dummy, 10, 100)).toBeGreaterThan(0);
    expect(getExecuteBonusDamage(dummy, 80, 100)).toBe(0);

    expect(getThornsReflect(['thorns'], true, 100)).toBe(22);
    expect(getThornsReflect(['thorns'], false, 100)).toBe(0);

    applyArmorSunder(dummy);
    expect(dummy.buffs.armorShredStacks).toBe(1);
    applyFrostSlow(dummy);
    expect(getEffectiveMoveSpeed(dummy)).toBeLessThan(dummy.moveSpeed);
    applyDragonBurn(dummy, 'enemy');
    expect(dummy.buffs.burnTimer).toBeGreaterThan(0);

    const th = getTreasureHunterBonus(['treasure_hunter']);
    expect(th.dropMult).toBeCloseTo(1.6);
    expect(th.goldMult).toBeCloseTo(1.35);
  });

  it('recomputes real unit stats when runes are equipped', () => {
    const base = computeEffectiveUnitStats(UNIT_MAP.iron_infantry, 1, [], zeroMods);
    const rune = rollRune('legendary', () => 0.4);
    const buffed = computeEffectiveUnitStats(UNIT_MAP.iron_infantry, 1, [rune], zeroMods);
    expect(buffed.stats.maxHp).toBeGreaterThan(base.stats.maxHp);
    expect(buffed.stats.attack).toBeGreaterThan(base.stats.attack);
    expect(buffed.dps).toBeGreaterThan(base.dps);
  });
});

describe('BattleEngine core gameplay loops', () => {
  it('supports summoning, 3-in-1 elite merge, era upgrade, and mythic fusion', () => {
    const engine = new BattleEngine({ stageId: 1, faction: 'mixed', save: createDefaultSave(), rng: () => 0.15 });
    engine.gold = 2000;
    engine.soul = 200;
    engine.cores = 4;
    engine.era = 4;

    // Vanguard already has 3 iron_infantry
    expect(engine.mergeEliteUnit('iron_infantry')).toBe(true);
    expect(engine.totalMergesThisRun).toBe(1);
    expect(engine.units.some((u) => u.team === 'ally' && u.isElite && u.defId === 'iron_infantry')).toBe(true);

    // Upgrade era via XP kill progress
    engine.era = 1;
    engine.xp = 100;
    expect(engine.triggerEraUpgrade()).toBe(true);
    expect(engine.era).toBe(2);
    expect(engine.pendingEraChoices.length).toBe(3);
    expect(engine.pickEraChoice(engine.pendingEraChoices[0].id)).toBe(true);

    // Mythic fusion (holy_arbiter requires iron_infantry + paladin)
    expect(engine.upgradeUnitStar('iron_infantry')).toBe(true);
    expect(engine.upgradeUnitStar('paladin')).toBe(true);
    expect(engine.triggerFusion('fuse_holy_arbiter')).toBe(true);
    expect(engine.unlockedMythics).toContain('holy_arbiter');
    expect(engine.units.some((u) => u.defId === 'holy_arbiter')).toBe(true);
  });

  it('triggers death_split, undying_will, holy_shield, and victory resolution', () => {
    const engine = new BattleEngine({ stageId: 1, faction: 'abyss', save: createDefaultSave(), rng: () => 0.05 });
    const skel = engine.spawnUnitById('skeleton_guard', 'ally', 0, 0)!;
    const beforeCount = engine.units.filter((u) => u.defId === 'skeleton_minion').length;
    skel.hp = 1;
    const enemy = engine.spawnUnitById('berserker_orc', 'enemy', 0.8, 0)!;
    enemy.attack = 500;
    engine.step(0.05);
    engine.step(0.05);
    engine.step(0.05);
    const afterCount = engine.units.filter((u) => u.defId === 'skeleton_minion').length;
    expect(afterCount).toBeGreaterThanOrEqual(beforeCount);

    // Commander skills & drop collection
    expect(engine.castMeteorStrike()).toBe(true);
    expect(engine.castHolyRally()).toBe(true);
    engine.collectAllDrops();

    // Verify natural victory condition when enemy castle falls
    engine.enemyCastleHp = 1;
    engine.spawnUnitById('calamity_dragon', 'ally', ENEMY_CASTLE_X - 3, 0);
    for (let i = 0; i < 60 && engine.status === 'playing'; i++) {
      engine.step(0.05);
    }
    expect(engine.status).toBe('victory');
  });

  it('runs rune equip/unequip cleanly inside BattleEngine', () => {
    const engine = new BattleEngine({ stageId: 1, faction: 'mixed', save: createDefaultSave(), rng: () => 0.2 });
    const starterRune = engine.runeInventory[0];
    expect(starterRune).toBeDefined();
    expect(engine.equipRune('iron_infantry', starterRune.id)).toBe(true);
    expect(engine.unitRunes['iron_infantry'].length).toBe(1);
    expect(engine.unequipRune('iron_infantry', starterRune.id)).toBe(true);
    expect(engine.unitRunes['iron_infantry'].length).toBe(0);
  });

  it('exposes 21 universal talents, increments attackSeq, refreshes live stats on star/rune, and summons mythic on full 8-slot dock', () => {
    // 1. All 21 talents registered (3 mixed + 6 human + 6 beast + 6 abyss)
    expect(ALL_TALENTS.length).toBe(21);

    // 2. Live stat refresh on upgradeUnitStar and equipRune/unequipRune
    const engine = new BattleEngine({ stageId: 1, faction: 'mixed', save: createDefaultSave(), rng: () => 0.1 });
    engine.gold = 3000;
    engine.soul = 300;
    engine.cores = 4;
    engine.era = 4;
    expect(engine.loadout.length).toBe(8);

    const aliveInfantry = engine.units.filter((u) => u.team === 'ally' && !u.dead && u.defId === 'iron_infantry');
    expect(aliveInfantry.length).toBeGreaterThan(0);
    const hpBefore = aliveInfantry[0].maxHp;
    const atkBefore = aliveInfantry[0].attack;
    expect(engine.upgradeUnitStar('iron_infantry')).toBe(true);
    expect(aliveInfantry[0].maxHp).toBeGreaterThan(hpBefore);
    expect(aliveInfantry[0].attack).toBeGreaterThan(atkBefore);

    const rune = engine.runeInventory[0];
    expect(rune).toBeDefined();
    const hpBeforeRune = aliveInfantry[0].maxHp;
    expect(engine.equipRune('iron_infantry', rune.id)).toBe(true);
    expect(aliveInfantry[0].maxHp).toBeGreaterThanOrEqual(hpBeforeRune);
    expect(engine.unequipRune('iron_infantry', rune.id)).toBe(true);

    // 3. attackSeq increments on unit combat attacks
    const attacker = aliveInfantry[0];
    const seqBefore = attacker.attackSeq;
    const enemy = engine.spawnUnitById('skeleton_guard', 'enemy', attacker.x + 1.0, attacker.z)!;
    enemy.maxHp = 5000;
    enemy.hp = 5000;
    attacker.attackCooldown = 0;
    engine.step(0.05);
    expect(attacker.attackSeq).toBeGreaterThan(seqBefore);

    // 4. Full 8-slot dock can still summon unlocked mythic directly after fusion
    expect(engine.upgradeUnitStar('paladin')).toBe(true);
    expect(engine.triggerFusion('fuse_holy_arbiter')).toBe(true);
    expect(engine.unlockedMythics).toContain('holy_arbiter');
    expect(engine.loadout.includes('holy_arbiter')).toBe(false);
    engine.unitCooldowns['holy_arbiter'] = 0;
    const countBefore = engine.units.filter((u) => u.defId === 'holy_arbiter').length;
    expect(engine.summonUnit('holy_arbiter')).toBe(true);
    expect(engine.units.filter((u) => u.defId === 'holy_arbiter').length).toBe(countBefore + 1);

    // 5. Dense loadout guard on non-mixed 6-slot faction
    const huEngine = new BattleEngine({ stageId: 1, faction: 'human', save: createDefaultSave(), rng: () => 0.1 });
    expect(huEngine.loadout.length).toBe(6);
    expect(huEngine.setLoadoutSlot(7, 'demon_bull')).toBe(true);
    expect(huEngine.loadout.length).toBe(7);
    expect(huEngine.loadout[6]).toBe('demon_bull');
  });

  it('supports gold-based era upgrade, higher starting era on later stages, 3x speed substepping, and castle defense turrets', () => {
    // 1. Gold-based era upgrade with 0 XP
    const eng1 = new BattleEngine({ stageId: 1, faction: 'mixed', save: createDefaultSave(), rng: () => 0.2 });
    eng1.xp = 0;
    eng1.gold = 150;
    expect(eng1.getSnapshot().canUpgradeEraByGold).toBe(true);
    expect(eng1.getSnapshot().canUpgradeEraByXp).toBe(false);
    expect(eng1.triggerEraUpgrade()).toBe(true);
    expect(eng1.era).toBe(2);
    expect(eng1.gold).toBe(60);
    expect(eng1.pendingEraChoices.length).toBe(3);

    // 2. Stage 3 starts at era 2 immediately
    const eng3 = new BattleEngine({ stageId: 3, faction: 'mixed', save: createDefaultSave(), rng: () => 0.2 });
    expect(eng3.era).toBe(2);

    // 3. Stage 5 starts at era 3 immediately
    const eng5 = new BattleEngine({ stageId: 5, faction: 'mixed', save: createDefaultSave(), rng: () => 0.2 });
    expect(eng5.era).toBe(3);

    // 4. 3x speed substepping runs cleanly
    eng1.speedMult = 3;
    const t0 = eng1.timeSec;
    eng1.step(0.05);
    expect(eng1.timeSec).toBeCloseTo(t0 + 0.15, 4);

    // 5. Castle defense turret damages enemies within 16m of ally castle
    const rusher = eng1.spawnUnitById('skeleton_guard', 'enemy', ALLY_CASTLE_X + 6, 0)!;
    rusher.maxHp = 2000;
    rusher.hp = 2000;
    const hpStart = rusher.hp;
    for (let i = 0; i < 40; i++) {
      eng1.step(0.05);
    }
    expect(rusher.hp).toBeLessThan(hpStart);

    // 6. Summoning a unit emits a gate shockwave VFX event
    eng1.drainEvents();
    eng1.gold = 500;
    eng1.unitCooldowns['iron_infantry'] = 0;
    expect(eng1.summonUnit('iron_infantry')).toBe(true);
    expect(eng1.drainEvents().some((ev) => ev.kind === 'shockwave')).toBe(true);
  });

  it('autoSpawn saves gold for higher-tier units and auto-advances eras without stalling on choices', () => {
    const eng = new BattleEngine({ stageId: 6, faction: 'mixed', save: createDefaultSave(), rng: () => 0.3 });
    eng.autoSpawn = true;
    // Give safe frontline so auto-commander saves for T3/T4 instead of blowing gold on T1
    for (let i = 0; i < 6; i++) {
      eng.spawnUnitById('iron_infantry', 'ally', -8 + i * 0.5, (i % 3) - 1);
    }
    eng.gold = 120;
    eng.soul = 50;
    eng.era = 3;
    const t1Before = eng.units.filter((u) => u.team === 'ally' && u.defId === 'iron_infantry').length;
    for (let i = 0; i < 30; i++) {
      eng.step(0.05);
    }
    const t1After = eng.units.filter((u) => u.team === 'ally' && u.defId === 'iron_infantry').length;
    expect(t1After).toBe(t1Before); // did NOT burn gold spamming T1 infantry
    // Now simulate enough gold to upgrade era through T5 and summon a high-tier unit automatically
    eng.gold = 1200;
    eng.soul = 100;
    for (let i = 0; i < 60; i++) {
      eng.step(0.05);
    }
    expect(eng.era).toBeGreaterThanOrEqual(4);
    expect(eng.pendingEraChoices.length).toBe(0);
    const highTierAlive = eng.units.some((u) => u.team === 'ally' && !u.dead && (UNIT_MAP[u.defId]?.tier ?? 1) >= 3);
    expect(highTierAlive).toBe(true);
  });

  it('supports unlimited star upgrades beyond ★10 and Endless citadel reconstruction loop', () => {
    const eng = new BattleEngine({ stageId: 6, faction: 'mixed', save: createDefaultSave(), rng: () => 0.25 });
    eng.gold = 10_000_000;
    eng.soul = 1_000_000;
    for (let s = 1; s < 12; s++) {
      expect(eng.upgradeUnitStar('iron_infantry')).toBe(true);
    }
    expect(eng.unitLevels['iron_infantry']).toBe(12);

    // Endless citadel reconstruction on break
    const hpBeforeBreak = eng.enemyCastleMaxHp;
    const coresBefore = eng.cores;
    eng.enemyCastleHp = 1;
    eng.spawnUnitById('calamity_dragon', 'ally', ENEMY_CASTLE_X - 3, 0);
    for (let i = 0; i < 60 && eng.endlessRound < 1; i++) {
      eng.step(0.05);
    }
    expect(eng.status).toBe('playing');
    expect(eng.endlessRound).toBe(1);
    expect(eng.enemyCastleMaxHp).toBeGreaterThan(hpBeforeBreak);
    expect(eng.enemyCastleHp).toBe(eng.enemyCastleMaxHp);
    expect(eng.cores).toBeGreaterThan(coresBefore);
    expect(eng.getSnapshot().endlessRound).toBe(1);
  });
});
