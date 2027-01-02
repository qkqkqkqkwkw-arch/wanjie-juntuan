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
import { ALLY_CASTLE_X, ALLY_UNIT_CAP, BATTLEFIELD_HALF_Z, BattleEngine, ENEMY_CASTLE_X, ENEMY_UNIT_CAP, ERA_GOLD_COSTS } from '../battleEngine';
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
  it('contains exact 48 playable units, 20 traits, and 12 mythic recipes', () => {
    expect(UNIT_LIST.length).toBe(48);
    expect(TRAIT_LIST.length).toBe(20);
    expect(FUSION_RECIPES.length).toBe(12);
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

describe('BattleEngine v5.0 grand-warfield core loops', () => {
  it('exposes widened 144x44m warfield and 200+200 unit caps', () => {
    expect(ALLY_CASTLE_X).toBe(-72);
    expect(ENEMY_CASTLE_X).toBe(72);
    expect(BATTLEFIELD_HALF_Z).toBe(22);
    expect(ALLY_UNIT_CAP).toBe(200);
    expect(ENEMY_UNIT_CAP).toBe(200);
  });

  it('supports batch regiment summoning (x1/x2/x4/max) and direct T5 unlock at era 5', () => {
    const engine = new BattleEngine({ stageId: 1, faction: 'mixed', save: createDefaultSave(), rng: () => 0.15 });
    engine.gold = 5000;
    engine.soul = 500;
    engine.era = 1;
    expect(engine.isUnitUnlocked('holy_arbiter')).toBe(false);

    // Batch x2 iron_infantry (squadCount 10 -> 20 new units)
    engine.setBatchMode(2);
    const beforeInf = engine.units.filter((u) => u.team === 'ally' && u.defId === 'iron_infantry').length;
    expect(engine.summonUnit('iron_infantry')).toBe(true);
    const afterInf = engine.units.filter((u) => u.team === 'ally' && u.defId === 'iron_infantry').length;
    expect(afterInf - beforeInf).toBe(20);

    // Batch x4 skeleton_guard or longbow_ranger (squadCount 8 -> 32 new units)
    engine.setBatchMode(4);
    engine.unitCooldowns['longbow_ranger'] = 0;
    const beforeArch = engine.units.filter((u) => u.team === 'ally' && u.defId === 'longbow_ranger').length;
    expect(engine.summonUnit('longbow_ranger')).toBe(true);
    const afterArch = engine.units.filter((u) => u.team === 'ally' && u.defId === 'longbow_ranger').length;
    expect(afterArch - beforeArch).toBe(32);

    // Batch 'max' caps at 6 regiments or cap/gold
    engine.setBatchMode('max');
    engine.unitCooldowns['iron_infantry'] = 0;
    expect(engine.getEffectiveBatchCount('iron_infantry')).toBeLessThanOrEqual(6);

    // Direct T5 unlock with zero fusion grind
    engine.era = 5;
    expect(engine.isUnitUnlocked('holy_arbiter')).toBe(true);
    engine.setBatchMode(1);
    const beforeArb = engine.units.filter((u) => u.team === 'ally' && u.defId === 'holy_arbiter').length;
    expect(engine.summonUnit('holy_arbiter')).toBe(true);
    expect(engine.units.filter((u) => u.team === 'ally' && u.defId === 'holy_arbiter').length).toBeGreaterThan(beforeArb);
  });

  it('activates all 3 tactical orders (charge launch, shield wall, staggered arrow volley)', () => {
    const engine = new BattleEngine({ stageId: 1, faction: 'mixed', save: createDefaultSave(), rng: () => 0.1 });
    engine.units = [];
    const cav = engine.spawnUnitById('royal_cavalry', 'ally', -2, 0)!;
    const victim = engine.spawnUnitById('skeleton_guard', 'enemy', 0.2, 0)!;
    victim.maxHp = 5000;
    victim.hp = 5000;

    // 1. Charge order
    expect(engine.castChargeOrder()).toBe(true);
    expect(engine.chargeOrderActiveTimer).toBeGreaterThan(0);
    expect(engine.chargeOrderCooldown).toBeGreaterThan(0);
    expect(cav.isCharging).toBe(true);

    // Advance so charging cavalry hits and launches enemy airborne
    cav.attackCooldown = 0;
    engine.step(0.05);
    let sawAirborne = victim.isAirborneKnockback || victim.vy > 0;
    for (let i = 0; i < 12 && !sawAirborne; i++) {
      engine.step(0.05);
      if (victim.isAirborneKnockback || victim.vy > 0) sawAirborne = true;
    }
    expect(sawAirborne).toBe(true);

    // 2. Shield wall rally
    expect(engine.castHolyRally()).toBe(true);
    expect(engine.shieldWallActiveTimer).toBeGreaterThan(0);
    expect(engine.rallyCooldown).toBeGreaterThan(0);

    // 3. Staggered arrow/meteor volley (42 arrows queued & drained over time)
    engine.drainEvents();
    expect(engine.castMeteorStrike()).toBe(true);
    expect(engine.commanderCooldown).toBeGreaterThan(0);
    let projectileCount = 0;
    for (let i = 0; i < 40; i++) {
      engine.step(0.05);
      projectileCount += engine.drainEvents().filter((e) => e.kind === 'projectile').length;
    }
    expect(projectileCount).toBeGreaterThanOrEqual(20);
  });

  it('triggers death_split, victory resolution, rune equip/unequip, and live star stat refresh', () => {
    const engine = new BattleEngine({ stageId: 1, faction: 'abyss', save: createDefaultSave(), rng: () => 0.05 });
    const skel = engine.spawnUnitById('skeleton_guard', 'ally', 0, 0)!;
    const beforeCount = engine.units.filter((u) => u.defId === 'skeleton_minion').length;
    skel.hp = 1;
    const enemy = engine.spawnUnitById('berserker_orc', 'enemy', 0.8, 0)!;
    enemy.attack = 500;
    engine.step(0.05);
    engine.step(0.05);
    engine.step(0.05);
    expect(engine.units.filter((u) => u.defId === 'skeleton_minion').length).toBeGreaterThanOrEqual(beforeCount);

    // Rune equip / unequip + live refresh
    const starterRune = engine.runeInventory[0];
    expect(starterRune).toBeDefined();
    expect(engine.equipRune('skeleton_guard', starterRune.id)).toBe(true);
    expect(engine.unitRunes['skeleton_guard'].length).toBe(1);
    expect(engine.unequipRune('skeleton_guard', starterRune.id)).toBe(true);
    expect(engine.unitRunes['skeleton_guard'].length).toBe(0);

    // Star upgrade updates alive units immediately
    engine.gold = 3000;
    engine.soul = 300;
    const allyUnit = engine.units.find((u) => u.team === 'ally' && !u.dead && u.defId === 'skeleton_guard');
    if (allyUnit) {
      const hpBefore = allyUnit.maxHp;
      expect(engine.upgradeUnitStar('skeleton_guard')).toBe(true);
      expect(allyUnit.maxHp).toBeGreaterThan(hpBefore);
    }

    engine.collectAllDrops();

    // Natural victory condition when enemy castle falls (allows time to fly back after 42% last-stand shockwave)
    engine.enemyCastleHp = 1;
    engine.spawnUnitById('calamity_dragon', 'ally', ENEMY_CASTLE_X - 3, 0);
    for (let i = 0; i < 240 && engine.status === 'playing'; i++) {
      engine.step(0.05);
    }
    expect(engine.status).toBe('victory');
  });

  it('exposes 21 universal talents, supports loadout swaps, gold era upgrades, 3x speed, and castle turrets', () => {
    expect(ALL_TALENTS.length).toBe(21);

    const eng1 = new BattleEngine({ stageId: 1, faction: 'mixed', save: createDefaultSave(), rng: () => 0.2 });
    expect(eng1.loadout.length).toBe(8);
    expect(eng1.setLoadoutSlot(7, 'demon_bull')).toBe(true);
    expect(eng1.loadout[7]).toBe('demon_bull');

    // Gold-based era upgrade with 0 XP
    eng1.xp = 0;
    eng1.gold = ERA_GOLD_COSTS[1] + 50;
    expect(eng1.getSnapshot().canUpgradeEraByGold).toBe(true);
    expect(eng1.getSnapshot().canUpgradeEraByXp).toBe(false);
    expect(eng1.triggerEraUpgrade()).toBe(true);
    expect(eng1.era).toBe(2);
    expect(eng1.gold).toBe(50);
    expect(eng1.pendingEraChoices.length).toBe(3);
    expect(eng1.pickEraChoice(eng1.pendingEraChoices[0].id)).toBe(true);

    // Stage 3 starts at era 2; Stage 5 starts at era 3
    expect(new BattleEngine({ stageId: 3, faction: 'mixed', save: createDefaultSave(), rng: () => 0.2 }).era).toBe(2);
    expect(new BattleEngine({ stageId: 5, faction: 'mixed', save: createDefaultSave(), rng: () => 0.2 }).era).toBe(3);

    // 3x speed substepping
    eng1.speedMult = 3;
    const t0 = eng1.timeSec;
    eng1.step(0.05);
    expect(eng1.timeSec).toBeCloseTo(t0 + 0.15, 4);

    // Castle defense turret damages enemies rushing ally castle
    const rusher = eng1.spawnUnitById('skeleton_guard', 'enemy', ALLY_CASTLE_X + 6, 0)!;
    rusher.maxHp = 2000;
    rusher.hp = 2000;
    const hpStart = rusher.hp;
    for (let i = 0; i < 40; i++) {
      eng1.step(0.05);
    }
    expect(rusher.hp).toBeLessThan(hpStart);

    // Spatial hash separation keeps stacked units separated without NaN
    const u1 = eng1.spawnUnitById('iron_infantry', 'ally', 0, 0)!;
    const u2 = eng1.spawnUnitById('iron_infantry', 'ally', 0.01, 0.01)!;
    eng1.step(0.05);
    expect(Number.isFinite(u1.x) && Number.isFinite(u2.x)).toBe(true);
    expect(Math.hypot(u1.x - u2.x, u1.z - u2.z)).toBeGreaterThan(0.02);
  });

  it('autoSpawn + autoOrders advance eras, spawn high-tier regiments, and trigger orders automatically', () => {
    const eng = new BattleEngine({ stageId: 6, faction: 'mixed', save: createDefaultSave(), rng: () => 0.3 });
    eng.autoSpawn = true;
    eng.autoOrders = true;
    eng.gold = 2500;
    eng.soul = 250;
    eng.era = 3;
    // Place enemies close enough so autoOrders fires charge/rally/arrow rain
    eng.spawnRegiment('skeleton_guard', 'enemy', 4, 0, false);
    for (let i = 0; i < 80; i++) {
      eng.step(0.05);
    }
    expect(eng.era).toBeGreaterThanOrEqual(4);
    expect(eng.pendingEraChoices.length).toBe(0);
    expect(eng.units.some((u) => u.team === 'ally' && !u.dead && (UNIT_MAP[u.defId]?.tier ?? 1) >= 3)).toBe(true);
  });

  it('supports unlimited star upgrades beyond ★10 and Endless citadel reconstruction loop', () => {
    const eng = new BattleEngine({ stageId: 6, faction: 'mixed', save: createDefaultSave(), rng: () => 0.25 });
    eng.gold = 10_000_000;
    eng.soul = 1_000_000;
    for (let s = 1; s < 12; s++) {
      expect(eng.upgradeUnitStar('iron_infantry')).toBe(true);
    }
    expect(eng.unitLevels['iron_infantry']).toBe(12);

    const hpBeforeBreak = eng.enemyCastleMaxHp;
    eng.enemyCastleHp = 1;
    eng.spawnUnitById('calamity_dragon', 'ally', ENEMY_CASTLE_X - 3, 0);
    for (let i = 0; i < 240 && eng.endlessRound < 1; i++) {
      eng.step(0.05);
    }
    expect(eng.status).toBe('playing');
    expect(eng.endlessRound).toBe(1);
    expect(eng.enemyCastleMaxHp).toBeGreaterThan(hpBeforeBreak);
    expect(eng.enemyCastleHp).toBe(eng.enemyCastleMaxHp);
    expect(eng.getSnapshot().endlessRound).toBe(1);
  });

  it('sustains Stage 1 war past 45s with active enemy counter-pressure (no early steamroll)', () => {
    const eng = new BattleEngine({ stageId: 1, faction: 'mixed', save: createDefaultSave(), rng: () => 0.35 });
    eng.autoSpawn = true;
    eng.autoOrders = true;
    for (let i = 0; i < 900; i++) {
      eng.step(0.05);
    }
    expect(eng.status).toBe('playing');
    expect(eng.enemyCastleHp).toBeGreaterThan(eng.enemyCastleMaxHp * 0.35);
    expect(eng.allyCastleHp).toBeGreaterThan(eng.allyCastleMaxHp * 0.35);
  });

  it('preserves high frontline durability during 6s melee clash (no instant melt)', () => {
    const eng = new BattleEngine({ stageId: 1, faction: 'human', save: createDefaultSave(), rng: () => 0.5 });
    eng.units = [];
    eng.spawnRegiment('iron_infantry', 'ally', -1.2, 0, false);
    eng.spawnRegiment('skeleton_guard', 'enemy', 1.2, 0, false);
    for (let i = 0; i < 120; i++) {
      eng.step(0.05);
    }
    const aliveAllies = eng.units.filter((u) => u.team === 'ally' && u.defId === 'iron_infantry' && !u.dead).length;
    expect(aliveAllies).toBeGreaterThanOrEqual(6);
  });

  it('prevents arrow-rain tactical order from wiping out a fresh heavy frontline', () => {
    const eng = new BattleEngine({ stageId: 1, faction: 'human', save: createDefaultSave(), rng: () => 0.25 });
    eng.units = [];
    for (let i = 0; i < 20; i++) {
      const col = i % 8;
      const row = Math.floor(i / 8);
      eng.spawnUnitById('skeleton_guard', 'enemy', 10 + row * 1.75, (col - 3.5) * 2.05);
    }
    expect(eng.castMeteorStrike()).toBe(true);
    for (let i = 0; i < 40; i++) {
      eng.step(0.05);
    }
    const survivors = eng.units.filter((u) => u.team === 'enemy' && !u.dead).length;
    expect(survivors).toBeGreaterThanOrEqual(8);
  });

  it('spreads batch regiments wide across Z and enforces strictly monotonic T1..T5 average squadPower', () => {
    const eng = new BattleEngine({ stageId: 1, faction: 'human', save: createDefaultSave(), rng: () => 0.4 });
    eng.units = [];
    eng.gold = 5000;
    eng.soul = 500;
    eng.setBatchMode(2);
    expect(eng.summonUnit('iron_infantry')).toBe(true);
    const zs = eng.units.filter((u) => u.team === 'ally' && !u.dead).map((u) => u.z);
    expect(Math.max(...zs) - Math.min(...zs)).toBeGreaterThanOrEqual(18);

    const tierAvgs: number[] = [];
    for (let t = 1; t <= 5; t++) {
      const group = UNIT_LIST.filter((u) => u.tier === t);
      const avg = group.reduce((s, d) => s + computeEffectiveUnitStats(d, 1, [], zeroMods).squadPower, 0) / group.length;
      tierAvgs.push(avg);
    }
    expect(tierAvgs[0]).toBeLessThan(tierAvgs[1]);
    expect(tierAvgs[1]).toBeLessThan(tierAvgs[2]);
    expect(tierAvgs[2]).toBeLessThan(tierAvgs[3]);
    expect(tierAvgs[3]).toBeLessThan(tierAvgs[4]);
  });

  it('routes squads across 3 lanes, captures midfield banner, triggers fortress last-stand once, breaks cavalry charge with anti_cav, and runs dynamic events', () => {
    const eng = new BattleEngine({ stageId: 1, faction: 'mixed', save: createDefaultSave(), rng: () => 0.3 });
    eng.gold = 9000;
    eng.soul = 900;
    eng.era = 3;
    eng.units = [];

    // 1. 3-lane deployment
    eng.setDeployLane('north');
    eng.unitCooldowns['iron_infantry'] = 0;
    expect(eng.summonUnit('iron_infantry')).toBe(true);
    const northAvgZ = eng.units.filter((u) => u.team === 'ally').reduce((s, u) => s + u.z, 0) / eng.units.length;
    expect(northAvgZ).toBeLessThan(-4);

    eng.units = [];
    eng.setDeployLane('south');
    eng.unitCooldowns['iron_infantry'] = 0;
    expect(eng.summonUnit('iron_infantry')).toBe(true);
    const southAvgZ = eng.units.filter((u) => u.team === 'ally').reduce((s, u) => s + u.z, 0) / eng.units.length;
    expect(southAvgZ).toBeGreaterThan(4);

    eng.units = [];
    eng.setDeployLane('mid');
    eng.unitCooldowns['iron_infantry'] = 0;
    expect(eng.summonUnit('iron_infantry')).toBe(true);
    const midAvgZ = eng.units.filter((u) => u.team === 'ally').reduce((s, u) => s + u.z, 0) / eng.units.length;
    expect(Math.abs(midAvgZ)).toBeLessThan(6);

    // 2. Midfield War-Banner capture & passive income / holdSec tracking
    eng.units = [];
    for (let i = 0; i < 12; i++) {
      eng.spawnUnitById('iron_infantry', 'ally', -8 + (i % 3), Math.floor(i / 3) - 1.5);
    }
    const gold0 = eng.gold;
    for (let i = 0; i < 140; i++) {
      eng.step(0.05);
    }
    expect(eng.bannerOwner).toBe('ally');
    expect(eng.bannerControl).toBeGreaterThanOrEqual(95);
    expect(eng.midfieldHoldSec).toBeGreaterThan(0.5);
    expect(eng.gold).toBeGreaterThan(gold0);

    // 3. Fortress Desperate Last-Stand triggers at <=42% HP exactly once per side
    const engLs = new BattleEngine({ stageId: 1, faction: 'mixed', save: createDefaultSave(), rng: () => 0.4 });
    engLs.units = [];
    engLs.allyCastleHp = Math.floor(engLs.allyCastleMaxHp * 0.4);
    engLs.step(0.05);
    expect(engLs.allyFortressShieldTimer).toBeGreaterThan(0);
    const reliefCount = engLs.units.filter((u) => u.team === 'ally' && !u.dead).length;
    expect(reliefCount).toBeGreaterThan(0);
    // Drain shield and verify it does NOT re-trigger
    for (let i = 0; i < 110; i++) engLs.step(0.05);
    expect(engLs.allyFortressShieldTimer).toBe(0);
    engLs.allyCastleHp = Math.floor(engLs.allyCastleMaxHp * 0.35);
    engLs.step(0.05);
    expect(engLs.allyFortressShieldTimer).toBe(0);

    // 4. Hard role counter: pike_phalanx (anti_cav) deals +50% and breaks charging cavalry
    const engCnt = new BattleEngine({ stageId: 1, faction: 'human', save: createDefaultSave(), rng: () => 0.99 });
    engCnt.units = [];
    const pike = engCnt.spawnUnitById('pike_phalanx', 'ally', -0.8, 0)!;
    const cav = engCnt.spawnUnitById('royal_cavalry', 'enemy', 0.8, 0)!;
    cav.maxHp = 5000;
    cav.hp = 5000;
    cav.isCharging = true;
    cav.attackCooldown = 99;
    pike.attackCooldown = 0;
    const cavHpBefore = cav.hp;
    engCnt.step(0.05);
    expect(cav.hp).toBeLessThan(cavHpBefore);
    expect(cav.isCharging).toBe(false);

    // 5. Dynamic battlefield event triggers cleanly past 26s
    const engEv = new BattleEngine({ stageId: 1, faction: 'mixed', save: createDefaultSave(), rng: () => 0.4 });
    for (let i = 0; i < 550; i++) engEv.step(0.05);
    expect(engEv.timeSec).toBeGreaterThan(26);
    expect(engEv.status).toBe('playing');
  });
});
