import {
  BattleEvent,
  BattleSnapshot,
  DropType,
  EraChoiceCard,
  FactionId,
  GlobalRunMods,
  LootDrop,
  PersistentSave,
  RuneItem,
  StageDefinition,
  Team,
  UnitDefinition,
  UnitInstance,
} from './types';
import { calcDamage, calcKnockbackDistance, calcUpgradeCost, canAttackTarget, computeEffectiveUnitStats } from './formulas';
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
} from './traits';
import { getAnyUnitDef, UNIT_MAP } from '../data/units';
import { ALL_TALENTS, ERA_CHOICE_POOL, RACE_MAP } from '../data/races';
import { ELITE_ATK_MULT, ELITE_HP_MULT, ELITE_MERGE_COUNT, ELITE_SCALE_MULT, FUSION_RECIPES } from '../data/fusions';
import { rollRune } from '../data/runes';
import { STAGE_MAP } from '../data/stages';

export const ALLY_CASTLE_X = -48;
export const ENEMY_CASTLE_X = 48;
export const BATTLEFIELD_HALF_Z = 5.4;
export const ALLY_UNIT_CAP = 120;
export const ENEMY_UNIT_CAP = 120;
export const ERA_TIME_STEP = 32; // seconds per natural era progression
const ERA_XP_THRESHOLDS = [0, 12, 28, 52, 85, 99999];
export const ERA_GOLD_COSTS = [0, 90, 180, 300, 460, 99999];

export interface BattleEngineOptions {
  stageId: number;
  faction: FactionId;
  save: PersistentSave;
  rng?: () => number;
}

export class BattleEngine {
  public units: UnitInstance[] = [];
  public drops: LootDrop[] = [];
  public events: BattleEvent[] = [];

  public status: 'playing' | 'paused' | 'victory' | 'defeat' = 'playing';
  public stage: StageDefinition;
  public faction: FactionId;
  public timeSec = 0;
  public era = 1;
  public eraTimeTimer = 0;
  public xp = 0;
  public gold = 150;
  public soul = 0;
  public cores = 0;
  public kills = 0;
  public score = 0;
  public earnedEssence = 0;
  public totalFusionsThisRun = 0;
  public totalMergesThisRun = 0;
  public endlessRound = 0;

  public allyCastleHp = 5500;
  public allyCastleMaxHp = 5500;
  public enemyCastleHp = 5200;
  public enemyCastleMaxHp = 5200;

  public commanderCooldown = 0;
  public readonly commanderMaxCooldown = 26;
  public rallyCooldown = 0;
  public readonly rallyMaxCooldown = 22;

  public autoSpawn = false;
  public autoMerge = false;
  public speedMult: 1 | 2 | 3 = 1;
  public waveIndex = 0;
  public waveLabel = '准备迎敌';
  public bossAlert: string | null = null;
  private bossAlertTimer = 0;
  private endlessWaveTimer = 4;
  private passiveGoldTimer = 0;
  private autoSpawnTimer = 0;
  private allyTurretCd = 0.8;
  private enemyTurretCd = 1.1;
  private streakTimer = 0;
  private streakBanner: string | null = null;
  private hitMilestones = new Set<number>();
  private enemyGarrisonThresholds = new Set<number>();
  private uidCounter = 1;
  private dropCounter = 1;
  private rng: () => number;

  public loadout: string[] = [];
  public unlockedMythics: string[] = [];
  public unlockedMercenaries: string[] = [];
  public unitLevels: Record<string, number> = {};
  public unitCooldowns: Record<string, number> = {};
  public unitRunes: Record<string, RuneItem[]> = {};
  public runeInventory: RuneItem[] = [];
  public pendingEraChoices: EraChoiceCard[] = [];
  public mods: GlobalRunMods;

  private spawnedWaves = new Set<number>();

  constructor(opts: BattleEngineOptions) {
    this.rng = opts.rng ?? Math.random;
    this.stage = STAGE_MAP[opts.stageId] ?? STAGE_MAP[1];
    this.faction = opts.faction;
    const race = RACE_MAP[opts.faction] ?? RACE_MAP.mixed;

    this.mods = {
      atkPct: 0,
      hpPct: 0,
      atkSpeedPct: 0,
      armorFlat: 0,
      cooldownPct: 0,
      dropRatePct: 0,
      goldGainPct: 0,
      soulGainPct: 0,
      xpGainPct: 0,
      squadBonus: 0,
      critFlat: 0,
    };

    // Apply faction base passives
    let castleHpMult = 1.0;
    let startGoldBonus = 0;
    if (opts.faction === 'human') {
      this.mods.armorFlat += 10;
      castleHpMult += 0.15;
    } else if (opts.faction === 'beast') {
      this.mods.atkPct += 0.1;
      this.mods.critFlat += 0.05;
    } else if (opts.faction === 'abyss') {
      this.mods.soulGainPct += 0.25;
      this.mods.dropRatePct += 0.18;
    } else if (opts.faction === 'mixed') {
      startGoldBonus += 60;
      this.cores += 1;
    }

    // Apply persistent talent tree ranks
    for (const talent of ALL_TALENTS) {
      const rank = opts.save.talentRanks[talent.id] ?? 0;
      if (rank <= 0) continue;
      const b = talent.bonusPerRank;
      if (b.hpPct) this.mods.hpPct += b.hpPct * rank;
      if (b.atkPct) this.mods.atkPct += b.atkPct * rank;
      if (b.armorFlat) this.mods.armorFlat += b.armorFlat * rank;
      if (b.atkSpeedPct) this.mods.atkSpeedPct += b.atkSpeedPct * rank;
      if (b.goldGainPct) this.mods.goldGainPct += b.goldGainPct * rank;
      if (b.dropRatePct) this.mods.dropRatePct += b.dropRatePct * rank;
      if (b.cooldownPct) this.mods.cooldownPct += b.cooldownPct * rank;
      if (b.startGold) startGoldBonus += b.startGold * rank;
      if (b.castleHpPct) castleHpMult += b.castleHpPct * rank;
      if (b.xpGainPct) this.mods.xpGainPct += b.xpGainPct * rank;
      if (b.soulGainPct) this.mods.soulGainPct += b.soulGainPct * rank;
      if (b.critFlat) this.mods.critFlat += b.critFlat * rank;
    }

    // Later stages grant higher starting era / war chest so more units open right away
    if (this.stage.isEndless || this.stage.id >= 5) {
      this.era = 3;
    } else if (this.stage.id === 4) {
      this.era = 2;
      startGoldBonus += 180;
    } else if (this.stage.id === 3) {
      this.era = 2;
    } else if (this.stage.id === 2) {
      startGoldBonus += 120;
    }

    this.allyCastleMaxHp = Math.round(5500 * castleHpMult);
    this.allyCastleHp = this.allyCastleMaxHp;
    this.enemyCastleMaxHp = this.stage.enemyCastleHp;
    this.enemyCastleHp = this.stage.enemyCastleHp;
    this.gold = 150 + startGoldBonus;
    this.soul = opts.faction === 'mixed' ? 12 : 6;
    this.loadout = [...race.starterUnits];

    for (const id of Object.keys(UNIT_MAP)) {
      this.unitLevels[id] = 1;
      this.unitCooldowns[id] = 0;
      this.unitRunes[id] = [];
    }

    // Grant 1 starter rare rune so player can feel rune socketing immediately
    this.runeInventory.push(rollRune('rare', this.rng));

    // Start with a lively skirmish vanguard so battlefield feels immediately alive
    this.spawnSquad(this.loadout[0], 'ally', -16, false);
    this.spawnUnitById(this.stage.enemyFaction === 'beast' ? 'berserker_orc' : this.stage.enemyFaction === 'human' ? 'iron_infantry' : 'skeleton_guard', 'enemy', 15, (this.rng() - 0.5) * 5, false);
    this.spawnUnitById(this.stage.enemyFaction === 'beast' ? 'berserker_orc' : this.stage.enemyFaction === 'human' ? 'iron_infantry' : 'skeleton_guard', 'enemy', 18, (this.rng() - 0.5) * 5, false);

    this.events.push({ kind: 'sfx', sound: 'horn' });
  }

  public drainEvents(): BattleEvent[] {
    if (this.events.length === 0) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  public isUnitUnlocked(defId: string): boolean {
    const def = UNIT_MAP[defId];
    if (!def) return false;
    if (def.isMythic) return this.unlockedMythics.includes(defId);
    if (this.unlockedMercenaries.includes(defId)) return true;
    return this.era >= Math.min(def.tier, 4);
  }

  public setLoadoutSlot(index: number, unitId: string): boolean {
    if (index < 0 || index >= 8) return false;
    if (!UNIT_MAP[unitId]) return false;
    const existing = this.loadout.indexOf(unitId);
    if (existing !== -1 && existing !== index) {
      const prev = this.loadout[index];
      this.loadout[index] = unitId;
      if (prev) this.loadout[existing] = prev;
      return true;
    }
    if (index >= this.loadout.length) {
      this.loadout.push(unitId);
      return true;
    }
    this.loadout[index] = unitId;
    return true;
  }

  public summonUnit(defId: string, ignoreCost = false): boolean {
    if (this.status !== 'playing') return false;
    const def = UNIT_MAP[defId];
    if (!def) return false;
    if (!ignoreCost) {
      if (!this.isUnitUnlocked(defId)) return false;
      if ((this.unitCooldowns[defId] ?? 0) > 0) return false;
      if (this.gold < def.costGold || this.soul < def.costSoul) return false;
    }
    const allyCount = this.units.filter((u) => u.team === 'ally' && !u.dead).length;
    if (allyCount >= ALLY_UNIT_CAP) return false;

    if (!ignoreCost) {
      this.gold -= def.costGold;
      this.soul -= def.costSoul;
      const cdMult = Math.max(0.45, 1 - this.mods.cooldownPct);
      this.unitCooldowns[defId] = Number((def.cooldown * cdMult).toFixed(2));
    }

    this.spawnSquad(defId, 'ally', ALLY_CASTLE_X + 3.2, def.isMythic ?? false);
    this.events.push({ kind: 'shockwave', x: ALLY_CASTLE_X + 3.2, z: 0, color: def.isMythic ? '#fde047' : '#38bdf8', radius: def.isMythic ? 3.2 : 1.7 });
    this.events.push({ kind: 'sfx', sound: def.isMythic ? 'mythic' : 'spawn' });
    return true;
  }

  public spawnSquad(defId: string, team: Team, baseX: number, isMythicOrPillar = false): UnitInstance[] {
    const def = UNIT_MAP[defId];
    if (!def) return [];
    const star = team === 'ally' ? (this.unitLevels[defId] ?? 1) : 1;
    const runes = team === 'ally' ? (this.unitRunes[defId] ?? []) : [];
    const eff = computeEffectiveUnitStats(def, star, runes, team === 'ally' ? this.mods : {
      atkPct: 0, hpPct: 0, atkSpeedPct: 0, armorFlat: 0, cooldownPct: 0, dropRatePct: 0,
      goldGainPct: 0, soulGainPct: 0, xpGainPct: 0, squadBonus: 0, critFlat: 0,
    });
    const spawned: UnitInstance[] = [];
    for (let i = 0; i < eff.squadCount; i++) {
      const spreadX = team === 'ally' ? baseX - i * 0.65 : baseX + i * 0.65;
      const z = ((i % 3) - 1) * 2.1 + (this.rng() - 0.5) * 2.6;
      const unit = this.createUnitInstance(def, team, spreadX, Math.max(-BATTLEFIELD_HALF_Z, Math.min(BATTLEFIELD_HALF_Z, z)), false, false);
      if (isMythicOrPillar && i === 0) {
        this.events.push({ kind: 'pillar', x: unit.x, z: unit.z, color: def.accentColor, radius: 2.2 });
        this.events.push({ kind: 'shake', intensity: 0.45 });
      }
      this.units.push(unit);
      this.events.push({ kind: 'spawn', unitUid: unit.uid, defId: unit.defId, team, isMythic: unit.isMythic, isElite: unit.isElite });
      spawned.push(unit);
    }
    return spawned;
  }

  public spawnUnitById(defId: string, team: Team, x: number, z: number, isBoss = false, isElite = false, waveScale = 1.0): UnitInstance | null {
    const def = getAnyUnitDef(defId);
    if (!def) return null;
    const unit = this.createUnitInstance(def, team, x, Math.max(-BATTLEFIELD_HALF_Z, Math.min(BATTLEFIELD_HALF_Z, z)), isBoss, isElite, waveScale);
    this.units.push(unit);
    this.events.push({ kind: 'spawn', unitUid: unit.uid, defId: unit.defId, team, isMythic: unit.isMythic, isElite: unit.isElite });
    if (isBoss) {
      this.events.push({ kind: 'pillar', x: unit.x, z: unit.z, color: '#ef4444', radius: 2.6 });
      this.events.push({ kind: 'sfx', sound: 'boss' });
      this.bossAlert = `敌军首领降临：${def.name}`;
      this.bossAlertTimer = 4.2;
    }
    return unit;
  }

  private createUnitInstance(def: UnitDefinition, team: Team, x: number, z: number, isBoss: boolean, isElite: boolean, waveScale = 1.0): UnitInstance {
    const star = team === 'ally' ? (this.unitLevels[def.id] ?? 1) : 1;
    const runes = team === 'ally' ? (this.unitRunes[def.id] ?? []) : [];
    const eff = computeEffectiveUnitStats(
      def,
      star,
      runes,
      team === 'ally'
        ? this.mods
        : { atkPct: 0, hpPct: 0, atkSpeedPct: 0, armorFlat: 0, cooldownPct: 0, dropRatePct: 0, goldGainPct: 0, soulGainPct: 0, xpGainPct: 0, squadBonus: 0, critFlat: 0 },
    );

    const bossHpMult = isBoss ? 2.4 : 1;
    const bossAtkMult = isBoss ? 1.5 : 1;
    const eliteHpMult = isElite ? ELITE_HP_MULT : 1;
    const eliteAtkMult = isElite ? ELITE_ATK_MULT : 1;
    const traits = [...eff.traits];
    if ((isElite || isBoss) && !traits.includes('behemoth_unstoppable')) {
      traits.push('behemoth_unstoppable');
    }

    const maxHp = Math.round(eff.stats.maxHp * waveScale * bossHpMult * eliteHpMult);
    const attack = Math.round(eff.stats.attack * waveScale * bossAtkMult * eliteAtkMult);
    const scale = def.scale * (isBoss ? 1.38 : 1) * (isElite ? ELITE_SCALE_MULT : 1);
    const shieldMax = traits.includes('holy_shield') ? Math.round(maxHp * 0.18) : 0;

    return {
      uid: this.uidCounter++,
      defId: def.id,
      name: isElite ? `精英·${def.name}` : isBoss ? `首领·${def.name}` : def.name,
      team,
      role: def.role,
      damageType: def.damageType,
      armorType: def.armorType,
      x,
      z,
      y: eff.stats.flightHeight,
      facing: team === 'ally' ? 1 : -1,
      scale,
      isElite,
      isMythic: Boolean(def.isMythic),
      isBoss,
      starLevel: star,
      hp: maxHp,
      maxHp,
      attack,
      attackSpeed: eff.stats.attackSpeed,
      range: eff.stats.range,
      moveSpeed: eff.stats.moveSpeed,
      armor: eff.stats.armor + (isElite ? 14 : 0),
      magicRes: eff.stats.magicRes + (isElite ? 10 : 0),
      critChance: eff.stats.critChance,
      critMult: eff.stats.critMult,
      knockback: eff.stats.knockback * (isElite ? 1.3 : 1),
      mass: eff.stats.mass + (isElite ? 60 : 0),
      aoeRadius: eff.stats.aoeRadius,
      projectileSpeed: eff.stats.projectileSpeed,
      bountyGold: Math.max(8, Math.round(def.costGold * 0.34 + 4 + (isBoss ? 140 : 0))),
      bountySoul: Math.max(1, Math.round(def.costSoul * 0.35 + (def.tier >= 3 ? 4 : 1) + (isBoss ? 22 : 0))),
      bountyXp: Math.max(2, def.tier * 2 + (isBoss ? 28 : 0)),
      traits,
      animState: 'move',
      animTimer: 0,
      attackSeq: 0,
      attackCooldown: 0.15,
      hitFlashTimer: 0,
      deathTimer: 0,
      dead: false,
      targetUid: null,
      auraAtkSpeedBonus: 0,
      auraArmorBonus: 0,
      buffs: {
        shield: shieldMax,
        shieldMax,
        shieldCooldown: 8,
        healCooldown: 2.0,
        armorShredStacks: 0,
        armorShredTimer: 0,
        burnTimer: 0,
        burnDps: 0,
        burnSourceTeam: null,
        slowTimer: 0,
        stunTimer: 0,
        undyingUsed: false,
        undyingTimer: 0,
        chargeRunTime: 0,
        chargeReady: false,
      },
      modelId: def.modelId,
      accentColor: def.accentColor,
    };
  }

  /** Three-in-one elite merge on the battlefield */
  public mergeEliteUnit(defId: string): boolean {
    if (this.status !== 'playing') return false;
    const def = UNIT_MAP[defId];
    if (!def || def.isMythic) return false;
    const candidates = this.units
      .filter((u) => u.team === 'ally' && !u.dead && !u.isElite && u.defId === defId)
      .sort((a, b) => b.x - a.x); // pick frontline trio
    if (candidates.length < ELITE_MERGE_COUNT) return false;

    const trio = candidates.slice(0, ELITE_MERGE_COUNT);
    const avgX = trio.reduce((s, u) => s + u.x, 0) / trio.length;
    const avgZ = trio.reduce((s, u) => s + u.z, 0) / trio.length;
    const consumedSet = new Set(trio.map((u) => u.uid));
    this.units = this.units.filter((u) => !consumedSet.has(u.uid));

    const elite = this.createUnitInstance(def, 'ally', avgX, avgZ, false, true);
    this.units.push(elite);
    this.totalMergesThisRun += 1;
    this.score += 120;

    // Knockback shockwave around merge point
    this.events.push({ kind: 'pillar', x: avgX, z: avgZ, color: '#fbbf24', radius: 2.5 });
    this.events.push({ kind: 'shockwave', x: avgX, z: avgZ, color: '#fde047', radius: 4.5 });
    this.events.push({ kind: 'text', x: avgX, y: 2.8, z: avgZ, text: `★ 精英合体：${def.shortName}！`, color: '#fde047' });
    this.events.push({ kind: 'shake', intensity: 0.35 });
    this.events.push({ kind: 'sfx', sound: 'merge' });
    this.events.push({ kind: 'spawn', unitUid: elite.uid, defId: elite.defId, team: 'ally', isMythic: false, isElite: true });

    for (const enemy of this.units) {
      if (enemy.team !== 'enemy' || enemy.dead) continue;
      if (Math.hypot(enemy.x - avgX, enemy.z - avgZ) <= 4.5) {
        if (!enemy.traits.includes('behemoth_unstoppable')) {
          enemy.x = Math.min(ENEMY_CASTLE_X - 1.5, enemy.x + 2.2);
          enemy.buffs.stunTimer = Math.max(enemy.buffs.stunTimer, 0.8);
        }
      }
    }
    return true;
  }

  /** Cross-tier mythic fusion */
  public triggerFusion(recipeId: string): boolean {
    if (this.status !== 'playing') return false;
    const recipe = FUSION_RECIPES.find((r) => r.id === recipeId);
    if (!recipe) return false;
    const resultDef = UNIT_MAP[recipe.resultUnitId];
    if (!resultDef) return false;

    if (this.gold < recipe.costGold || this.soul < recipe.costSoul || this.cores < recipe.costCore) return false;

    const aliveA = this.units.filter((u) => u.team === 'ally' && !u.dead && u.defId === recipe.ingredientA).length;
    const aliveB = this.units.filter((u) => u.team === 'ally' && !u.dead && u.defId === recipe.ingredientB).length;
    const starA = this.unitLevels[recipe.ingredientA] ?? 1;
    const starB = this.unitLevels[recipe.ingredientB] ?? 1;
    const condA = aliveA >= recipe.minLiveEach || starA >= recipe.minStarEach;
    const condB = aliveB >= recipe.minLiveEach || starB >= recipe.minStarEach;
    if (!condA || !condB) return false;

    this.gold -= recipe.costGold;
    this.soul -= recipe.costSoul;
    this.cores -= recipe.costCore;
    this.totalFusionsThisRun += 1;
    this.score += 500;
    this.earnedEssence += 20;

    if (!this.unlockedMythics.includes(recipe.resultUnitId)) {
      this.unlockedMythics.push(recipe.resultUnitId);
      if (this.loadout.length < 8) this.loadout.push(recipe.resultUnitId);
    }

    const mythic = this.spawnSquad(recipe.resultUnitId, 'ally', ALLY_CASTLE_X + 6.5, true)[0];
    if (mythic) {
      this.events.push({ kind: 'shockwave', x: mythic.x, z: mythic.z, color: resultDef.accentColor, radius: 6.5 });
      this.events.push({ kind: 'text', x: mythic.x, y: 3.8, z: mythic.z, text: `👑 神话降临：${resultDef.name}！`, color: '#fde047' });
    }
    this.events.push({ kind: 'sfx', sound: 'mythic' });
    return true;
  }

  private refreshLiveUnitsStats(defId: string, label: string): void {
    const def = UNIT_MAP[defId];
    if (!def) return;
    const star = this.unitLevels[defId] ?? 1;
    const runes = this.unitRunes[defId] ?? [];
    const eff = computeEffectiveUnitStats(def, star, runes, this.mods);

    for (const u of this.units) {
      if (u.dead || u.team !== 'ally' || u.defId !== defId) continue;
      const ratio = u.hp / Math.max(1, u.maxHp);
      const eliteHpMult = u.isElite ? ELITE_HP_MULT : 1;
      const eliteAtkMult = u.isElite ? ELITE_ATK_MULT : 1;
      const traits = [...eff.traits];
      if ((u.isElite || u.isBoss) && !traits.includes('behemoth_unstoppable')) {
        traits.push('behemoth_unstoppable');
      }
      u.starLevel = star;
      u.maxHp = Math.round(eff.stats.maxHp * eliteHpMult);
      u.hp = Math.max(1, Math.min(u.maxHp, Math.round(u.maxHp * ratio)));
      u.attack = Math.round(eff.stats.attack * eliteAtkMult);
      u.attackSpeed = eff.stats.attackSpeed;
      u.armor = eff.stats.armor + (u.isElite ? 14 : 0);
      u.magicRes = eff.stats.magicRes + (u.isElite ? 10 : 0);
      u.critChance = eff.stats.critChance;
      u.mass = eff.stats.mass + (u.isElite ? 60 : 0);
      u.traits = traits;
      this.events.push({ kind: 'pillar', x: u.x, z: u.z, color: def.accentColor, radius: 1.0 });
      this.events.push({ kind: 'text', x: u.x, y: u.y + 2.5, z: u.z, text: label, color: '#fde047' });
    }
  }

  public upgradeUnitStar(defId: string): boolean {
    const def = UNIT_MAP[defId];
    if (!def) return false;
    const star = this.unitLevels[defId] ?? 1;
    const cost = calcUpgradeCost(def, star);
    if (this.gold < cost.gold || this.soul < cost.soul) return false;
    this.gold -= cost.gold;
    this.soul -= cost.soul;
    this.unitLevels[defId] = star + 1;
    this.refreshLiveUnitsStats(defId, `▲ ★${star + 1}`);
    this.events.push({ kind: 'text', x: ALLY_CASTLE_X + 3, y: 3.5, z: 0, text: `▲ ${def.shortName} 升至 ★${star + 1}`, color: '#fbbf24' });
    this.events.push({ kind: 'sfx', sound: 'upgrade' });
    return true;
  }

  public equipRune(defId: string, runeId: string): boolean {
    if (!UNIT_MAP[defId]) return false;
    const idx = this.runeInventory.findIndex((r) => r.id === runeId);
    if (idx === -1) return false;
    const rune = this.runeInventory[idx];
    const slots = this.unitRunes[defId] ?? [];
    if (slots.length >= 2) {
      // Swap out oldest rune back into inventory
      const removed = slots.shift()!;
      this.runeInventory.push(removed);
    }
    this.runeInventory.splice(idx, 1);
    slots.push(rune);
    this.unitRunes[defId] = slots;
    this.refreshLiveUnitsStats(defId, '✦ 符文生效');
    this.events.push({ kind: 'sfx', sound: 'upgrade' });
    return true;
  }

  public unequipRune(defId: string, runeId: string): boolean {
    const slots = this.unitRunes[defId];
    if (!slots) return false;
    const idx = slots.findIndex((r) => r.id === runeId);
    if (idx === -1) return false;
    const [removed] = slots.splice(idx, 1);
    this.runeInventory.push(removed);
    this.refreshLiveUnitsStats(defId, '符文已卸下');
    return true;
  }

  public triggerEraUpgrade(): boolean {
    if (this.era >= 5) return false;
    const neededXp = ERA_XP_THRESHOLDS[this.era] ?? 99999;
    if (this.xp >= neededXp) {
      this.xp -= neededXp;
      this.eraTimeTimer = 0;
      this.advanceEra(true);
      return true;
    }
    const goldCost = ERA_GOLD_COSTS[this.era] ?? 99999;
    if (this.gold >= goldCost) {
      this.gold -= goldCost;
      this.eraTimeTimer = 0;
      this.advanceEra(true);
      return true;
    }
    return false;
  }

  private advanceEra(withChoice: boolean): void {
    if (this.era >= 5) return;
    this.era += 1;
    this.events.push({ kind: 'sfx', sound: 'era' });
    this.events.push({ kind: 'pillar', x: ALLY_CASTLE_X + 2, z: 0, color: '#38bdf8', radius: 4.0 });
    this.events.push({ kind: 'text', x: ALLY_CASTLE_X + 2, y: 4.6, z: 0, text: `✦ 纪元晋升：T${this.era}！`, color: '#7dd3fc' });
    if (withChoice && this.pendingEraChoices.length === 0) {
      const pool = ERA_CHOICE_POOL.filter((c) => !c.effect.unlockUnitId || !this.loadout.includes(c.effect.unlockUnitId));
      const shuffled = [...pool].sort(() => this.rng() - 0.5);
      this.pendingEraChoices = shuffled.slice(0, 3);
    }
  }

  public pickEraChoice(choiceId: string): boolean {
    const card = this.pendingEraChoices.find((c) => c.id === choiceId);
    if (!card) return false;
    const e = card.effect;
    if (e.atkPct) this.mods.atkPct += e.atkPct;
    if (e.hpPct) this.mods.hpPct += e.hpPct;
    if (e.atkSpeedPct) this.mods.atkSpeedPct += e.atkSpeedPct;
    if (e.armorFlat) this.mods.armorFlat += e.armorFlat;
    if (e.cooldownPct) this.mods.cooldownPct += e.cooldownPct;
    if (e.dropRatePct) this.mods.dropRatePct += e.dropRatePct;
    if (e.squadBonus) this.mods.squadBonus += e.squadBonus;
    if (e.goldFlat) this.gold += e.goldFlat;
    if (e.soulFlat) this.soul += e.soulFlat;
    if (e.coreFlat) this.cores += e.coreFlat;
    if (e.castleHealPct) {
      this.allyCastleHp = Math.min(this.allyCastleMaxHp, Math.round(this.allyCastleHp + this.allyCastleMaxHp * e.castleHealPct));
    }
    if (e.unlockUnitId) {
      if (!this.unlockedMercenaries.includes(e.unlockUnitId)) {
        this.unlockedMercenaries.push(e.unlockUnitId);
      }
      if (!this.loadout.includes(e.unlockUnitId) && this.loadout.length < 8) {
        this.loadout.push(e.unlockUnitId);
      }
    }
    if (e.grantRuneRarity) {
      this.runeInventory.push(rollRune(e.grantRuneRarity, this.rng));
    }
    this.pendingEraChoices = [];
    this.events.push({ kind: 'sfx', sound: 'upgrade' });
    return true;
  }

  /** Commander skill 1: Meteor strike around enemy frontline */
  public castMeteorStrike(): boolean {
    if (this.status !== 'playing' || this.commanderCooldown > 0) return false;
    const enemies = this.units.filter((u) => u.team === 'enemy' && !u.dead).sort((a, b) => a.x - b.x);
    const centerX = enemies.length > 0 ? enemies[0].x + 2.0 : 8;
    const centerZ = enemies.length > 0 ? enemies[0].z : 0;
    this.commanderCooldown = this.commanderMaxCooldown;

    this.events.push({ kind: 'pillar', x: centerX, z: centerZ, color: '#f97316', radius: 5.2 });
    this.events.push({ kind: 'shockwave', x: centerX, z: centerZ, color: '#fb923c', radius: 7.5 });
    this.events.push({ kind: 'shake', intensity: 0.75 });
    this.events.push({ kind: 'sfx', sound: 'meteor' });

    const baseDmg = 180 + this.era * 110;
    for (const enemy of this.units) {
      if (enemy.team !== 'enemy' || enemy.dead) continue;
      if (Math.hypot(enemy.x - centerX, enemy.z - centerZ) <= 7.5) {
        this.applyRawDamageToUnit(enemy, baseDmg, 'magic', true, null);
        if (!enemy.traits.includes('behemoth_unstoppable')) {
          enemy.buffs.stunTimer = Math.max(enemy.buffs.stunTimer, 1.4);
          enemy.x = Math.min(ENEMY_CASTLE_X - 1.2, enemy.x + 2.6);
        }
        applyDragonBurn(enemy, 'ally');
      }
    }
    return true;
  }

  /** Commander skill 2: Holy Rally heals & boosts all allies */
  public castHolyRally(): boolean {
    if (this.status !== 'playing' || this.rallyCooldown > 0) return false;
    this.rallyCooldown = this.rallyMaxCooldown;
    this.events.push({ kind: 'sfx', sound: 'heal' });
    this.events.push({ kind: 'shockwave', x: 0, z: 0, color: '#4ade80', radius: 12 });
    for (const ally of this.units) {
      if (ally.team !== 'ally' || ally.dead) continue;
      const heal = Math.round(ally.maxHp * 0.25);
      ally.hp = Math.min(ally.maxHp, ally.hp + heal);
      ally.buffs.shield = Math.max(ally.buffs.shield, Math.round(ally.maxHp * 0.16));
      ally.buffs.shieldMax = Math.max(ally.buffs.shieldMax, ally.buffs.shield);
      this.events.push({ kind: 'heal', x: ally.x, y: ally.y + 1.8, z: ally.z, amount: heal });
    }
    return true;
  }

  /** Collect all uncollected drops immediately (mobile UX button) */
  public collectAllDrops(): number {
    let count = 0;
    for (const drop of this.drops) {
      if (!drop.collected) {
        drop.magnetizing = true;
        this.collectDrop(drop);
        count++;
      }
    }
    return count;
  }

  public collectDropsNear(worldX: number, worldZ: number, radius = 4.5): number {
    let count = 0;
    for (const drop of this.drops) {
      if (!drop.collected && Math.hypot(drop.x - worldX, drop.z - worldZ) <= radius) {
        drop.magnetizing = true;
        this.collectDrop(drop);
        count++;
      }
    }
    return count;
  }

  private collectDrop(drop: LootDrop): void {
    if (drop.collected) return;
    drop.collected = true;
    this.events.push({ kind: 'sfx', sound: 'coin' });
    if (drop.type === 'gold') {
      const gained = Math.round(drop.value * (1 + this.mods.goldGainPct));
      this.gold += gained;
      this.events.push({ kind: 'pickup', dropId: drop.id, type: 'gold', value: gained });
    } else if (drop.type === 'soul') {
      const gained = Math.round(drop.value * (1 + this.mods.soulGainPct));
      this.soul += gained;
      this.events.push({ kind: 'pickup', dropId: drop.id, type: 'soul', value: gained });
    } else if (drop.type === 'core') {
      this.cores += drop.value;
      this.events.push({ kind: 'pickup', dropId: drop.id, type: 'core', value: drop.value });
      this.events.push({ kind: 'text', x: drop.x, y: 2.2, z: drop.z, text: `+${drop.value} 融合核`, color: '#f97316' });
    } else if (drop.type === 'rune' && drop.rune) {
      this.runeInventory.push(drop.rune);
      this.events.push({ kind: 'pickup', dropId: drop.id, type: 'rune', value: 1, runeName: drop.rune.name });
      this.events.push({ kind: 'text', x: drop.x, y: 2.4, z: drop.z, text: `掉落符文：${drop.rune.name}`, color: '#c084fc' });
    }
  }

  private spawnDrop(x: number, z: number, type: DropType, value: number, rune?: RuneItem): void {
    const drop: LootDrop = {
      id: this.dropCounter++,
      type,
      x: Math.max(ALLY_CASTLE_X + 2, Math.min(ENEMY_CASTLE_X - 2, x + (this.rng() - 0.5) * 1.4)),
      z: Math.max(-BATTLEFIELD_HALF_Z, Math.min(BATTLEFIELD_HALF_Z, z + (this.rng() - 0.5) * 1.4)),
      y: 0.9,
      vy: 4.5 + this.rng() * 1.8,
      value,
      rune,
      collected: false,
      magnetizing: false,
      age: 0,
    };
    this.drops.push(drop);
    this.events.push({ kind: 'drop', drop });
  }

  public step(rawDt: number): void {
    if (this.status !== 'playing') return;
    const clamped = Math.min(0.05, Math.max(0, rawDt));
    const totalDt = clamped * this.speedMult;
    if (this.speedMult === 3) {
      this.stepOnce(totalDt * 0.5);
      if (this.status === 'playing') {
        this.stepOnce(totalDt * 0.5);
      }
    } else {
      this.stepOnce(totalDt);
    }
  }

  private stepOnce(dt: number): void {
    this.timeSec += dt;
    this.eraTimeTimer += dt;

    // Natural time-based era progression
    if (this.era < 5 && this.eraTimeTimer >= ERA_TIME_STEP) {
      this.eraTimeTimer -= ERA_TIME_STEP;
      this.advanceEra(true);
    }

    // Passive economy drip so player never soft-locks and can reach T2-T5 comfortably
    this.passiveGoldTimer += dt;
    if (this.passiveGoldTimer >= 1.0) {
      this.passiveGoldTimer -= 1.0;
      const dripGold = Math.round((10 + this.era * 4) * (1 + this.mods.goldGainPct));
      const dripSoul = this.era >= 3 ? 2 : 1;
      this.gold += dripGold;
      this.soul += dripSoul;
    }

    // Cooldowns
    this.commanderCooldown = Math.max(0, this.commanderCooldown - dt);
    this.rallyCooldown = Math.max(0, this.rallyCooldown - dt);
    for (const id of Object.keys(this.unitCooldowns)) {
      if (this.unitCooldowns[id] > 0) {
        this.unitCooldowns[id] = Math.max(0, this.unitCooldowns[id] - dt);
      }
    }
    if (this.bossAlertTimer > 0) {
      this.bossAlertTimer -= dt;
      if (this.bossAlertTimer <= 0) this.bossAlert = null;
    }
    if (this.streakTimer > 0) {
      this.streakTimer -= dt;
      if (this.streakTimer <= 0) this.streakBanner = null;
    }

    // Auto-merge toggle for smooth late-game mobile play
    if (this.autoMerge) {
      for (const defId of this.loadout) {
        this.mergeEliteUnit(defId);
      }
    }

    // Smart High-Tier Auto-Play Commander AI
    if (this.autoSpawn) {
      this.runAutoCommander(dt);
    }

    // Enemy wave spawning
    this.updateWaves(dt);

    // Aura recalculation
    this.updateAuras();

    // Update units
    this.updateUnits(dt);

    // Defensive castle turrets protect against early rushers
    this.updateCastleTurrets(dt);

    // Enemy garrison emergency counter-attack at 75% / 45% / 20% HP
    this.checkEnemyGarrison();

    // Update loot drops
    for (const drop of this.drops) {
      if (drop.collected) continue;
      drop.age += dt;
      if (drop.y > 0.35 || drop.vy > 0) {
        drop.vy -= 14 * dt;
        drop.y += drop.vy * dt;
        if (drop.y < 0.35) {
          drop.y = 0.35;
          drop.vy = 0;
        }
      }
      // Auto-collect after 9 seconds (or 1.5s in auto-play) so players never lose loot
      if (drop.age >= (this.autoSpawn ? 1.5 : 9.0)) {
        this.collectDrop(drop);
      }
    }
    this.drops = this.drops.filter((d) => !d.collected);

    // Check victory/defeat or Endless citadel reconstruction loop
    if (this.enemyCastleHp <= 0) {
      if (this.stage.isEndless) {
        this.handleEndlessCitadelBreak();
      } else {
        this.enemyCastleHp = 0;
        this.status = 'victory';
        this.earnedEssence += this.stage.rewardEssence;
        this.score += 1000;
        this.events.push({ kind: 'sfx', sound: 'victory' });
      }
    } else if (this.allyCastleHp <= 0) {
      this.allyCastleHp = 0;
      this.status = this.stage.isEndless ? 'victory' : 'defeat';
      this.events.push({ kind: 'sfx', sound: this.stage.isEndless ? 'victory' : 'defeat' });
    }
  }

  private runAutoCommander(dt: number): void {
    // 1. Never block auto-play on pending era choice card
    if (this.pendingEraChoices.length > 0) {
      const rarityScore: Record<string, number> = { legendary: 4, epic: 3, rare: 2, common: 1 };
      const best = [...this.pendingEraChoices].sort(
        (a, b) => (rarityScore[b.rarity] ?? 0) - (rarityScore[a.rarity] ?? 0),
      )[0];
      if (best) {
        this.pickEraChoice(best.id);
        this.events.push({
          kind: 'text',
          x: ALLY_CASTLE_X + 4,
          y: 5.2,
          z: 0,
          text: `托管升T${this.era} · 已选【${best.name}】`,
          color: '#7dd3fc',
        });
      }
    }

    this.autoSpawnTimer += dt;
    if (this.autoSpawnTimer < 0.55) return;
    this.autoSpawnTimer = 0;

    // 2. Assess frontline danger
    let allyAlive = 0;
    let frontEnemyX = Infinity;
    const aliveCountByDef: Record<string, number> = {};
    for (const u of this.units) {
      if (u.dead) continue;
      if (u.team === 'ally') {
        allyAlive += 1;
        aliveCountByDef[u.defId] = (aliveCountByDef[u.defId] ?? 0) + 1;
      } else if (u.x < frontEnemyX) {
        frontEnemyX = u.x;
      }
    }
    const underThreat = allyAlive < 5 || frontEnemyX < ALLY_CASTLE_X + 20;

    // 3. Auto era upgrade (free XP immediately, or save up when safe so T4/T5 dragons & mechs unlock!)
    const xpNeeded = ERA_XP_THRESHOLDS[this.era] ?? 99999;
    const eraGoldCost = ERA_GOLD_COSTS[this.era] ?? 99999;
    if (this.era < 5 && (this.xp >= xpNeeded || (!underThreat && this.gold >= eraGoldCost))) {
      if (this.triggerEraUpgrade() && this.pendingEraChoices.length > 0) {
        const rarityScore: Record<string, number> = { legendary: 4, epic: 3, rare: 2, common: 1 };
        const best = [...this.pendingEraChoices].sort(
          (a, b) => (rarityScore[b.rarity] ?? 0) - (rarityScore[a.rarity] ?? 0),
        )[0];
        if (best) {
          this.pickEraChoice(best.id);
          this.events.push({
            kind: 'text',
            x: ALLY_CASTLE_X + 4,
            y: 5.2,
            z: 0,
            text: `托管升T${this.era} · 已选【${best.name}】`,
            color: '#7dd3fc',
          });
        }
      }
      return;
    }

    // Save gold patiently to reach T4/T5 when army holds the line safely
    if (!underThreat && this.era < 5 && allyAlive >= 6 && this.gold >= Math.floor(eraGoldCost * 0.35)) {
      return;
    }

    // 4. Auto mythic fusion whenever ready
    for (const r of FUSION_RECIPES) {
      if (this.triggerFusion(r.id)) return;
    }

    // 5. Smart save-and-summon: save for highest unlocked tier (including unlocked mythics) when safe
    const candidateIds = Array.from(new Set([...this.loadout, ...this.unlockedMythics]));
    const unlockedReady = candidateIds
      .filter((id) => this.isUnitUnlocked(id) && (this.unitCooldowns[id] ?? 0) <= 0)
      .map((id) => UNIT_MAP[id])
      .filter((d): d is UnitDefinition => Boolean(d) && this.soul >= d.costSoul);

    if (unlockedReady.length > 0) {
      unlockedReady.sort(
        (a, b) =>
          Number(Boolean(b.isMythic)) - Number(Boolean(a.isMythic)) ||
          b.tier - a.tier ||
          (aliveCountByDef[a.id] ?? 0) - (aliveCountByDef[b.id] ?? 0) ||
          b.costGold - a.costGold,
      );
      const topGoal = unlockedReady[0];
      if (this.gold >= topGoal.costGold) {
        this.summonUnit(topGoal.id);
        return;
      }
      // Save gold patiently for high-tier powerhouses when line is stable
      if (topGoal.tier >= 2 && !underThreat) {
        // Still allow auto star upgrade if sitting on large surplus (not waiting long)
        if (this.gold >= 480 && allyAlive >= 8) {
          this.tryAutoUpgradeTopUnit();
        }
        return;
      }
      // Emergency defense when line is threatened
      const cheapAffordable = [...unlockedReady]
        .filter((d) => this.gold >= d.costGold)
        .sort((a, b) => b.tier - a.tier || a.costGold - b.costGold);
      if (cheapAffordable.length > 0) {
        this.summonUnit(cheapAffordable[0].id);
        return;
      }
    }

    // 6. Auto upgrade top-tier unit star when rich and army is strong
    if (this.gold >= 480 && allyAlive >= 8) {
      this.tryAutoUpgradeTopUnit();
    }
  }

  private tryAutoUpgradeTopUnit(): void {
    const candidates = Array.from(new Set([...this.loadout, ...this.unlockedMythics]))
      .filter((id) => this.isUnitUnlocked(id))
      .map((id) => UNIT_MAP[id])
      .filter((d): d is UnitDefinition => Boolean(d))
      .sort((a, b) => Number(Boolean(b.isMythic)) - Number(Boolean(a.isMythic)) || b.tier - a.tier);
    for (const def of candidates) {
      if (this.upgradeUnitStar(def.id)) break;
    }
  }

  private checkEnemyGarrison(): void {
    if (this.enemyCastleHp <= 100 || this.enemyCastleMaxHp <= 0) return;
    const ratio = this.enemyCastleHp / this.enemyCastleMaxHp;
    const thresholds: Array<[number, number]> = [
      [0.75, 75],
      [0.45, 45],
      [0.20, 20],
    ];
    for (const [frac, key] of thresholds) {
      if (ratio <= frac && !this.enemyGarrisonThresholds.has(key)) {
        this.enemyGarrisonThresholds.add(key);
        const pool =
          this.stage.enemyFaction === 'human'
            ? ['paladin', 'iron_infantry', 'longbow_ranger']
            : this.stage.enemyFaction === 'beast'
              ? ['demon_bull', 'war_bull', 'wolf_rider']
              : ['hell_knight', 'skeleton_guard', 'skeleton_archer', 'necromancer'];
        const count = key === 20 ? 4 : 3;
        const scale = 1 + this.endlessRound * 0.25;
        for (let i = 0; i < count; i++) {
          const uid = pool[i % pool.length];
          this.spawnUnitById(uid, 'enemy', ENEMY_CASTLE_X - 3.2 - i * 0.7, (this.rng() - 0.5) * 7.2, false, i === 0 && key === 20, scale);
        }
        this.bossAlert = '⚠ 敌堡紧急守军出击！';
        this.bossAlertTimer = 3.2;
        this.events.push({ kind: 'shockwave', x: ENEMY_CASTLE_X - 2.2, z: 0, color: '#f43f5e', radius: 4.5 });
        this.events.push({ kind: 'sfx', sound: 'boss' });
        break;
      }
    }
  }

  private handleEndlessCitadelBreak(): void {
    this.endlessRound += 1;
    this.enemyGarrisonThresholds.clear();
    this.enemyCastleMaxHp = Math.round(this.stage.enemyCastleHp * (1 + this.endlessRound * 0.65));
    this.enemyCastleHp = this.enemyCastleMaxHp;
    const rewardGold = 280 + this.endlessRound * 120;
    const rewardSoul = 24 + this.endlessRound * 10;
    this.gold += rewardGold;
    this.soul += rewardSoul;
    this.cores += 1;
    this.earnedEssence += 35;
    this.score += 1500;
    this.allyCastleHp = Math.min(this.allyCastleMaxHp, Math.round(this.allyCastleHp + this.allyCastleMaxHp * 0.25));
    this.runeInventory.push(rollRune(this.endlessRound % 2 === 0 ? 'legendary' : 'epic', this.rng));

    this.bossAlert = `🏆 攻破第 ${this.endlessRound} 座深渊主堡！敌堡重构强化 · 赏金翻倍！`;
    this.bossAlertTimer = 4.6;
    this.events.push({ kind: 'pillar', x: ENEMY_CASTLE_X - 1, z: 0, color: '#fde047', radius: 6.0 });
    this.events.push({ kind: 'shockwave', x: ENEMY_CASTLE_X - 1, z: 0, color: '#38bdf8', radius: 10.0 });
    this.events.push({ kind: 'shake', intensity: 0.9 });
    this.events.push({ kind: 'sfx', sound: 'victory' });
    this.events.push({ kind: 'text', x: ENEMY_CASTLE_X - 4, y: 4.6, z: 0, text: `+${rewardGold}金 +${rewardSoul}魂 +1融合核`, color: '#fde047' });
  }

  private updateCastleTurrets(dt: number): void {
    this.allyTurretCd -= dt;
    if (this.allyTurretCd <= 0) {
      let target: UnitInstance | null = null;
      let minDist = 16;
      for (const u of this.units) {
        if (u.dead || u.team !== 'enemy') continue;
        const d = Math.abs(u.x - ALLY_CASTLE_X);
        if (d <= minDist) {
          minDist = d;
          target = u;
        }
      }
      if (target) {
        this.allyTurretCd = 1.25;
        this.events.push({
          kind: 'projectile',
          x1: ALLY_CASTLE_X - 2.4, y1: 5.8, z1: 0,
          x2: target.x, y2: target.y + 1.0, z2: target.z,
          color: '#38bdf8',
          speed: 28,
          arc: 0.7,
          kindTag: 'magic',
        });
        this.events.push({ kind: 'sfx', sound: 'arrow' });
        this.applyRawDamageToUnit(target, 36 + this.era * 22, 'physical', false, null);
      }
    }

    this.enemyTurretCd -= dt;
    if (this.enemyTurretCd <= 0) {
      let target: UnitInstance | null = null;
      let minDist = 16;
      for (const u of this.units) {
        if (u.dead || u.team !== 'ally') continue;
        const d = Math.abs(u.x - ENEMY_CASTLE_X);
        if (d <= minDist) {
          minDist = d;
          target = u;
        }
      }
      if (target) {
        this.enemyTurretCd = 1.25;
        this.events.push({
          kind: 'projectile',
          x1: ENEMY_CASTLE_X + 2.2, y1: 6.0, z1: 0,
          x2: target.x, y2: target.y + 1.0, z2: target.z,
          color: '#f43f5e',
          speed: 28,
          arc: 0.7,
          kindTag: 'magic',
        });
        this.applyRawDamageToUnit(target, 28 + this.stage.id * 14 + this.endlessRound * 10, 'magic', false, null);
      }
    }
  }

  private updateWaves(dt: number): void {
    const enemyCount = this.units.filter((u) => u.team === 'enemy' && !u.dead).length;
    if (enemyCount >= ENEMY_UNIT_CAP) return;

    if (this.stage.isEndless) {
      this.endlessWaveTimer -= dt;
      if (this.endlessWaveTimer <= 0) {
        this.waveIndex += 1;
        this.waveLabel = `无尽第 ${this.waveIndex} 波`;
        this.endlessWaveTimer = Math.max(9.5, 16 - this.waveIndex * 0.25);
        const scale = 1 + (this.waveIndex - 1) * 0.14;
        const pool = ['skeleton_guard', 'berserker_orc', 'iron_infantry', 'skeleton_archer', 'longbow_ranger', 'abyss_spider', 'war_bull', 'wolf_rider', 'paladin', 'demon_bull', 'royal_cavalry', 'necromancer', 'hell_knight', 'archmage', 'armored_triceratops', 'holy_dragon', 'abyss_dragon', 'ancient_behemoth'];
        const maxTierIdx = Math.min(pool.length, 4 + this.waveIndex * 2);
        const picks = Math.min(4, 2 + Math.floor(this.waveIndex / 3));
        for (let p = 0; p < picks; p++) {
          const id = pool[Math.floor(this.rng() * maxTierIdx)];
          const count = id.includes('dragon') || id === 'ancient_behemoth' ? 1 : Math.min(4, 2 + Math.floor(this.waveIndex / 4));
          for (let c = 0; c < count; c++) {
            this.spawnUnitById(id, 'enemy', ENEMY_CASTLE_X - 2.6 - c * 0.8, (this.rng() - 0.5) * 8.0, false, false, scale);
          }
        }
        if (this.waveIndex % 4 === 0) {
          const bosses = ['holy_arbiter', 'hell_charger', 'primal_behemoth_king', 'calamity_dragon', 'eternal_lich_king'];
          const bid = bosses[Math.floor((this.waveIndex / 4 - 1) % bosses.length)];
          this.spawnUnitById(bid, 'enemy', ENEMY_CASTLE_X - 3.5, 0, true, false, scale * 0.9);
        }
      }
      return;
    }

    for (let i = 0; i < this.stage.waves.length; i++) {
      if (this.spawnedWaves.has(i)) continue;
      const wave = this.stage.waves[i];
      if (this.timeSec >= wave.timeSec) {
        this.spawnedWaves.add(i);
        this.waveIndex = i + 1;
        this.waveLabel = wave.title;
        for (const entry of wave.entries) {
          for (let k = 0; k < entry.count; k++) {
            this.spawnUnitById(entry.unitId, 'enemy', ENEMY_CASTLE_X - 2.8 - k * 0.9, (this.rng() - 0.5) * 8.0, Boolean(entry.isBoss));
          }
        }
      }
    }

    // Continuous pressure after scripted waves so battle never turns empty
    const lastWaveTime = this.stage.waves[this.stage.waves.length - 1]?.timeSec ?? 90;
    if (this.timeSec > lastWaveTime + this.stage.waveInterval) {
      this.endlessWaveTimer -= dt;
      if (this.endlessWaveTimer <= 0) {
        this.endlessWaveTimer = this.stage.waveInterval;
        const pool = this.stage.enemyFaction === 'human'
          ? ['iron_infantry', 'longbow_ranger', 'paladin', 'royal_cavalry']
          : this.stage.enemyFaction === 'beast'
            ? ['berserker_orc', 'war_bull', 'wolf_rider', 'demon_bull']
            : ['skeleton_guard', 'skeleton_archer', 'abyss_spider', 'necromancer', 'hell_knight'];
        const pick = pool[Math.floor(this.rng() * pool.length)];
        this.spawnUnitById(pick, 'enemy', ENEMY_CASTLE_X - 2.8, (this.rng() - 0.5) * 8.0);
        this.spawnUnitById(pool[0], 'enemy', ENEMY_CASTLE_X - 3.6, (this.rng() - 0.5) * 8.0);
      }
    }
  }

  private updateAuras(): void {
    for (const u of this.units) {
      u.auraAtkSpeedBonus = 0;
      u.auraArmorBonus = 0;
    }
    const leaders = this.units.filter((u) => !u.dead && u.traits.includes('commander_aura'));
    for (const leader of leaders) {
      for (const ally of this.units) {
        if (ally.dead || ally.team !== leader.team) continue;
        if (Math.hypot(ally.x - leader.x, ally.z - leader.z) <= 6.0) {
          ally.auraAtkSpeedBonus = Math.max(ally.auraAtkSpeedBonus, 0.15);
          ally.auraArmorBonus = Math.max(ally.auraArmorBonus, 12);
        }
      }
    }
  }

  private updateUnits(dt: number): void {
    const alive = this.units.filter((u) => !u.dead);

    for (const u of alive) {
      if (u.dead) continue;
      if (u.hitFlashTimer > 0) u.hitFlashTimer = Math.max(0, u.hitFlashTimer - dt);
      if (u.animTimer > 0) u.animTimer = Math.max(0, u.animTimer - dt);
      if (u.attackCooldown > 0) u.attackCooldown = Math.max(0, u.attackCooldown - dt);

      // Tick buffs
      if (u.buffs.slowTimer > 0) u.buffs.slowTimer = Math.max(0, u.buffs.slowTimer - dt);
      if (u.buffs.stunTimer > 0) u.buffs.stunTimer = Math.max(0, u.buffs.stunTimer - dt);
      if (u.buffs.undyingTimer > 0) u.buffs.undyingTimer = Math.max(0, u.buffs.undyingTimer - dt);
      if (u.buffs.armorShredTimer > 0) {
        u.buffs.armorShredTimer -= dt;
        if (u.buffs.armorShredTimer <= 0) u.buffs.armorShredStacks = 0;
      }

      // Dragon breath burn DoT
      if (u.buffs.burnTimer > 0) {
        u.buffs.burnTimer -= dt;
        const burnTick = u.buffs.burnDps * dt;
        if (burnTick > 0) {
          u.hp -= burnTick;
          if (Math.floor((u.buffs.burnTimer + dt) * 2) !== Math.floor(u.buffs.burnTimer * 2)) {
            this.events.push({ kind: 'damage', x: u.x, y: u.y + 1.8, z: u.z, amount: Math.max(1, Math.round(u.buffs.burnDps * 0.5)), damageType: 'magic', isCrit: false, isBurn: true });
          }
          if (u.hp <= 0) {
            this.handleUnitDeath(u, null);
            continue;
          }
        }
      }

      // 【圣盾】periodic shield refresh
      if (u.traits.includes('holy_shield')) {
        u.buffs.shieldCooldown -= dt;
        if (u.buffs.shieldCooldown <= 0) {
          u.buffs.shieldCooldown = 8.0;
          u.buffs.shieldMax = Math.round(u.maxHp * 0.18);
          u.buffs.shield = u.buffs.shieldMax;
          this.events.push({ kind: 'text', x: u.x, y: u.y + 2.2, z: u.z, text: '圣盾', color: '#fde68a' });
        }
      }

      // 【圣光愈合】periodic AoE ally heal
      if (u.traits.includes('holy_heal')) {
        u.buffs.healCooldown -= dt;
        if (u.buffs.healCooldown <= 0) {
          u.buffs.healCooldown = 3.5;
          const injured = alive
            .filter((o) => !o.dead && o.team === u.team && o.hp < o.maxHp && Math.hypot(o.x - u.x, o.z - u.z) <= 4.5)
            .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)
            .slice(0, 4);
          for (const mate of injured) {
            const heal = Math.round(mate.maxHp * 0.07);
            mate.hp = Math.min(mate.maxHp, mate.hp + heal);
            this.events.push({ kind: 'heal', x: mate.x, y: mate.y + 1.6, z: mate.z, amount: heal });
          }
        }
      }

      // Stun check
      if (u.buffs.stunTimer > 0) {
        u.animState = 'idle';
        continue;
      }

      // Find nearest valid target
      let target: UnitInstance | null = null;
      let minDist = Infinity;
      for (const other of alive) {
        if (other.dead || other.team === u.team) continue;
        if (!canAttackTarget(u.range, u.traits, other.traits)) continue;
        const d = Math.hypot(other.x - u.x, other.z - u.z);
        if (d < minDist) {
          minDist = d;
          target = other;
        }
      }

      const enemyCastleX = u.team === 'ally' ? ENEMY_CASTLE_X : ALLY_CASTLE_X;
      const distCastle = Math.abs(enemyCastleX - u.x);

      // Attack castle if in range and no closer unit blocking
      const attackCastle = distCastle <= u.range + 1.6 && (!target || distCastle < minDist);

      if (attackCastle) {
        u.buffs.chargeRunTime = 0;
        u.animState = u.animTimer > 0 ? 'attack' : 'idle';
        if (u.attackCooldown <= 0) {
          this.performCastleAttack(u, enemyCastleX);
        }
        continue;
      }

      if (target && minDist <= u.range + 0.55) {
        u.buffs.chargeRunTime = 0;
        u.targetUid = target.uid;
        u.animState = u.animTimer > 0 ? 'attack' : 'idle';
        if (u.attackCooldown <= 0) {
          this.performAttack(u, target, alive);
        }
        continue;
      }

      // Move toward target or enemy castle
      const moveSpeed = getEffectiveMoveSpeed(u);
      const goalX = target ? target.x : enemyCastleX;
      const goalZ = target ? target.z : u.z * 0.92;
      const dx = goalX - u.x;
      const dz = goalZ - u.z;
      const dist = Math.hypot(dx, dz) || 1;
      u.x += (dx / dist) * moveSpeed * dt * 0.78;
      u.z += (dz / dist) * moveSpeed * dt * 0.56;
      u.z = Math.max(-BATTLEFIELD_HALF_Z, Math.min(BATTLEFIELD_HALF_Z, u.z));
      u.x = Math.max(ALLY_CASTLE_X + 1.2, Math.min(ENEMY_CASTLE_X - 1.2, u.x));
      u.facing = dx >= 0 ? 1 : -1;
      u.animState = 'move';

      // 【冲锋践踏】charge buildup
      if (u.traits.includes('trample_charge')) {
        u.buffs.chargeRunTime += dt;
        if (u.buffs.chargeRunTime >= 2.2) {
          u.buffs.chargeReady = true;
        }
      }
    }

    // Gentle lane separation so units form readable squads instead of collapsing into 1 pixel
    for (let i = 0; i < alive.length; i++) {
      const a = alive[i];
      if (a.dead) continue;
      for (let j = i + 1; j < alive.length; j++) {
        const b = alive[j];
        if (b.dead || a.team !== b.team) continue;
        if (a.traits.includes('airborne') !== b.traits.includes('airborne')) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const dSq = dx * dx + dz * dz;
        const minSep = 0.85;
        if (dSq > 0.0001 && dSq < minSep * minSep) {
          const d = Math.sqrt(dSq);
          const push = (minSep - d) * 0.35;
          const nx = dx / d;
          const nz = dz / d;
          a.x -= nx * push * dt * 10;
          a.z -= nz * push * dt * 10;
          b.x += nx * push * dt * 10;
          b.z += nz * push * dt * 10;
        }
      }
    }

    // Advance death animations and prune corpses
    for (const u of this.units) {
      if (u.dead) {
        u.deathTimer += dt;
      }
    }
    this.units = this.units.filter((u) => !u.dead || u.deathTimer < 1.1);
  }

  private performCastleAttack(u: UnitInstance, castleX: number): void {
    const as = getEffectiveAttackSpeed(u);
    u.attackCooldown = 1 / as;
    u.animTimer = Math.min(0.45, 0.7 / as);
    u.animState = 'attack';
    u.attackSeq += 1;

    const isCrit = this.rng() < u.critChance;
    const dmg = calcDamage({
      rawAttack: u.attack,
      damageType: u.damageType,
      targetArmorType: 'building',
      targetArmor: 42,
      targetMagicRes: 42,
      attackerTraits: u.traits,
      isCrit,
      critMult: u.critMult,
    });

    if (u.range >= 4.5) {
      this.events.push({
        kind: 'projectile',
        x1: u.x, y1: u.y + 1.3, z1: u.z,
        x2: castleX, y2: 2.2, z2: 0,
        color: u.accentColor,
        speed: u.projectileSpeed || 18,
        arc: u.role === 'ranged' ? 1.8 : 0.4,
        kindTag: u.role === 'ranged' ? 'arrow' : 'magic',
      });
    } else {
      this.events.push({ kind: 'slash', x: castleX - u.facing * 1.4, y: 1.5, z: u.z, facing: u.facing, color: u.accentColor, scale: u.scale });
    }

    if (u.team === 'ally') {
      this.enemyCastleHp = Math.max(0, this.enemyCastleHp - dmg);
    } else {
      this.allyCastleHp = Math.max(0, this.allyCastleHp - dmg);
    }
    this.events.push({ kind: 'damage', x: castleX - u.facing * 1.5, y: 3.4, z: 0, amount: dmg, damageType: u.damageType, isCrit });
    this.events.push({ kind: 'shake', intensity: 0.14 });
    this.events.push({ kind: 'sfx', sound: 'hit' });
  }

  private performAttack(attacker: UnitInstance, target: UnitInstance, allUnits: UnitInstance[]): void {
    const as = getEffectiveAttackSpeed(attacker);
    attacker.attackCooldown = 1 / as;
    attacker.animTimer = Math.min(0.45, 0.7 / as);
    attacker.animState = 'attack';
    attacker.attackSeq += 1;
    attacker.facing = target.x >= attacker.x ? 1 : -1;

    const isMelee = attacker.range < 4.5;
    let bonusMult = 1.0;

    // 【冲锋践踏】first hit after run
    const isChargeHit = attacker.buffs.chargeReady;
    if (isChargeHit) {
      attacker.buffs.chargeReady = false;
      attacker.buffs.chargeRunTime = 0;
      bonusMult *= 2.1;
      this.events.push({ kind: 'shockwave', x: target.x, z: target.z, color: '#fbbf24', radius: 2.4 });
      this.events.push({ kind: 'text', x: target.x, y: 2.6, z: target.z, text: '冲锋!', color: '#fcd34d' });
      this.events.push({ kind: 'shake', intensity: 0.25 });
      for (const other of allUnits) {
        if (other.dead || other.team === attacker.team) continue;
        if (Math.hypot(other.x - target.x, other.z - target.z) <= 2.2) {
          if (!other.traits.includes('behemoth_unstoppable')) {
            other.buffs.stunTimer = Math.max(other.buffs.stunTimer, 0.8);
            other.x += attacker.facing * 1.3;
          }
        }
      }
    }

    // Visual VFX by attack type
    if (attacker.traits.includes('dragon_breath')) {
      this.events.push({ kind: 'breath', x: attacker.x + attacker.facing * 1.2, y: attacker.y + 0.6, z: attacker.z, facing: attacker.facing, range: 6.5, color: attacker.accentColor });
      this.events.push({ kind: 'sfx', sound: 'breath' });
      const coneHits = allUnits.filter((o) => {
        if (o.dead || o.team === attacker.team) return false;
        const dx = (o.x - attacker.x) * attacker.facing;
        return dx >= -0.5 && dx <= 6.5 && Math.abs(o.z - attacker.z) <= 3.0;
      });
      for (const victim of coneHits) {
        this.resolveSingleHit(attacker, victim, bonusMult, isMelee, false);
        applyDragonBurn(victim, attacker.team);
      }
      if (coneHits.length === 0) {
        this.resolveSingleHit(attacker, target, bonusMult, isMelee, false);
        applyDragonBurn(target, attacker.team);
      }
      return;
    }

    if (!isMelee) {
      this.events.push({
        kind: 'projectile',
        x1: attacker.x, y1: attacker.y + 1.2, z1: attacker.z,
        x2: target.x, y2: target.y + 1.0, z2: target.z,
        color: attacker.accentColor,
        speed: attacker.projectileSpeed || 18,
        arc: attacker.role === 'ranged' ? 1.4 : 0.25,
        kindTag: attacker.role === 'ranged' ? 'arrow' : 'magic',
      });
      this.events.push({ kind: 'sfx', sound: attacker.role === 'ranged' ? 'arrow' : 'magic' });
    } else {
      this.events.push({ kind: 'slash', x: (attacker.x + target.x) * 0.5, y: attacker.y + 1.1, z: target.z, facing: attacker.facing, color: attacker.accentColor, scale: attacker.scale });
      this.events.push({ kind: 'sfx', sound: 'hit' });
    }

    // Main hit
    this.resolveSingleHit(attacker, target, bonusMult, isMelee, false);

    // 【连射散射】2 extra targets at 70% damage
    if (attacker.traits.includes('multishot')) {
      const extras = allUnits
        .filter((o) => !o.dead && o.team !== attacker.team && o.uid !== target.uid && canAttackTarget(attacker.range, attacker.traits, o.traits) && Math.hypot(o.x - attacker.x, o.z - attacker.z) <= attacker.range + 1.2)
        .slice(0, 2);
      for (const extra of extras) {
        this.events.push({
          kind: 'projectile',
          x1: attacker.x, y1: attacker.y + 1.2, z1: attacker.z,
          x2: extra.x, y2: extra.y + 1.0, z2: extra.z,
          color: attacker.accentColor,
          speed: attacker.projectileSpeed || 18,
          arc: 1.5,
          kindTag: 'arrow',
        });
        this.resolveSingleHit(attacker, extra, bonusMult * 0.7, isMelee, false);
      }
    }

    // 【连锁闪电】bounces up to 3 extra enemies with 0.8x decay
    if (attacker.traits.includes('chain_lightning')) {
      this.events.push({ kind: 'sfx', sound: 'lightning' });
      const visited = new Set<number>([target.uid]);
      let prev = target;
      let mult = bonusMult;
      for (let b = 0; b < 3; b++) {
        mult *= 0.8;
        const next = allUnits.find((o) => !o.dead && o.team !== attacker.team && !visited.has(o.uid) && Math.hypot(o.x - prev.x, o.z - prev.z) <= 4.5);
        if (!next) break;
        visited.add(next.uid);
        this.events.push({ kind: 'lightning', x1: prev.x, y1: prev.y + 1.2, z1: prev.z, x2: next.x, y2: next.y + 1.2, z2: next.z, color: attacker.accentColor });
        this.resolveSingleHit(attacker, next, mult, false, true);
        prev = next;
      }
    }

    // Splash AoE for heavy units (if not already dragon_breath)
    if (attacker.aoeRadius > 0 && !attacker.traits.includes('dragon_breath')) {
      for (const other of allUnits) {
        if (other.dead || other.team === attacker.team || other.uid === target.uid) continue;
        if (Math.hypot(other.x - target.x, other.z - target.z) <= attacker.aoeRadius) {
          this.resolveSingleHit(attacker, other, bonusMult * 0.55, isMelee, true);
        }
      }
    }
  }

  private resolveSingleHit(attacker: UnitInstance, target: UnitInstance, bonusMult: number, isMelee: boolean, isSecondary: boolean): void {
    if (target.dead) return;
    const isCrit = this.rng() < attacker.critChance;
    const effArmor = target.armor + target.auraArmorBonus;
    let dmg = calcDamage({
      rawAttack: attacker.attack,
      damageType: attacker.damageType,
      targetArmorType: target.armorType,
      targetArmor: effArmor,
      targetArmorShred: target.buffs.armorShredStacks * 10,
      targetMagicRes: target.magicRes,
      attackerTraits: attacker.traits,
      targetTraits: target.traits,
      isMelee,
      isCrit,
      critMult: attacker.critMult,
      bonusMult,
    });

    // 【斩杀处决】extra true damage below 28% HP
    const execBonus = getExecuteBonusDamage(attacker, target.hp, target.maxHp);
    if (execBonus > 0) {
      dmg += execBonus;
      this.events.push({ kind: 'text', x: target.x, y: target.y + 2.4, z: target.z, text: '斩杀!', color: '#f87171' });
    }

    // Apply on-hit debuffs
    if (attacker.traits.includes('armor_sunder')) applyArmorSunder(target);
    if (attacker.traits.includes('frost_slow')) applyFrostSlow(target);

    // Knockback on primary hit
    if (!isSecondary) {
      const kb = calcKnockbackDistance(attacker.knockback, target.mass, target.traits);
      if (kb > 0.1) {
        target.x = Math.max(ALLY_CASTLE_X + 1.2, Math.min(ENEMY_CASTLE_X - 1.2, target.x + attacker.facing * Math.min(1.6, kb)));
      }
    }

    const dealt = this.applyRawDamageToUnit(target, dmg, attacker.damageType, isCrit, attacker);

    // 【嗜血狂暴】lifesteal
    const ls = getLifestealFraction(attacker);
    if (ls > 0 && dealt > 0 && !attacker.dead) {
      const heal = Math.max(1, Math.round(dealt * ls));
      attacker.hp = Math.min(attacker.maxHp, attacker.hp + heal);
    }

    // 【反伤荆棘】
    const reflect = getThornsReflect(target.traits, isMelee, dealt);
    if (reflect > 0 && !attacker.dead && !isSecondary) {
      this.applyRawDamageToUnit(attacker, reflect, 'physical', false, null);
    }
  }

  private applyRawDamageToUnit(target: UnitInstance, amount: number, damageType: UnitInstance['damageType'], isCrit: boolean, killer: UnitInstance | null): number {
    if (target.dead) return 0;
    if (target.buffs.undyingTimer > 0) {
      this.events.push({ kind: 'text', x: target.x, y: target.y + 2.1, z: target.z, text: '不屈', color: '#fde047' });
      return 0;
    }

    target.hitFlashTimer = 0.12;
    let remaining = amount;
    if (target.buffs.shield > 0) {
      const absorbed = Math.min(target.buffs.shield, remaining);
      target.buffs.shield -= absorbed;
      remaining -= absorbed;
    }
    target.hp -= remaining;
    this.events.push({ kind: 'damage', x: target.x, y: target.y + 1.7, z: target.z, amount, damageType, isCrit });
    if (isCrit) {
      this.events.push({ kind: 'sfx', sound: 'crit' });
    }

    if (target.hp <= 0) {
      // 【不屈战魂】first lethal save
      if (target.traits.includes('undying_will') && !target.buffs.undyingUsed) {
        target.buffs.undyingUsed = true;
        target.buffs.undyingTimer = 2.5;
        target.hp = 1;
        this.events.push({ kind: 'text', x: target.x, y: target.y + 2.6, z: target.z, text: '不屈战魂！', color: '#fde047' });
        return amount;
      }
      this.handleUnitDeath(target, killer);
    }
    return amount;
  }

  private handleUnitDeath(unit: UnitInstance, killer: UnitInstance | null): void {
    if (unit.dead) return;
    unit.dead = true;
    unit.hp = 0;
    unit.animState = 'death';
    unit.deathTimer = 0;
    unit.x = Math.max(ALLY_CASTLE_X + 1.2, Math.min(ENEMY_CASTLE_X - 1.2, unit.x - unit.facing * 0.65));
    this.events.push({ kind: 'death', unitUid: unit.uid, x: unit.x, z: unit.z, team: unit.team });

    // 【亡语分裂】summon 2 skeleton minions on death
    if (unit.traits.includes('death_split')) {
      for (let i = 0; i < 2; i++) {
        this.spawnUnitById('skeleton_minion', unit.team, unit.x + (i === 0 ? -0.45 : 0.45), unit.z + (i === 0 ? -0.5 : 0.5));
      }
    }

    if (unit.team === 'enemy') {
      this.kills += 1;
      if (!this.hitMilestones.has(this.kills)) {
        const banner =
          this.kills === 10
            ? '🔥 十连斩 · 势如破竹！'
            : this.kills === 25
              ? '⚡ 二十五斩 · 锐不可当！'
              : this.kills === 50
                ? '👑 五十斩 · 军团碾压！'
                : this.kills === 100
                  ? '🌌 百人斩 · 万界无双！'
                  : null;
        if (banner) {
          this.hitMilestones.add(this.kills);
          this.streakBanner = banner;
          this.streakTimer = 2.0;
        }
      }
      const th = killer ? getTreasureHunterBonus(killer.traits) : { dropMult: 1, goldMult: 1 };
      const goldGain = Math.round(unit.bountyGold * (1 + this.mods.goldGainPct) * th.goldMult);
      const soulGain = Math.round(unit.bountySoul * (1 + this.mods.soulGainPct));
      const xpGain = Math.round(unit.bountyXp * (1 + this.mods.xpGainPct));

      this.gold += goldGain;
      this.soul += soulGain;
      this.xp += xpGain;
      this.score += unit.bountyXp * 15;
      if (unit.isBoss) this.earnedEssence += 15;

      // 【魂能汲取】bonus gold + xp on kill
      if (killer && killer.traits.includes('mana_siphon')) {
        this.gold += 6;
        this.xp += 2;
      }

      // Loot drops
      const baseDropChance = (unit.isBoss ? 1.0 : unit.isElite ? 0.85 : 0.28) * (1 + this.mods.dropRatePct) * th.dropMult;
      if (unit.isBoss) {
        this.spawnDrop(unit.x, unit.z, 'core', 1);
        this.spawnDrop(unit.x + 0.8, unit.z, 'rune', 1, rollRune(this.rng() < 0.35 ? 'legendary' : 'epic', this.rng));
        this.events.push({ kind: 'sfx', sound: 'drop' });
      } else if (this.rng() < baseDropChance) {
        const r = this.rng();
        if (r < 0.1) {
          this.spawnDrop(unit.x, unit.z, 'core', 1);
          this.events.push({ kind: 'sfx', sound: 'drop' });
        } else if (r < 0.28) {
          this.spawnDrop(unit.x, unit.z, 'rune', 1, rollRune(undefined, this.rng));
          this.events.push({ kind: 'sfx', sound: 'drop' });
        } else if (r < 0.58) {
          this.spawnDrop(unit.x, unit.z, 'soul', 6 + this.era * 2);
        } else {
          this.spawnDrop(unit.x, unit.z, 'gold', 22 + this.era * 8);
        }
      }
    }
  }

  public getSnapshot(): BattleSnapshot {
    const aliveByDef: Record<string, number> = {};
    const mergeableByDef: Record<string, boolean> = {};
    let allyCount = 0;
    let enemyCount = 0;
    let allyFrontX = -Infinity;
    let enemyFrontX = Infinity;
    for (const u of this.units) {
      if (u.dead) continue;
      if (u.team === 'ally') {
        allyCount++;
        if (u.x > allyFrontX) allyFrontX = u.x;
        if (!u.isElite) {
          aliveByDef[u.defId] = (aliveByDef[u.defId] ?? 0) + 1;
        }
      } else {
        enemyCount++;
        if (u.x < enemyFrontX) enemyFrontX = u.x;
      }
    }
    for (const id of Object.keys(aliveByDef)) {
      if (aliveByDef[id] >= ELITE_MERGE_COUNT && !UNIT_MAP[id]?.isMythic) {
        mergeableByDef[id] = true;
      }
    }
    const xpNeeded = ERA_XP_THRESHOLDS[this.era] ?? 99999;
    const eraGoldCost = ERA_GOLD_COSTS[this.era] ?? 99999;
    const canUpgradeEraByXp = this.era < 5 && this.xp >= xpNeeded;
    const canUpgradeEraByGold = this.era < 5 && this.gold >= eraGoldCost;

    let frontlinePct = 0.5;
    if (allyCount > 0 && enemyCount > 0) {
      const midX = (allyFrontX + enemyFrontX) * 0.5;
      frontlinePct = Math.max(0.06, Math.min(0.94, (midX - ALLY_CASTLE_X) / (ENEMY_CASTLE_X - ALLY_CASTLE_X)));
    } else if (allyCount > 0) {
      frontlinePct = Math.max(0.06, Math.min(0.94, (allyFrontX - ALLY_CASTLE_X) / (ENEMY_CASTLE_X - ALLY_CASTLE_X)));
    } else if (enemyCount > 0) {
      frontlinePct = Math.max(0.06, Math.min(0.94, (enemyFrontX - ALLY_CASTLE_X) / (ENEMY_CASTLE_X - ALLY_CASTLE_X)));
    }

    return {
      status: this.status,
      stageId: this.stage.id,
      stageName: this.stage.name,
      isEndless: Boolean(this.stage.isEndless),
      endlessRound: this.endlessRound,
      faction: this.faction,
      timeSec: this.timeSec,
      era: this.era,
      eraProgress: this.era >= 5 ? 1 : Math.min(1, this.eraTimeTimer / ERA_TIME_STEP),
      xp: this.xp,
      xpToNextEra: xpNeeded,
      eraGoldCost,
      canUpgradeEra: canUpgradeEraByXp || canUpgradeEraByGold,
      canUpgradeEraByXp,
      canUpgradeEraByGold,
      frontlinePct,
      streakBanner: this.streakBanner,
      pendingEraChoices: this.pendingEraChoices,
      gold: this.gold,
      soul: this.soul,
      cores: this.cores,
      kills: this.kills,
      waveIndex: this.waveIndex,
      waveLabel: this.waveLabel,
      allyCastleHp: this.allyCastleHp,
      allyCastleMaxHp: this.allyCastleMaxHp,
      enemyCastleHp: this.enemyCastleHp,
      enemyCastleMaxHp: this.enemyCastleMaxHp,
      allyCount,
      enemyCount,
      allyCap: ALLY_UNIT_CAP,
      enemyCap: ENEMY_UNIT_CAP,
      commanderCooldown: this.commanderCooldown,
      commanderMaxCooldown: this.commanderMaxCooldown,
      rallyCooldown: this.rallyCooldown,
      rallyMaxCooldown: this.rallyMaxCooldown,
      autoSpawn: this.autoSpawn,
      autoMerge: this.autoMerge,
      speedMult: this.speedMult,
      loadout: [...this.loadout],
      unlockedMythics: [...this.unlockedMythics],
      unlockedMercenaries: [...this.unlockedMercenaries],
      unitLevels: { ...this.unitLevels },
      unitCooldowns: { ...this.unitCooldowns },
      unitRunes: { ...this.unitRunes },
      runeInventory: [...this.runeInventory],
      aliveByDef,
      mergeableByDef,
      dropsUncollected: this.drops.filter((d) => !d.collected).length,
      score: this.score,
      earnedEssence: this.earnedEssence,
      totalFusionsThisRun: this.totalFusionsThisRun,
      totalMergesThisRun: this.totalMergesThisRun,
      bossAlert: this.bossAlert,
      mods: { ...this.mods },
    };
  }
}
