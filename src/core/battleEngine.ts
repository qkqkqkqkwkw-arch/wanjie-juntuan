import {
  BannerOwner,
  BatchMode,
  BattleEvent,
  BattleSnapshot,
  DeployLane,
  DropType,
  EraChoiceCard,
  FactionId,
  GlobalRunMods,
  LootDrop,
  PersistentSave,
  RuneItem,
  StageDefinition,
  SynergyBadge,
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
import { ELITE_ATK_MULT, ELITE_HP_MULT } from '../data/fusions';
import { rollRune } from '../data/runes';
import { STAGE_MAP } from '../data/stages';

export const ALLY_CASTLE_X = -72;
export const ENEMY_CASTLE_X = 72;
export const BATTLEFIELD_HALF_Z = 22.0;
export const ALLY_UNIT_CAP = 200;
export const ENEMY_UNIT_CAP = 200;
export const ERA_TIME_STEP = 36;
const ERA_XP_THRESHOLDS = [0, 50, 120, 220, 360, 99999];
export const ERA_GOLD_COSTS = [0, 160, 300, 480, 700, 99999];

const CELL_SIZE = 5;
const GRID_Z_OFFSET = 64;

function cellKey(cx: number, cz: number): number {
  return (cx + 128) * 256 + (cz + GRID_Z_OFFSET);
}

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
  public gold = 220;
  public soul = 16;
  public cores = 0;
  public kills = 0;
  public unitsLost = 0;
  public score = 0;
  public earnedEssence = 0;
  public totalFusionsThisRun = 0;
  public totalMergesThisRun = 0;
  public endlessRound = 0;

  public allyCastleHp = 36000;
  public allyCastleMaxHp = 36000;
  public enemyCastleHp = 35000;
  public enemyCastleMaxHp = 35000;
  public allyFortressShieldTimer = 0;
  public enemyFortressShieldTimer = 0;
  private allyLastStandUsed = false;
  private enemyLastStandUsed = false;

  // Midfield Strategic War-Banner Stronghold (-100 = enemy, +100 = ally)
  public bannerControl = 0;
  public bannerOwner: BannerOwner = 'neutral';
  public midfieldHoldSec = 0;
  public deployLane: DeployLane = 'all';
  public activeSynergies: SynergyBadge[] = [];
  private synAtkMult = 1.0;
  private synArmorBonus = 0;
  private synCritBonus = 0;
  private synSpeedMult = 1.0;
  private synDrMult = 1.0;
  private synAsMult = 1.0;
  private synDropBonus = 0;

  public batchMode: BatchMode = 1;
  public chargeOrderCooldown = 0;
  public readonly chargeOrderMaxCooldown = 16;
  public chargeOrderActiveTimer = 0;
  public shieldWallActiveTimer = 0;

  public commanderCooldown = 0;
  public readonly commanderMaxCooldown = 20;
  public rallyCooldown = 0;
  public readonly rallyMaxCooldown = 18;

  public autoSpawn = false;
  public autoMerge = false;
  public autoOrders = true;
  public speedMult: 1 | 2 | 3 = 1;
  public waveIndex = 0;
  public waveLabel = '准备迎敌';
  public bossAlert: string | null = null;
  private bossAlertTimer = 0;
  private endlessWaveTimer = 4;
  private enemyReinforceTimer = 7.5;
  private battleEventTimer = 26;
  private battleEventSeq = 0;
  private passiveGoldTimer = 0;
  private autoSpawnTimer = 0;
  private allyTurretCd = 0.8;
  private enemyTurretCd = 1.0;
  private streakTimer = 0;
  private streakBanner: string | null = null;
  private hitMilestones = new Set<number>();
  private enemyGarrisonThresholds = new Set<number>();
  private uidCounter = 1;
  private dropCounter = 1;
  private laneCursor = 0;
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
  private pendingArrows: Array<{ delay: number; event: BattleEvent; dmg: number; targetX: number; targetZ: number }> = [];

  constructor(opts: BattleEngineOptions) {
    this.rng = opts.rng ?? Math.random;
    this.stage = STAGE_MAP[opts.stageId] ?? STAGE_MAP[1];
    this.faction = opts.faction;
    this.autoOrders = opts.save.autoOrders ?? true;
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
      startGoldBonus += 80;
    }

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

    if (this.stage.isEndless || this.stage.id >= 5) {
      this.era = 3;
      startGoldBonus += 220;
    } else if (this.stage.id === 4) {
      this.era = 2;
      startGoldBonus += 200;
    } else if (this.stage.id === 3) {
      this.era = 2;
      startGoldBonus += 140;
    } else if (this.stage.id === 2) {
      startGoldBonus += 120;
    }

    this.allyCastleMaxHp = Math.round(36000 * castleHpMult);
    this.allyCastleHp = this.allyCastleMaxHp;
    this.enemyCastleMaxHp = this.stage.enemyCastleHp;
    this.enemyCastleHp = this.stage.enemyCastleHp;
    this.gold = 220 + startGoldBonus;
    this.soul = opts.faction === 'mixed' || this.era >= 3 ? 28 : 16;

    const savedDeck = opts.save.customDecks?.[opts.faction];
    if (savedDeck && savedDeck.length === 8 && savedDeck.every((id) => Boolean(UNIT_MAP[id]))) {
      this.loadout = [...savedDeck];
    } else {
      this.loadout = [...race.starterUnits];
    }

    for (const id of Object.keys(UNIT_MAP)) {
      this.unitLevels[id] = 1;
      this.unitCooldowns[id] = 0;
      this.unitRunes[id] = [];
    }

    // Grant 1 starter rare rune so socketing works immediately
    this.runeInventory.push(rollRune('rare', this.rng));

    // Grand opening vanguard clash spread across the wide 44m war-plain!
    this.spawnRegiment(this.loadout[0], 'ally', -28, 0, false);
    if (this.loadout[1]) {
      this.spawnRegiment(this.loadout[1], 'ally', -38, 0, false);
    }
    const enemyInf = this.stage.enemyFaction === 'beast' ? 'berserker_orc' : this.stage.enemyFaction === 'human' ? 'iron_infantry' : 'skeleton_guard';
    const enemyArch = this.stage.enemyFaction === 'human' ? 'longbow_ranger' : 'skeleton_archer';
    this.spawnRegiment(enemyInf, 'enemy', 28, 0, false);
    this.spawnRegiment(enemyArch, 'enemy', 38, 0, false);

    this.events.push({ kind: 'sfx', sound: 'horn' });
  }

  public drainEvents(): BattleEvent[] {
    if (this.events.length === 0) return [];
    const out = this.events;
    this.events = [];
    return out;
  }

  public setBatchMode(mode: BatchMode): void {
    this.batchMode = mode;
  }

  public setDeployLane(lane: DeployLane): void {
    this.deployLane = lane;
  }

  /** Direct Era unlock: T1..T5 all unlock automatically by Era — zero fusion grind! */
  public isUnitUnlocked(defId: string): boolean {
    const def = UNIT_MAP[defId];
    if (!def) return false;
    if (this.unlockedMercenaries.includes(defId) || this.unlockedMythics.includes(defId)) return true;
    return this.era >= def.tier;
  }

  public getEffectiveBatchCount(defId: string, modeOverride?: BatchMode): number {
    const def = UNIT_MAP[defId];
    if (!def) return 1;
    const mode = modeOverride ?? this.batchMode;
    const aliveAllies = this.countAlive('ally');
    const room = Math.max(0, ALLY_UNIT_CAP - aliveAllies);
    const squadSize = Math.max(1, def.squadCount + (def.tier <= 2 ? this.mods.squadBonus : 0));
    const maxByCap = Math.max(1, Math.floor(room / squadSize));
    const maxByGold = def.costGold > 0 ? Math.floor(this.gold / def.costGold) : 6;
    const maxBySoul = def.costSoul > 0 ? Math.floor(this.soul / def.costSoul) : 6;
    const affordMax = Math.min(maxByGold, maxBySoul, maxByCap, 6);
    if (mode === 'max') return Math.max(1, affordMax);
    return Math.max(1, Math.min(mode, Math.max(1, affordMax)));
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

  private countAlive(team: Team): number {
    let c = 0;
    for (const u of this.units) {
      if (!u.dead && u.team === team) c++;
    }
    return c;
  }

  public summonUnit(defId: string, ignoreCost = false, batchOverride?: BatchMode): boolean {
    if (this.status !== 'playing') return false;
    const def = UNIT_MAP[defId];
    if (!def) return false;
    const allyCount = this.countAlive('ally');
    if (allyCount >= ALLY_UNIT_CAP) return false;

    const desiredBatch = batchOverride ?? this.batchMode;
    let batchCount = 1;
    if (!ignoreCost) {
      if (!this.isUnitUnlocked(defId)) return false;
      if ((this.unitCooldowns[defId] ?? 0) > 0) return false;
      if (this.gold < def.costGold || this.soul < def.costSoul) return false;
      batchCount = this.getEffectiveBatchCount(defId, desiredBatch);
    } else {
      batchCount = desiredBatch === 'max' ? 4 : desiredBatch;
    }

    const totalGold = def.costGold * batchCount;
    const totalSoul = def.costSoul * batchCount;
    if (!ignoreCost) {
      if (this.gold < totalGold || this.soul < totalSoul) {
        batchCount = Math.max(1, Math.min(
          def.costGold > 0 ? Math.floor(this.gold / def.costGold) : 1,
          def.costSoul > 0 ? Math.floor(this.soul / def.costSoul) : 1,
        ));
      }
      this.gold -= def.costGold * batchCount;
      this.soul -= def.costSoul * batchCount;
      const cdMult = Math.max(0.45, 1 - this.mods.cooldownPct);
      const batchCdMult = batchCount >= 4 ? 1.25 : batchCount >= 2 ? 1.1 : 1.0;
      this.unitCooldowns[defId] = Number((def.cooldown * cdMult * batchCdMult).toFixed(2));
    }

    let totalSpawned = 0;
    const laneOffsets =
      this.deployLane === 'north'
        ? [-15.5, -12.0, -18.0, -10.5]
        : this.deployLane === 'mid'
          ? [0, -4.5, 4.5, 0]
          : this.deployLane === 'south'
            ? [15.5, 12.0, 18.0, 10.5]
            : [0, -11.5, 11.5, -17.5, 17.5, -5.8, 5.8];
    for (let b = 0; b < batchCount; b++) {
      if (this.countAlive('ally') >= ALLY_UNIT_CAP) break;
      const laneIdx = (this.laneCursor + b) % laneOffsets.length;
      const centerZ = laneOffsets[laneIdx] + (this.rng() - 0.5) * 1.4;
      const spawnX = ALLY_CASTLE_X + 5.5 + b * 2.4;
      const spawned = this.spawnRegiment(defId, 'ally', spawnX, centerZ, def.isMythic ?? false);
      totalSpawned += spawned.length;
    }
    this.laneCursor = (this.laneCursor + batchCount) % laneOffsets.length;

    if (totalSpawned === 0) return false;
    this.events.push({ kind: 'shockwave', x: ALLY_CASTLE_X + 5.5, z: laneOffsets[0], color: def.isMythic ? '#fde047' : '#38bdf8', radius: totalSpawned >= 15 ? 6.5 : 3.4 });
    this.events.push({ kind: 'sfx', x: ALLY_CASTLE_X + 5.5, sound: totalSpawned >= 15 ? 'horn' : def.isMythic ? 'mythic' : 'spawn' });
    return true;
  }

  /** Spawns a full wide sweeping formation regiment (8-wide infantry/ranged lines, V-wedge for cavalry!) */
  public spawnRegiment(defId: string, team: Team, baseX: number, centerZ = 0, isMythicOrPillar = false): UnitInstance[] {
    const def = UNIT_MAP[defId];
    if (!def) return [];
    const cap = team === 'ally' ? ALLY_UNIT_CAP : ENEMY_UNIT_CAP;
    const room = Math.max(0, cap - this.countAlive(team));
    if (room <= 0) return [];

    const star = team === 'ally' ? (this.unitLevels[defId] ?? 1) : 1;
    const runes = team === 'ally' ? (this.unitRunes[defId] ?? []) : [];
    const eff = computeEffectiveUnitStats(def, star, runes, team === 'ally' ? this.mods : {
      atkPct: 0, hpPct: 0, atkSpeedPct: 0, armorFlat: 0, cooldownPct: 0, dropRatePct: 0,
      goldGainPct: 0, soulGainPct: 0, xpGainPct: 0, squadBonus: 0, critFlat: 0,
    });
    const count = Math.min(room, Math.max(1, eff.squadCount));
    const dir = team === 'ally' ? 1 : -1;
    const spawned: UnitInstance[] = [];
    const isCavalry = def.role === 'cavalry';

    for (let i = 0; i < count; i++) {
      let ox = 0;
      let oz = 0;
      if (count === 1) {
        ox = 0; oz = 0;
      } else if (isCavalry) {
        // Wide V-wedge spearhead formation
        const rank = Math.ceil((Math.sqrt(8 * i + 1) - 1) / 2);
        const startOfRank = (rank * (rank - 1)) / 2;
        const idxInRank = i - startOfRank;
        ox = -dir * rank * 2.1;
        oz = (idxInRank - (rank - 1) * 0.5) * 2.9;
      } else {
        // Wide sweeping shield wall / volley line across the 44m war-plain
        const cols = def.scale >= 1.3 ? Math.min(count, 4) : count >= 8 ? Math.min(count, 8) : count >= 5 ? Math.min(count, 6) : Math.min(count, 4);
        const col = i % cols;
        const row = Math.floor(i / cols);
        const spacingX = def.scale >= 1.3 ? 2.8 : 1.75;
        const spacingZ = def.scale >= 1.3 ? 3.8 : 2.05;
        ox = -dir * row * spacingX;
        oz = (col - (cols - 1) * 0.5) * spacingZ;
      }
      const x = Math.max(ALLY_CASTLE_X + 2.0, Math.min(ENEMY_CASTLE_X - 2.0, baseX + ox + (this.rng() - 0.5) * 0.30));
      const z = Math.max(-BATTLEFIELD_HALF_Z, Math.min(BATTLEFIELD_HALF_Z, centerZ + oz + (this.rng() - 0.5) * 0.24));
      const unit = this.createUnitInstance(def, team, x, z, false, false, 1.0, i === 0 && count >= 4);
      if (isMythicOrPillar && i === 0) {
        this.events.push({ kind: 'pillar', x: unit.x, z: unit.z, color: def.accentColor, radius: 2.8 });
        this.events.push({ kind: 'shake', intensity: 0.42 });
      }
      this.units.push(unit);
      this.events.push({ kind: 'spawn', unitUid: unit.uid, defId: unit.defId, team, isMythic: unit.isMythic, isElite: unit.isElite });
      spawned.push(unit);
    }
    return spawned;
  }

  public spawnSquad(defId: string, team: Team, baseX: number, isMythicOrPillar = false): UnitInstance[] {
    return this.spawnRegiment(defId, team, baseX, (this.rng() - 0.5) * 20, isMythicOrPillar);
  }

  public spawnUnitById(defId: string, team: Team, x: number, z: number, isBoss = false, isElite = false, waveScale = 1.0, hasBanner = false): UnitInstance | null {
    const def = getAnyUnitDef(defId);
    if (!def) return null;
    const unit = this.createUnitInstance(
      def,
      team,
      Math.max(ALLY_CASTLE_X + 1.8, Math.min(ENEMY_CASTLE_X - 1.8, x)),
      Math.max(-BATTLEFIELD_HALF_Z, Math.min(BATTLEFIELD_HALF_Z, z)),
      isBoss,
      isElite,
      waveScale,
      hasBanner,
    );
    this.units.push(unit);
    this.events.push({ kind: 'spawn', unitUid: unit.uid, defId: unit.defId, team, isMythic: unit.isMythic, isElite: unit.isElite });
    if (isBoss) {
      this.events.push({ kind: 'pillar', x: unit.x, z: unit.z, color: '#ef4444', radius: 3.2 });
      this.events.push({ kind: 'sfx', x: unit.x, sound: 'boss' });
      this.bossAlert = `敌军统帅降临：${def.name}`;
      this.bossAlertTimer = 4.2;
    }
    return unit;
  }

  private createUnitInstance(def: UnitDefinition, team: Team, x: number, z: number, isBoss: boolean, isElite: boolean, waveScale = 1.0, hasBanner = false): UnitInstance {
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

    const bossHpMult = isBoss ? 2.2 : 1;
    const bossAtkMult = isBoss ? 1.5 : 1;
    const eliteHpMult = isElite ? ELITE_HP_MULT : 1;
    const eliteAtkMult = isElite ? ELITE_ATK_MULT : 1;
    const traits = [...eff.traits];
    if ((isElite || isBoss) && !traits.includes('behemoth_unstoppable')) {
      traits.push('behemoth_unstoppable');
    }

    const maxHp = Math.round(eff.stats.maxHp * waveScale * bossHpMult * eliteHpMult);
    const attack = Math.round(eff.stats.attack * waveScale * bossAtkMult * eliteAtkMult);
    const scale = def.scale * (isBoss ? 1.32 : 1) * (isElite ? 1.25 : 1);
    const shieldMax = traits.includes('holy_shield') ? Math.round(maxHp * 0.22) : 0;

    return {
      uid: this.uidCounter++,
      defId: def.id,
      name: isElite ? `精英·${def.name}` : isBoss ? `首领·${def.name}` : def.name,
      team,
      role: def.role,
      combatTag: def.combatTag,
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
      bountyGold: Math.max(4, Math.round((def.costGold / Math.max(1, def.squadCount)) * 0.72 + (isBoss ? 160 : 2))),
      bountySoul: Math.max(0, Math.round((def.costSoul / Math.max(1, def.squadCount)) * 0.65 + (def.tier >= 3 ? 2 : 0.4) + (isBoss ? 24 : 0))),
      bountyXp: Math.max(1, def.tier + (isBoss ? 30 : 0)),
      traits,
      animState: 'move',
      animTimer: 0,
      attackSeq: 0,
      attackCooldown: 0.08 + this.rng() * 0.16,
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
      vx: 0,
      vy: 0,
      vz: 0,
      isAirborneKnockback: false,
      isCharging: false,
      hasBanner,
      comboIndex: 0,
      formationZ: z,
    };
  }

  /** Tactical Order 1: 全军冲锋号令 */
  public castChargeOrder(): boolean {
    if (this.status !== 'playing' || this.chargeOrderCooldown > 0) return false;
    this.chargeOrderCooldown = this.chargeOrderMaxCooldown;
    this.chargeOrderActiveTimer = 6.0;
    this.events.push({ kind: 'sfx', sound: 'charge' });
    this.events.push({ kind: 'rally', team: 'ally', orderType: 'charge' });
    this.events.push({ kind: 'shockwave', x: 0, z: 0, color: '#f59e0b', radius: 18 });
    this.events.push({ kind: 'shake', intensity: 0.38 });
    for (const u of this.units) {
      if (u.dead || u.team !== 'ally') continue;
      u.buffs.chargeReady = true;
      u.isCharging = true;
    }
    this.bossAlert = null;
    this.streakBanner = '⚔ 全军冲锋！移速+38% · 撞击挑飞！';
    this.streakTimer = 2.4;
    return true;
  }

  /** Tactical Order 2: 铁壁盾阵（治疗+护盾+减伤） */
  public castHolyRally(): boolean {
    if (this.status !== 'playing' || this.rallyCooldown > 0) return false;
    this.rallyCooldown = this.rallyMaxCooldown;
    this.shieldWallActiveTimer = 6.0;
    this.events.push({ kind: 'sfx', sound: 'heal' });
    this.events.push({ kind: 'rally', team: 'ally', orderType: 'shield' });
    this.events.push({ kind: 'shockwave', x: 0, z: 0, color: '#38bdf8', radius: 16 });
    for (const ally of this.units) {
      if (ally.team !== 'ally' || ally.dead) continue;
      const heal = Math.round(ally.maxHp * 0.22);
      ally.hp = Math.min(ally.maxHp, ally.hp + heal);
      const shieldAdd = Math.round(ally.maxHp * 0.25);
      ally.buffs.shield = Math.max(ally.buffs.shield, shieldAdd);
      ally.buffs.shieldMax = Math.max(ally.buffs.shieldMax, shieldAdd);
    }
    this.streakBanner = '🛡 铁壁盾阵！全军举盾减伤45% + 回血！';
    this.streakTimer = 2.4;
    return true;
  }

  /** Tactical Order 3: 万箭齐发 / 星穹轨道轰炸 (42 staggered parabolic volleys) */
  public castMeteorStrike(): boolean {
    if (this.status !== 'playing' || this.commanderCooldown > 0) return false;
    const enemies = this.units.filter((u) => u.team === 'enemy' && !u.dead);
    let centerX = 10;
    let centerZ = 0;
    if (enemies.length > 0) {
      // Aim at densest enemy frontline cluster
      enemies.sort((a, b) => a.x - b.x);
      centerX = enemies[Math.min(enemies.length - 1, Math.floor(enemies.length * 0.25))].x + 2.5;
      centerZ = enemies.reduce((s, e) => s + e.z, 0) / enemies.length;
    }
    this.commanderCooldown = this.commanderMaxCooldown;
    this.events.push({ kind: 'sfx', sound: 'horn' });
    this.events.push({ kind: 'sfx', sound: 'arrow' });
    this.events.push({ kind: 'shake', intensity: 0.45 });

    const count = 42;
    const baseDmg = 58 + this.era * 38;
    for (let i = 0; i < count; i++) {
      const ang = this.rng() * Math.PI * 2;
      const rad = Math.sqrt(this.rng()) * 14.5;
      const tx = Math.max(ALLY_CASTLE_X + 4, Math.min(ENEMY_CASTLE_X - 2, centerX + Math.cos(ang) * rad));
      const tz = Math.max(-BATTLEFIELD_HALF_Z, Math.min(BATTLEFIELD_HALF_Z, centerZ + Math.sin(ang) * rad * 0.9));
      const sx = ALLY_CASTLE_X + 6 + (this.rng() - 0.5) * 8;
      const sz = tz * 0.65 + (this.rng() - 0.5) * 10;
      const delay = (i / count) * 0.95;
      this.pendingArrows.push({
        delay,
        dmg: baseDmg,
        targetX: tx,
        targetZ: tz,
        event: {
          kind: 'projectile',
          x1: sx, y1: 3.0, z1: sz,
          x2: tx, y2: 0.2, z2: tz,
          color: '#fde047',
          speed: 32 + this.rng() * 8,
          arc: 6.5 + this.rng() * 3.5,
          kindTag: 'arrow',
        },
      });
    }
    this.streakBanner = '🏹 万箭齐发！覆压敌方战阵！';
    this.streakTimer = 2.2;
    return true;
  }

  private refreshLiveUnitsStats(defId: string): void {
    const def = UNIT_MAP[defId];
    if (!def) return;
    const star = this.unitLevels[defId] ?? 1;
    const runes = this.unitRunes[defId] ?? [];
    const eff = computeEffectiveUnitStats(def, star, runes, this.mods);

    let firstX = ALLY_CASTLE_X + 6;
    let firstZ = 0;
    let found = false;
    for (const u of this.units) {
      if (u.dead || u.team !== 'ally' || u.defId !== defId) continue;
      if (!found) {
        firstX = u.x; firstZ = u.z; found = true;
      }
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
    }
    if (found) {
      this.events.push({ kind: 'pillar', x: firstX, z: firstZ, color: def.accentColor, radius: 1.8 });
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
    this.refreshLiveUnitsStats(defId);
    this.events.push({ kind: 'sfx', sound: 'upgrade' });
    this.streakBanner = `▲ ${def.shortName} 全军升至 ★${star + 1}`;
    this.streakTimer = 1.6;
    return true;
  }

  public equipRune(defId: string, runeId: string): boolean {
    if (!UNIT_MAP[defId]) return false;
    const idx = this.runeInventory.findIndex((r) => r.id === runeId);
    if (idx === -1) return false;
    const rune = this.runeInventory[idx];
    const slots = this.unitRunes[defId] ?? [];
    if (slots.length >= 2) {
      const removed = slots.shift()!;
      this.runeInventory.push(removed);
    }
    this.runeInventory.splice(idx, 1);
    slots.push(rune);
    this.unitRunes[defId] = slots;
    this.refreshLiveUnitsStats(defId);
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
    this.refreshLiveUnitsStats(defId);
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
    if (this.era === 5) {
      // Automatically record all T5 aces unlocked at Era 5
      for (const u of Object.values(UNIT_MAP)) {
        if (u.isMythic && !this.unlockedMythics.includes(u.id)) {
          this.unlockedMythics.push(u.id);
        }
      }
    }
    this.events.push({ kind: 'sfx', sound: 'era' });
    this.events.push({ kind: 'pillar', x: ALLY_CASTLE_X + 4, z: 0, color: '#38bdf8', radius: 5.5 });
    this.streakBanner = this.era === 5 ? '👑 T5 纪元 · 全军王牌重器已解锁！' : `✦ 纪元晋升：T${this.era}！`;
    this.streakTimer = 2.6;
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

  public collectDropsNear(worldX: number, worldZ: number, radius = 6.5): number {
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
    } else if (drop.type === 'rune' && drop.rune) {
      this.runeInventory.push(drop.rune);
      this.events.push({ kind: 'pickup', dropId: drop.id, type: 'rune', value: 1, runeName: drop.rune.name });
      this.streakBanner = `掉落符文：${drop.rune.name}`;
      this.streakTimer = 2.0;
    }
  }

  private spawnDrop(x: number, z: number, type: DropType, value: number, rune?: RuneItem): void {
    const drop: LootDrop = {
      id: this.dropCounter++,
      type,
      x: Math.max(ALLY_CASTLE_X + 3, Math.min(ENEMY_CASTLE_X - 3, x + (this.rng() - 0.5) * 1.4)),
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

    if (this.era < 5 && this.eraTimeTimer >= ERA_TIME_STEP) {
      this.eraTimeTimer -= ERA_TIME_STEP;
      this.advanceEra(true);
    }

    // Paced grand-war economy drip supporting sustained tug-of-war battles
    this.passiveGoldTimer += dt;
    if (this.passiveGoldTimer >= 1.0) {
      this.passiveGoldTimer -= 1.0;
      const bannerMult = this.bannerOwner === 'ally' ? 1.22 : 1.0;
      const dripGold = Math.round((18 + this.era * 7) * (1 + this.mods.goldGainPct) * bannerMult);
      const dripSoul = Math.round((this.era >= 2 ? 2 + this.era : 1) * bannerMult);
      this.gold += dripGold;
      this.soul += dripSoul;
    }

    // Active order & fortress shield timers & cooldowns
    if (this.allyFortressShieldTimer > 0) this.allyFortressShieldTimer = Math.max(0, this.allyFortressShieldTimer - dt);
    if (this.enemyFortressShieldTimer > 0) this.enemyFortressShieldTimer = Math.max(0, this.enemyFortressShieldTimer - dt);
    if (this.chargeOrderActiveTimer > 0) this.chargeOrderActiveTimer = Math.max(0, this.chargeOrderActiveTimer - dt);
    if (this.shieldWallActiveTimer > 0) this.shieldWallActiveTimer = Math.max(0, this.shieldWallActiveTimer - dt);
    if (this.chargeOrderCooldown > 0) this.chargeOrderCooldown = Math.max(0, this.chargeOrderCooldown - dt);
    if (this.commanderCooldown > 0) this.commanderCooldown = Math.max(0, this.commanderCooldown - dt);
    if (this.rallyCooldown > 0) this.rallyCooldown = Math.max(0, this.rallyCooldown - dt);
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

    // Process staggered volley barrage arrows (capped at 2 closest targets, armor-mitigated)
    for (let i = this.pendingArrows.length - 1; i >= 0; i--) {
      const pa = this.pendingArrows[i];
      pa.delay -= dt;
      if (pa.delay <= 0) {
        this.events.push(pa.event);
        const hits: Array<{ u: UnitInstance; d: number }> = [];
        for (const enemy of this.units) {
          if (enemy.dead || enemy.team !== 'enemy') continue;
          const d = Math.hypot(enemy.x - pa.targetX, enemy.z - pa.targetZ);
          if (d <= 2.3) {
            hits.push({ u: enemy, d });
          }
        }
        hits.sort((a, b) => a.d - b.d);
        const maxHits = Math.min(2, hits.length);
        for (let h = 0; h < maxHits; h++) {
          const enemy = hits[h].u;
          const isCrit = this.rng() < 0.16;
          let arrowDmg = calcDamage({
            rawAttack: pa.dmg,
            damageType: 'physical',
            targetArmorType: enemy.armorType,
            targetArmor: enemy.armor + enemy.auraArmorBonus,
            targetArmorShred: enemy.buffs.armorShredStacks * 10,
            targetMagicRes: enemy.magicRes,
            targetTraits: enemy.traits,
            isMelee: false,
            isCrit,
            critMult: 1.55,
          });
          if (enemy.traits.includes('iron_wall') || enemy.armorType === 'heavy') {
            arrowDmg = Math.max(1, Math.round(arrowDmg * 0.7));
          }
          this.applyRawDamageToUnit(enemy, arrowDmg, 'physical', isCrit, null);
        }
        this.pendingArrows.splice(i, 1);
      }
    }

    if (this.autoSpawn) {
      this.runAutoCommander(dt);
    }

    this.updateMidfieldBanner(dt);
    this.updateDynamicEvents(dt);
    this.updateWaves(dt);
    this.updateAuras();
    this.updateUnits(dt);
    this.updateCastleTurrets(dt);
    this.checkEnemyGarrison();
    this.checkFortressLastStand();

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
      if (drop.age >= (this.autoSpawn ? 1.5 : 9.0)) {
        this.collectDrop(drop);
      }
    }
    this.drops = this.drops.filter((d) => !d.collected);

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
    // 1. Auto-pick era choice cards so auto-play never stalls
    if (this.pendingEraChoices.length > 0) {
      const rarityScore: Record<string, number> = { legendary: 4, epic: 3, rare: 2, common: 1 };
      const best = [...this.pendingEraChoices].sort(
        (a, b) => (rarityScore[b.rarity] ?? 0) - (rarityScore[a.rarity] ?? 0),
      )[0];
      if (best) {
        this.pickEraChoice(best.id);
        this.streakBanner = `托管升T${this.era} · 已选【${best.name}】`;
        this.streakTimer = 2.0;
      }
    }

    this.autoSpawnTimer += dt;
    if (this.autoSpawnTimer < 0.55) return;
    this.autoSpawnTimer = 0;

    let allyAlive = 0;
    let enemyAlive = 0;
    let frontEnemyX = Infinity;
    const aliveCountByDef: Record<string, number> = {};
    for (const u of this.units) {
      if (u.dead) continue;
      if (u.team === 'ally') {
        allyAlive += 1;
        aliveCountByDef[u.defId] = (aliveCountByDef[u.defId] ?? 0) + 1;
      } else {
        enemyAlive += 1;
        if (u.x < frontEnemyX) frontEnemyX = u.x;
      }
    }
    const underThreat = allyAlive < 14 || frontEnemyX < ALLY_CASTLE_X + 28;

    // 2. Auto tactical orders during large engagements
    if (this.autoOrders && enemyAlive >= 10 && allyAlive >= 8) {
      if (this.commanderCooldown <= 0 && enemyAlive >= 14) {
        this.castMeteorStrike();
      } else if (this.chargeOrderCooldown <= 0 && allyAlive >= 16) {
        this.castChargeOrder();
      } else if (this.rallyCooldown <= 0 && allyAlive >= 14 && underThreat) {
        this.castHolyRally();
      }
    }

    // 3. Auto era upgrade (free XP immediately, or save gold patiently when safe)
    const xpNeeded = ERA_XP_THRESHOLDS[this.era] ?? 99999;
    const eraGoldCost = ERA_GOLD_COSTS[this.era] ?? 99999;
    if (this.era < 5 && (this.xp >= xpNeeded || (!underThreat && this.gold >= eraGoldCost))) {
      if (this.triggerEraUpgrade() && this.pendingEraChoices.length > 0) {
        const rarityScore: Record<string, number> = { legendary: 4, epic: 3, rare: 2, common: 1 };
        const best = [...this.pendingEraChoices].sort(
          (a, b) => (rarityScore[b.rarity] ?? 0) - (rarityScore[a.rarity] ?? 0),
        )[0];
        if (best) this.pickEraChoice(best.id);
      }
      return;
    }
    if (!underThreat && this.era < 5 && allyAlive >= 20 && this.gold >= Math.floor(eraGoldCost * 0.35)) {
      return;
    }

    // 4. Smart batch regiment summoning prioritizing high tiers & balanced line
    const candidateIds = Array.from(new Set([...this.loadout, ...this.unlockedMercenaries]));
    const unlockedReady = candidateIds
      .filter((id) => this.isUnitUnlocked(id) && (this.unitCooldowns[id] ?? 0) <= 0)
      .map((id) => UNIT_MAP[id])
      .filter((d): d is UnitDefinition => Boolean(d) && this.soul >= d.costSoul);

    if (unlockedReady.length > 0) {
      unlockedReady.sort(
        (a, b) =>
          b.tier - a.tier ||
          (aliveCountByDef[a.id] ?? 0) - (aliveCountByDef[b.id] ?? 0) ||
          b.costGold - a.costGold,
      );
      const topGoal = unlockedReady[0];
      if (this.gold >= topGoal.costGold) {
        const burst: BatchMode = this.gold >= topGoal.costGold * 2.4 && allyAlive < ALLY_UNIT_CAP - 16 ? 2 : 1;
        this.summonUnit(topGoal.id, false, burst);
        return;
      }
      if (topGoal.tier >= 3 && !underThreat) {
        if (this.gold >= 720 && allyAlive >= 24) this.tryAutoUpgradeTopUnit();
        return;
      }
      const cheapAffordable = [...unlockedReady]
        .filter((d) => this.gold >= d.costGold)
        .sort((a, b) => b.tier - a.tier || a.costGold - b.costGold);
      if (cheapAffordable.length > 0) {
        this.summonUnit(cheapAffordable[0].id, false, 1);
        return;
      }
    }

    if (this.gold >= 720 && allyAlive >= 24) {
      this.tryAutoUpgradeTopUnit();
    }
  }

  private tryAutoUpgradeTopUnit(): void {
    const candidates = Array.from(new Set([...this.loadout]))
      .filter((id) => this.isUnitUnlocked(id))
      .map((id) => UNIT_MAP[id])
      .filter((d): d is UnitDefinition => Boolean(d))
      .sort((a, b) => b.tier - a.tier);
    for (const def of candidates) {
      if (this.upgradeUnitStar(def.id)) break;
    }
  }

  private checkEnemyGarrison(): void {
    if (this.enemyCastleHp <= 200 || this.enemyCastleMaxHp <= 0) return;
    const ratio = this.enemyCastleHp / this.enemyCastleMaxHp;
    const thresholds: Array<[number, number]> = [
      [0.80, 80],
      [0.55, 55],
      [0.30, 30],
      [0.12, 12],
    ];
    for (const [frac, key] of thresholds) {
      if (ratio <= frac && !this.enemyGarrisonThresholds.has(key)) {
        this.enemyGarrisonThresholds.add(key);
        const pool =
          this.stage.enemyFaction === 'human'
            ? ['iron_infantry', 'paladin', 'royal_cavalry']
            : this.stage.enemyFaction === 'beast'
              ? ['berserker_orc', 'war_bull', 'demon_bull']
              : ['skeleton_guard', 'hell_knight', 'skeleton_archer'];
        const scale = 1 + this.endlessRound * 0.25 + this.timeSec * 0.0018;
        const n = key <= 12 ? 22 : key <= 30 ? 18 : 14;
        for (let i = 0; i < n; i++) {
          const uid = pool[i % pool.length];
          const laneZ = ((i % 7) - 3) * 5.8 + (this.rng() - 0.5) * 1.4;
          this.spawnUnitById(uid, 'enemy', ENEMY_CASTLE_X - 4.4 - (i % 4) * 1.8, laneZ, false, i === 0 && key <= 30, scale, i === 0);
        }
        this.bossAlert = '⚠ 敌堡守军全线出击反扑！';
        this.bossAlertTimer = 3.2;
        this.events.push({ kind: 'shockwave', x: ENEMY_CASTLE_X - 3.6, z: 0, color: '#f43f5e', radius: 7.5 });
        this.events.push({ kind: 'sfx', sound: 'boss' });
        break;
      }
    }
  }

  private handleEndlessCitadelBreak(): void {
    this.endlessRound += 1;
    this.enemyGarrisonThresholds.clear();
    this.enemyLastStandUsed = false;
    this.enemyCastleMaxHp = Math.round(this.stage.enemyCastleHp * (1 + this.endlessRound * 0.65));
    this.enemyCastleHp = this.enemyCastleMaxHp;
    const rewardGold = 480 + this.endlessRound * 180;
    const rewardSoul = 36 + this.endlessRound * 12;
    this.gold += rewardGold;
    this.soul += rewardSoul;
    this.earnedEssence += 45;
    this.score += 1800;
    this.allyCastleHp = Math.min(this.allyCastleMaxHp, Math.round(this.allyCastleHp + this.allyCastleMaxHp * 0.25));
    this.runeInventory.push(rollRune(this.endlessRound % 2 === 0 ? 'legendary' : 'epic', this.rng));

    this.bossAlert = `🏆 攻破第 ${this.endlessRound} 座敌堡！重构强化 · 赏金+${rewardGold}金！`;
    this.bossAlertTimer = 4.6;
    this.events.push({ kind: 'pillar', x: ENEMY_CASTLE_X - 2, z: 0, color: '#fde047', radius: 7.0 });
    this.events.push({ kind: 'shockwave', x: ENEMY_CASTLE_X - 2, z: 0, color: '#38bdf8', radius: 12.0 });
    this.events.push({ kind: 'shake', intensity: 0.85 });
    this.events.push({ kind: 'sfx', sound: 'victory' });
  }

  private updateCastleTurrets(dt: number): void {
    this.allyTurretCd -= dt;
    if (this.allyTurretCd <= 0) {
      const targets = this.units
        .filter((u) => !u.dead && u.team === 'enemy' && Math.abs(u.x - ALLY_CASTLE_X) <= 24)
        .sort((a, b) => Math.abs(a.x - ALLY_CASTLE_X) - Math.abs(b.x - ALLY_CASTLE_X))
        .slice(0, 3);
      if (targets.length > 0) {
        this.allyTurretCd = 1.15;
        const raw = 75 + this.era * 35;
        for (const target of targets) {
          this.events.push({
            kind: 'projectile',
            x1: ALLY_CASTLE_X - 2.0, y1: 7.6, z1: target.z * 0.5,
            x2: target.x, y2: target.y + 0.9, z2: target.z,
            color: '#38bdf8',
            speed: 32,
            arc: 2.2,
            kindTag: 'arrow',
          });
          const dmg = calcDamage({
            rawAttack: raw,
            damageType: 'physical',
            targetArmorType: target.armorType,
            targetArmor: target.armor + target.auraArmorBonus,
            targetMagicRes: target.magicRes,
            targetTraits: target.traits,
            isMelee: false,
          });
          this.applyRawDamageToUnit(target, dmg, 'physical', false, null);
        }
      }
    }

    this.enemyTurretCd -= dt;
    if (this.enemyTurretCd <= 0) {
      const targets = this.units
        .filter((u) => !u.dead && u.team === 'ally' && Math.abs(u.x - ENEMY_CASTLE_X) <= 24)
        .sort((a, b) => Math.abs(a.x - ENEMY_CASTLE_X) - Math.abs(b.x - ENEMY_CASTLE_X))
        .slice(0, 3);
      if (targets.length > 0) {
        this.enemyTurretCd = 1.15;
        const raw = 70 + this.stage.id * 28 + this.endlessRound * 20;
        for (const target of targets) {
          this.events.push({
            kind: 'projectile',
            x1: ENEMY_CASTLE_X + 2.0, y1: 7.6, z1: target.z * 0.5,
            x2: target.x, y2: target.y + 0.9, z2: target.z,
            color: '#f43f5e',
            speed: 32,
            arc: 2.2,
            kindTag: 'arrow',
          });
          const dmg = calcDamage({
            rawAttack: raw,
            damageType: 'magic',
            targetArmorType: target.armorType,
            targetArmor: target.armor + target.auraArmorBonus,
            targetMagicRes: target.magicRes,
            targetTraits: target.traits,
            isMelee: false,
          });
          this.applyRawDamageToUnit(target, dmg, 'magic', false, null);
        }
      }
    }
  }

  private updateMidfieldBanner(dt: number): void {
    let allyMid = 0;
    let enemyMid = 0;
    for (const u of this.units) {
      if (u.dead || Math.abs(u.x) > 14) continue;
      const w = (UNIT_MAP[u.defId]?.tier ?? 1) + (u.isBoss ? 2 : u.isElite ? 1 : 0);
      if (u.team === 'ally') allyMid += w;
      else enemyMid += w;
    }
    const diff = allyMid - enemyMid;
    if (diff !== 0) {
      const rate = Math.max(-16, Math.min(16, diff * 2.2));
      this.bannerControl = Math.max(-100, Math.min(100, this.bannerControl + rate * dt));
    }

    const prevOwner = this.bannerOwner;
    if (this.bannerControl >= 55) this.bannerOwner = 'ally';
    else if (this.bannerControl <= -55) this.bannerOwner = 'enemy';
    else if (Math.abs(this.bannerControl) <= 10) this.bannerOwner = 'neutral';

    if (this.bannerOwner !== prevOwner && this.bannerOwner !== 'neutral') {
      this.events.push({ kind: 'shockwave', x: 0, z: 0, color: this.bannerOwner === 'ally' ? '#38bdf8' : '#f43f5e', radius: 11 });
      this.events.push({ kind: 'sfx', x: 0, sound: 'horn' });
      this.streakBanner = this.bannerOwner === 'ally'
        ? '🚩 夺取中军战旗！经济+22% · 士气攻击+12%'
        : '⚠ 敌军夺取中军战旗！速派兵争夺！';
      this.streakTimer = 2.6;
    }
    if (this.bannerOwner === 'ally') {
      this.midfieldHoldSec += dt;
    }
  }

  private updateDynamicEvents(dt: number): void {
    this.battleEventTimer -= dt;
    if (this.battleEventTimer > 0) return;
    this.battleEventTimer = 34;
    this.battleEventSeq += 1;
    if (this.countAlive('enemy') >= ENEMY_UNIT_CAP - 10) return;

    if (this.battleEventSeq % 2 === 1) {
      // Odd cycle: Contested Treasure Warden in midfield!
      const wardenId = this.stage.enemyFaction === 'abyss' ? 'plague_ooze' : 'horned_mammoth';
      const warden = this.spawnUnitById(wardenId, 'enemy', 16, (this.rng() - 0.5) * 6, false, true, 1.0 + this.stage.id * 0.12, true);
      if (warden) {
        warden.name = `军资巨兽·${warden.name}`;
        warden.bountyGold = 180 + this.era * 20;
        warden.bountySoul = 22 + this.era * 4;
        this.bossAlert = '💰 中路军资巨兽现身！击杀爆巨额赏金与符文！';
        this.bossAlertTimer = 3.8;
        this.events.push({ kind: 'pillar', x: warden.x, z: warden.z, color: '#facc15', radius: 3.6 });
        this.events.push({ kind: 'sfx', x: warden.x, sound: 'horn' });
      }
    } else {
      // Even cycle: Flank Raid Warning on North or South Wing!
      const isNorth = this.rng() < 0.5;
      const raidZ = isNorth ? -15.5 : 15.5;
      const raidId =
        this.stage.enemyFaction === 'human'
          ? 'royal_cavalry'
          : this.stage.enemyFaction === 'beast'
            ? 'raptor_pack'
            : 'shadow_assassin';
      const count = this.stage.id === 1 ? 3 : Math.min(6, 3 + Math.floor(this.stage.id * 0.6));
      for (let i = 0; i < count; i++) {
        this.spawnUnitById(raidId, 'enemy', ENEMY_CASTLE_X - 6.0 - i * 1.3, raidZ + (i % 2 === 0 ? -1.4 : 1.4), false, i === 0 && this.stage.id >= 3, 1.0 + this.timeSec * 0.0018, i === 0);
      }
      this.bossAlert = isNorth ? '🚨 北翼敌军奇袭！可切【北翼】拦截！' : '🚨 南翼敌军奇袭！可切【南翼】拦截！';
      this.bossAlertTimer = 3.6;
      this.events.push({ kind: 'sfx', x: ENEMY_CASTLE_X - 8, sound: 'boss' });
    }
  }

  private checkFortressLastStand(): void {
    if (this.allyCastleMaxHp > 0 && !this.allyLastStandUsed && this.allyCastleHp > 200 && this.allyCastleHp / this.allyCastleMaxHp <= 0.42) {
      this.allyLastStandUsed = true;
      this.allyFortressShieldTimer = 4.5;
      this.allyCastleHp = Math.min(this.allyCastleMaxHp, Math.round(this.allyCastleHp + this.allyCastleMaxHp * 0.08));
      for (const u of this.units) {
        if (!u.dead && u.team === 'enemy' && u.x <= ALLY_CASTLE_X + 18) {
          u.x = Math.min(ENEMY_CASTLE_X - 2, u.x + 8.5);
          u.vy = 4.2;
          u.vx = 5.5;
          u.isAirborneKnockback = !u.traits.includes('behemoth_unstoppable') && !u.traits.includes('airborne');
        }
      }
      for (let i = 0; i < 3; i++) {
        this.spawnUnitById('paladin', 'ally', ALLY_CASTLE_X + 5.5, (i - 1) * 5.2, false, true, 1.0, i === 1);
      }
      for (let i = 0; i < 6; i++) {
        this.spawnUnitById('pike_phalanx', 'ally', ALLY_CASTLE_X + 8.5, (i - 2.5) * 3.2, false, false, 1.0, false);
      }
      this.events.push({ kind: 'shockwave', x: ALLY_CASTLE_X + 5, z: 0, color: '#38bdf8', radius: 13 });
      this.events.push({ kind: 'pillar', x: ALLY_CASTLE_X + 5, z: 0, color: '#fde047', radius: 5.2 });
      this.events.push({ kind: 'shake', intensity: 0.65 });
      this.events.push({ kind: 'sfx', x: ALLY_CASTLE_X + 4, sound: 'horn' });
      this.streakBanner = '🔥 圣城绝境反击！护城圣盾开启，禁卫军免费驰援！';
      this.streakTimer = 3.8;
    }

    if (this.enemyCastleMaxHp > 0 && !this.enemyLastStandUsed && this.enemyCastleHp > 200 && this.enemyCastleHp / this.enemyCastleMaxHp <= 0.42) {
      this.enemyLastStandUsed = true;
      this.enemyFortressShieldTimer = 4.0;
      for (const u of this.units) {
        if (!u.dead && u.team === 'ally' && u.x >= ENEMY_CASTLE_X - 18) {
          u.x = Math.max(ALLY_CASTLE_X + 2, u.x - 8.5);
          u.vy = 4.2;
          u.vx = -5.5;
          u.isAirborneKnockback = !u.traits.includes('behemoth_unstoppable') && !u.traits.includes('airborne');
        }
      }
      const guardId = this.stage.enemyFaction === 'human' ? 'paladin' : this.stage.enemyFaction === 'beast' ? 'horned_mammoth' : 'blood_reaper';
      const guardCount = this.stage.id === 1 ? 4 : Math.min(8, 3 + this.stage.id);
      for (let i = 0; i < guardCount; i++) {
        this.spawnUnitById(guardId, 'enemy', ENEMY_CASTLE_X - 5.5, (i - (guardCount - 1) * 0.5) * 3.4, false, i === 0 && this.stage.id >= 2, 1.0, i === 0);
      }
      this.events.push({ kind: 'shockwave', x: ENEMY_CASTLE_X - 5, z: 0, color: '#f43f5e', radius: 13 });
      this.events.push({ kind: 'shake', intensity: 0.6 });
      this.events.push({ kind: 'sfx', x: ENEMY_CASTLE_X - 4, sound: 'boss' });
      this.bossAlert = '⚡ 敌堡破釜沉舟！护城结界开启，禁卫死士反扑！';
      this.bossAlertTimer = 3.8;
    }
  }

  private updateWaves(dt: number): void {
    const enemyCount = this.countAlive('enemy');
    if (enemyCount >= ENEMY_UNIT_CAP - 4) return;

    if (this.stage.isEndless) {
      this.endlessWaveTimer -= dt * (this.bannerOwner === 'enemy' ? 1.12 : 1.0);
      if (this.endlessWaveTimer <= 0) {
        this.waveIndex += 1;
        this.waveLabel = `无尽第 ${this.waveIndex} 波`;
        this.endlessWaveTimer = Math.max(10.0, 15 - this.waveIndex * 0.25);
        const scale = 1 + (this.waveIndex - 1) * 0.14;
        const pool = [
          'skeleton_guard', 'pike_phalanx', 'raptor_pack', 'shadow_assassin',
          'skeleton_archer', 'heavy_crossbow', 'javelin_hunter', 'siege_hammer',
          'plague_ooze', 'blood_reaper', 'horned_mammoth', 'abyss_spider',
          'war_bull', 'wolf_rider', 'paladin', 'demon_bull', 'royal_cavalry',
          'raptor_rider_unit', 'flame_shaman', 'plague_alchemist', 'dread_gargoyle',
          'necromancer', 'hell_knight', 'archmage', 'battle_cleric',
          'pegasus_lancer', 'thunder_wasp', 'imperial_walker', 'frost_wyrm',
          'armored_triceratops', 'holy_dragon', 'abyss_dragon', 'ancient_behemoth',
        ];
        const maxTierIdx = Math.min(pool.length, 6 + this.waveIndex * 2);
        const picks = Math.min(4, 2 + Math.floor(this.waveIndex / 3));
        for (let p = 0; p < picks; p++) {
          const id = pool[Math.floor(this.rng() * maxTierIdx)];
          const def = UNIT_MAP[id];
          const baseCnt = def ? Math.max(1, Math.min(16, def.squadCount)) : 6;
          const flankZ = (p - (picks - 1) * 0.5) * 11.5;
          const cols = baseCnt >= 8 ? 8 : Math.min(baseCnt, 6);
          for (let c = 0; c < baseCnt; c++) {
            if (this.countAlive('enemy') >= ENEMY_UNIT_CAP) break;
            const row = Math.floor(c / cols);
            const col = c % cols;
            this.spawnUnitById(id, 'enemy', ENEMY_CASTLE_X - 4.4 - row * 1.75, flankZ + (col - (cols - 1) * 0.5) * 2.05, false, false, scale, c === 0 && baseCnt >= 4);
          }
        }
        if (this.waveIndex % 4 === 0) {
          const bosses = ['holy_arbiter', 'seraph_valkyrie', 'golden_colossus', 'hell_charger', 'mammoth_warlord', 'venom_queen', 'reaper_sovereign', 'primal_behemoth_king', 'calamity_dragon', 'glacial_chronodragon', 'eternal_lich_king'];
          const bid = bosses[Math.floor((this.waveIndex / 4 - 1) % bosses.length)];
          this.spawnUnitById(bid, 'enemy', ENEMY_CASTLE_X - 5.8, 0, true, false, scale * 0.9, true);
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
        const nEntries = wave.entries.length;
        for (let entryIdx = 0; entryIdx < nEntries; entryIdx++) {
          const entry = wave.entries[entryIdx];
          const flankSpread = nEntries <= 1 ? 0 : nEntries === 2 ? (entryIdx === 0 ? -9.5 : 9.5) : ((entryIdx % 5) - 2) * 8.0;
          const cols = entry.count >= 8 ? 8 : Math.min(entry.count, 6);
          for (let k = 0; k < entry.count; k++) {
            if (this.countAlive('enemy') >= ENEMY_UNIT_CAP) break;
            const row = Math.floor(k / cols);
            const col = k % cols;
            const ex = ENEMY_CASTLE_X - 4.5 - row * 1.75;
            const ez = flankSpread + (col - (cols - 1) * 0.5) * 2.05;
            this.spawnUnitById(entry.unitId, 'enemy', ex, ez, Boolean(entry.isBoss && k === 0), false, 1.0, k === 0 && entry.count >= 4);
          }
        }
      }
    }

    // Active enemy frontline counter-pressure so players cannot steamroll after clearing one wave
    this.enemyReinforceTimer -= dt * (this.bannerOwner === 'enemy' ? 1.12 : 1.0);
    if (this.enemyReinforceTimer <= 0) {
      this.enemyReinforceTimer = Math.max(6.0, 9.0 - this.stage.id * 0.55);
      let allyFrontX = -Infinity;
      let allyFrontZ = 0;
      for (const u of this.units) {
        if (!u.dead && u.team === 'ally' && u.x > allyFrontX) {
          allyFrontX = u.x;
          allyFrontZ = u.z;
        }
      }
      const needCounter = enemyCount < 26 + this.stage.id * 6 || allyFrontX > 20;
      if (needCounter && this.countAlive('enemy') < ENEMY_UNIT_CAP - 12) {
        const frontPool =
          this.stage.enemyFaction === 'human'
            ? ['iron_infantry', 'pike_phalanx', 'siege_hammer', 'paladin', 'royal_cavalry']
            : this.stage.enemyFaction === 'beast'
              ? ['berserker_orc', 'raptor_pack', 'horned_mammoth', 'war_bull', 'demon_bull']
              : ['skeleton_guard', 'plague_ooze', 'blood_reaper', 'abyss_spider', 'hell_knight'];
        const backPool =
          this.stage.enemyFaction === 'human'
            ? ['longbow_ranger', 'heavy_crossbow', 'archmage', 'battle_cleric']
            : this.stage.enemyFaction === 'beast'
              ? ['javelin_hunter', 'flame_shaman', 'raptor_rider_unit']
              : ['skeleton_archer', 'plague_alchemist', 'dread_gargoyle', 'necromancer'];
        const waveScale = 1 + this.timeSec * 0.0022;
        const flankChoices = [-13, 0, 13];
        const laneZ = allyFrontX > 20
          ? Math.max(-16, Math.min(16, allyFrontZ * 0.75))
          : flankChoices[Math.floor(this.rng() * flankChoices.length)];
        const fPick = frontPool[Math.floor(this.rng() * frontPool.length)];
        const bPick = backPool[Math.floor(this.rng() * backPool.length)];
        const fDef = UNIT_MAP[fPick];
        const bDef = UNIT_MAP[bPick];
        const fCount = fDef ? Math.min(12, Math.max(3, fDef.squadCount)) : 8;
        const bCount = bDef ? Math.min(9, Math.max(3, bDef.squadCount)) : 6;
        for (let k = 0; k < fCount; k++) {
          if (this.countAlive('enemy') >= ENEMY_UNIT_CAP) break;
          const cols = fCount >= 8 ? 8 : Math.min(fCount, 6);
          const row = Math.floor(k / cols);
          const col = k % cols;
          this.spawnUnitById(fPick, 'enemy', ENEMY_CASTLE_X - 4.4 - row * 1.75, laneZ + (col - (cols - 1) * 0.5) * 2.05, false, false, waveScale, k === 0 && fCount >= 4);
        }
        for (let k = 0; k < bCount; k++) {
          if (this.countAlive('enemy') >= ENEMY_UNIT_CAP) break;
          const cols = bCount >= 8 ? 8 : Math.min(bCount, 6);
          const row = Math.floor(k / cols);
          const col = k % cols;
          const oppZ = laneZ * -0.5 + (this.rng() - 0.5) * 6;
          this.spawnUnitById(bPick, 'enemy', ENEMY_CASTLE_X - 7.8 - row * 1.75, oppZ + (col - (cols - 1) * 0.5) * 2.05, false, false, waveScale, false);
        }
      }
    }

    const lastWaveTime = this.stage.waves[this.stage.waves.length - 1]?.timeSec ?? 120;
    if (this.timeSec > lastWaveTime + this.stage.waveInterval) {
      this.endlessWaveTimer -= dt;
      if (this.endlessWaveTimer <= 0) {
        this.endlessWaveTimer = this.stage.waveInterval;
        const pool = this.stage.enemyFaction === 'human'
          ? ['iron_infantry', 'pike_phalanx', 'heavy_crossbow', 'paladin', 'royal_cavalry']
          : this.stage.enemyFaction === 'beast'
            ? ['berserker_orc', 'raptor_pack', 'horned_mammoth', 'wolf_rider', 'demon_bull']
            : ['skeleton_guard', 'skeleton_archer', 'blood_reaper', 'abyss_spider', 'necromancer', 'hell_knight'];
        const pick = pool[Math.floor(this.rng() * pool.length)];
        this.spawnRegiment(pick, 'enemy', ENEMY_CASTLE_X - 4.5, (this.rng() - 0.5) * 26);
      }
    }
  }

  private computeActiveSynergies(): void {
    let meleeTank = 0;
    let backline = 0;
    let cavalry = 0;
    let air = 0;
    let heavy = 0;
    const factions = new Set<string>();
    for (const u of this.units) {
      if (u.dead || u.team !== 'ally') continue;
      if (u.role === 'tank' || u.role === 'melee') meleeTank++;
      if (u.role === 'ranged' || u.role === 'mage' || u.role === 'support') backline++;
      if (u.role === 'cavalry') cavalry++;
      if (u.role === 'air' || u.traits.includes('airborne')) air++;
      if (u.armorType === 'heavy' || u.armorType === 'behemoth') heavy++;
      const f = UNIT_MAP[u.defId]?.faction;
      if (f) factions.add(f);
    }

    const badges: SynergyBadge[] = [];
    this.synAtkMult = 1.0;
    this.synArmorBonus = 0;
    this.synCritBonus = 0;
    this.synSpeedMult = 1.0;
    this.synDrMult = 1.0;
    this.synAsMult = 1.0;
    this.synDropBonus = 0;

    if (meleeTank >= 4 && backline >= 3 && cavalry >= 2) {
      this.synAtkMult *= 1.12;
      this.synArmorBonus += 10;
      badges.push({ id: 'combined_arms', name: '步弓骑协同', bonusText: '+12%攻/+10甲', color: '#38bdf8' });
    }
    if (air >= 3) {
      this.synCritBonus += 0.10;
      this.synSpeedMult *= 1.10;
      badges.push({ id: 'air_supremacy', name: '制空霸权', bonusText: '+10%暴/+10%速', color: '#7dd3fc' });
    }
    if (heavy >= 6) {
      this.synDrMult *= 0.88;
      badges.push({ id: 'iron_juggernaut', name: '重装铁流', bonusText: '减伤12%', color: '#f59e0b' });
    }
    if (factions.size >= 3) {
      this.synAsMult *= 1.14;
      this.synDropBonus += 0.20;
      badges.push({ id: 'multiverse_pact', name: '万界同盟', bonusText: '+14%攻速/+20%掉', color: '#c084fc' });
    }
    this.activeSynergies = badges;
  }

  private updateAuras(): void {
    this.computeActiveSynergies();
    const leaders: UnitInstance[] = [];
    for (const u of this.units) {
      u.auraAtkSpeedBonus = 0;
      u.auraArmorBonus = u.team === 'ally' ? this.synArmorBonus : 0;
      if (!u.dead && u.traits.includes('commander_aura')) leaders.push(u);
    }
    if (leaders.length === 0) return;
    for (const leader of leaders) {
      for (const ally of this.units) {
        if (ally.dead || ally.team !== leader.team) continue;
        if (Math.hypot(ally.x - leader.x, ally.z - leader.z) <= 8.0) {
          ally.auraAtkSpeedBonus = Math.max(ally.auraAtkSpeedBonus, 0.15);
          ally.auraArmorBonus = Math.max(ally.auraArmorBonus, 12 + (ally.team === 'ally' ? this.synArmorBonus : 0));
        }
      }
    }
  }

  private updateUnits(dt: number): void {
    const alive: UnitInstance[] = [];
    const grid = new Map<number, UnitInstance[]>();

    for (const u of this.units) {
      if (u.dead) {
        // Corpse launch & gravity fall so launched units tumble realistically onto the battlefield
        u.deathTimer += dt;
        if (u.y > 0.02 || u.vy !== 0) {
          u.vy -= 18 * dt;
          u.x = Math.max(ALLY_CASTLE_X + 1.2, Math.min(ENEMY_CASTLE_X - 1.2, u.x + u.vx * dt));
          u.z = Math.max(-BATTLEFIELD_HALF_Z, Math.min(BATTLEFIELD_HALF_Z, u.z + u.vz * dt));
          u.y += u.vy * dt;
          if (u.y <= 0) {
            u.y = 0;
            u.vy = 0;
            u.vx *= 0.25;
            u.vz *= 0.25;
          }
        }
        continue;
      }
      alive.push(u);
      const cx = Math.floor(u.x / CELL_SIZE);
      const cz = Math.floor(u.z / CELL_SIZE);
      const k = cellKey(cx, cz);
      let bucket = grid.get(k);
      if (!bucket) {
        bucket = [];
        grid.set(k, bucket);
      }
      bucket.push(u);
    }

    // Track enemy spatial grid search fallback list only if local cells empty
    for (const u of alive) {
      if (u.dead) continue;
      if (u.hitFlashTimer > 0) u.hitFlashTimer = Math.max(0, u.hitFlashTimer - dt);
      if (u.animTimer > 0) u.animTimer = Math.max(0, u.animTimer - dt);
      if (u.attackCooldown > 0) u.attackCooldown = Math.max(0, u.attackCooldown - dt);

      if (u.buffs.slowTimer > 0) u.buffs.slowTimer = Math.max(0, u.buffs.slowTimer - dt);
      if (u.buffs.stunTimer > 0) u.buffs.stunTimer = Math.max(0, u.buffs.stunTimer - dt);
      if (u.buffs.undyingTimer > 0) u.buffs.undyingTimer = Math.max(0, u.buffs.undyingTimer - dt);
      if (u.buffs.armorShredTimer > 0) {
        u.buffs.armorShredTimer -= dt;
        if (u.buffs.armorShredTimer <= 0) u.buffs.armorShredStacks = 0;
      }

      // Airborne knockback tumble physics (gravity 18 m/s²)
      if (u.isAirborneKnockback) {
        u.vy -= 18 * dt;
        u.x = Math.max(ALLY_CASTLE_X + 1.4, Math.min(ENEMY_CASTLE_X - 1.4, u.x + u.vx * dt));
        u.z = Math.max(-BATTLEFIELD_HALF_Z, Math.min(BATTLEFIELD_HALF_Z, u.z + u.vz * dt));
        u.y += u.vy * dt;
        const baseFly = u.traits.includes('airborne') ? 3.2 : 0;
        if (u.y <= baseFly) {
          u.y = baseFly;
          u.vx = 0;
          u.vy = 0;
          u.vz = 0;
          u.isAirborneKnockback = false;
        }
        continue;
      }

      // Burn DoT
      if (u.buffs.burnTimer > 0) {
        u.buffs.burnTimer -= dt;
        const burnTick = u.buffs.burnDps * dt;
        if (burnTick > 0) {
          u.hp -= burnTick;
          if (u.hp <= 0) {
            this.handleUnitDeath(u, null);
            continue;
          }
        }
      }

      if (u.traits.includes('holy_shield')) {
        u.buffs.shieldCooldown -= dt;
        if (u.buffs.shieldCooldown <= 0) {
          u.buffs.shieldCooldown = 8.0;
          u.buffs.shieldMax = Math.round(u.maxHp * 0.22);
          u.buffs.shield = u.buffs.shieldMax;
        }
      }

      if (u.traits.includes('holy_heal')) {
        u.buffs.healCooldown -= dt;
        if (u.buffs.healCooldown <= 0) {
          u.buffs.healCooldown = 4.0;
          let healed = 0;
          const cx = Math.floor(u.x / CELL_SIZE);
          const cz = Math.floor(u.z / CELL_SIZE);
          for (let dx = -1; dx <= 1 && healed < 4; dx++) {
            for (let dz = -1; dz <= 1 && healed < 4; dz++) {
              const bucket = grid.get(cellKey(cx + dx, cz + dz));
              if (!bucket) continue;
              for (const mate of bucket) {
                if (mate.dead || mate.team !== u.team || mate.hp >= mate.maxHp) continue;
                if (Math.hypot(mate.x - u.x, mate.z - u.z) <= 5.5) {
                  mate.hp = Math.min(mate.maxHp, mate.hp + Math.round(mate.maxHp * 0.08));
                  healed++;
                  if (healed >= 4) break;
                }
              }
            }
          }
        }
      }

      if (u.buffs.stunTimer > 0) {
        u.animState = 'idle';
        u.isCharging = false;
        continue;
      }

      // Fast O(N) spatial hash lane-cohesive target lookup (prioritize enemies in same Z lane)
      const cx = Math.floor(u.x / CELL_SIZE);
      const cz = Math.floor(u.z / CELL_SIZE);
      const searchR = Math.min(4, Math.max(2, Math.ceil((u.range + 4) / CELL_SIZE)));
      let target: UnitInstance | null = null;
      let minDist = Infinity;
      let bestScore = Infinity;

      for (let dgx = -searchR; dgx <= searchR; dgx++) {
        for (let dgz = -searchR; dgz <= searchR; dgz++) {
          const bucket = grid.get(cellKey(cx + dgx, cz + dgz));
          if (!bucket) continue;
          for (const other of bucket) {
            if (other.dead || other.team === u.team) continue;
            if (!canAttackTarget(u.range, u.traits, other.traits)) continue;
            const d = Math.hypot(other.x - u.x, other.z - u.z);
            let score = Math.hypot(other.x - u.x, (other.z - u.z) * 1.55);
            if (u.combatTag === 'assassin' && (other.role === 'ranged' || other.role === 'mage' || other.role === 'support')) {
              score *= 0.58;
            }
            if (score < bestScore) {
              bestScore = score;
              minDist = d;
              target = other;
            }
          }
        }
      }

      // If no enemy in nearby grid cells, scan for lane-cohesive frontline enemy so regiments always converge
      if (!target) {
        for (const other of alive) {
          if (other.dead || other.team === u.team) continue;
          if (!canAttackTarget(u.range, u.traits, other.traits)) continue;
          const d = Math.hypot(other.x - u.x, other.z - u.z);
          let score = Math.hypot(other.x - u.x, (other.z - u.z) * 1.55);
          if (u.combatTag === 'assassin' && (other.role === 'ranged' || other.role === 'mage' || other.role === 'support')) {
            score *= 0.58;
          }
          if (score < bestScore) {
            bestScore = score;
            minDist = d;
            target = other;
          }
        }
      }

      const enemyCastleX = u.team === 'ally' ? ENEMY_CASTLE_X : ALLY_CASTLE_X;
      const distCastle = Math.abs(enemyCastleX - u.x);
      const attackCastle = distCastle <= u.range + 2.2 && (!target || distCastle < minDist);

      if (attackCastle) {
        u.buffs.chargeRunTime = 0;
        u.isCharging = false;
        u.animState = u.animTimer > 0 ? 'attack' : 'idle';
        if (u.attackCooldown <= 0) {
          this.performCastleAttack(u, enemyCastleX);
        }
        continue;
      }

      if (target && minDist <= u.range + 0.65) {
        u.buffs.chargeRunTime = 0;
        u.isCharging = false;
        u.targetUid = target.uid;
        u.animState = u.animTimer > 0 ? 'attack' : 'idle';
        if (u.attackCooldown <= 0) {
          this.performAttack(u, target, grid);
        }
        continue;
      }

      // 2D Steering: hold wide 44m battle lines until melee lock-in within 12m
      let moveSpeed = getEffectiveMoveSpeed(u);
      if (this.bannerOwner === u.team) moveSpeed *= 1.08;
      if (u.team === 'ally') moveSpeed *= this.synSpeedMult;
      const chargeBuff = u.team === 'ally' && this.chargeOrderActiveTimer > 0;
      if (chargeBuff) moveSpeed *= 1.38;

      const engageTarget = target && minDist <= 12.0 ? target : null;
      const goalX = engageTarget ? engageTarget.x : enemyCastleX;
      const goalZ = engageTarget ? engageTarget.z : (u.formationZ * 0.7 + (target ? target.z * 0.3 : u.formationZ * 0.3));
      const dx = goalX - u.x;
      const dz = goalZ - u.z;
      const dist = Math.hypot(dx, dz) || 1;
      u.x += (dx / dist) * moveSpeed * dt * 0.88;
      u.z += (dz / dist) * moveSpeed * dt * 0.72;
      u.z = Math.max(-BATTLEFIELD_HALF_Z, Math.min(BATTLEFIELD_HALF_Z, u.z));
      u.x = Math.max(ALLY_CASTLE_X + 1.4, Math.min(ENEMY_CASTLE_X - 1.4, u.x));
      u.facing = dx >= 0 ? 1 : -1;
      u.animState = 'move';

      if (u.traits.includes('trample_charge') || u.role === 'cavalry' || chargeBuff) {
        u.buffs.chargeRunTime += dt;
        u.isCharging = u.buffs.chargeRunTime >= 0.8 || chargeBuff;
        if (u.buffs.chargeRunTime >= 1.6) {
          u.buffs.chargeReady = true;
        }
      } else {
        u.isCharging = false;
      }
    }

    // Fast O(N) spatial hash separation so 400 warriors form readable grand sweeping ranks
    for (const a of alive) {
      if (a.dead || a.isAirborneKnockback) continue;
      const cx = Math.floor(a.x / CELL_SIZE);
      const cz = Math.floor(a.z / CELL_SIZE);
      const isAirA = a.traits.includes('airborne');
      for (let dgx = -1; dgx <= 1; dgx++) {
        for (let dgz = -1; dgz <= 1; dgz++) {
          const bucket = grid.get(cellKey(cx + dgx, cz + dgz));
          if (!bucket) continue;
          for (const b of bucket) {
            if (b.uid <= a.uid || b.dead || b.isAirborneKnockback || a.team !== b.team) continue;
            if (isAirA !== b.traits.includes('airborne')) continue;
            const dx = b.x - a.x;
            const dz = b.z - a.z;
            const dSq = dx * dx + dz * dz;
            const minSep = a.scale >= 1.3 || b.scale >= 1.3 ? 2.15 : 1.18;
            if (dSq > 0.0001 && dSq < minSep * minSep) {
              const d = Math.sqrt(dSq);
              const push = (minSep - d) * 0.36;
              const nx = dx / d;
              const nz = dz / d;
              a.x -= nx * push * dt * 8.5;
              a.z -= nz * push * dt * 8.5;
              b.x += nx * push * dt * 8.5;
              b.z += nz * push * dt * 8.5;
            }
          }
        }
      }
    }

    // Keep fallen corpses visible on the warfield for 4.5s
    this.units = this.units.filter((u) => !u.dead || u.deathTimer < 4.5);
  }

  private performCastleAttack(u: UnitInstance, castleX: number): void {
    const orderAsMult = u.team === 'ally' && this.chargeOrderActiveTimer > 0 ? 1.35 : 1.0;
    const synAs = u.team === 'ally' ? this.synAsMult : 1.0;
    const as = getEffectiveAttackSpeed(u) * orderAsMult * synAs;
    u.attackCooldown = 1 / as;
    u.animTimer = Math.min(0.45, 0.7 / as);
    u.animState = 'attack';
    u.attackSeq += 1;
    u.comboIndex = (u.comboIndex + 1) % 3;

    const isCrit = this.rng() < u.critChance + (u.team === 'ally' ? this.synCritBonus : 0);
    let castleBonus = (this.bannerOwner === u.team ? 1.12 : 1.0) * (u.team === 'ally' ? this.synAtkMult : 1.0);
    if (u.combatTag === 'artillery') castleBonus *= 1.35;
    let dmg = calcDamage({
      rawAttack: u.attack,
      damageType: u.damageType,
      targetArmorType: 'building',
      targetArmor: 65,
      targetMagicRes: 65,
      attackerTraits: u.traits,
      isCrit,
      critMult: u.critMult,
      bonusMult: castleBonus,
    });

    const shielded = u.team === 'ally' ? this.enemyFortressShieldTimer > 0 : this.allyFortressShieldTimer > 0;
    if (shielded) {
      dmg = Math.max(1, Math.round(dmg * 0.32));
    }

    if (u.range >= 4.5) {
      this.events.push({
        kind: 'projectile',
        x1: u.x, y1: u.y + 1.3, z1: u.z,
        x2: castleX, y2: 2.2 + this.rng() * 1.4, z2: u.z * 0.45,
        color: u.accentColor,
        speed: u.projectileSpeed || 20,
        arc: u.role === 'ranged' ? 3.5 : 0.6,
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
    this.events.push({ kind: 'damage', x: castleX - u.facing * 1.5, y: 3.4, z: u.z * 0.5, amount: dmg, damageType: u.damageType, isCrit });
    this.events.push({ kind: 'sfx', x: castleX, sound: shielded ? 'blocked' : u.combatTag === 'artillery' ? 'siege' : 'hit' });
  }

  private queryNearbyEnemies(x: number, z: number, team: Team, radius: number, grid: Map<number, UnitInstance[]>): UnitInstance[] {
    const out: UnitInstance[] = [];
    const cx = Math.floor(x / CELL_SIZE);
    const cz = Math.floor(z / CELL_SIZE);
    const r = Math.ceil(radius / CELL_SIZE);
    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        const bucket = grid.get(cellKey(cx + dx, cz + dz));
        if (!bucket) continue;
        for (const u of bucket) {
          if (u.dead || u.team === team) continue;
          if (Math.hypot(u.x - x, u.z - z) <= radius) out.push(u);
        }
      }
    }
    return out;
  }

  private performAttack(attacker: UnitInstance, target: UnitInstance, grid: Map<number, UnitInstance[]>): void {
    const orderAsMult = attacker.team === 'ally' && this.chargeOrderActiveTimer > 0 ? 1.35 : 1.0;
    const synAs = attacker.team === 'ally' ? this.synAsMult : 1.0;
    const as = getEffectiveAttackSpeed(attacker) * orderAsMult * synAs;
    attacker.attackCooldown = 1 / as;
    attacker.animTimer = Math.min(0.42, 0.7 / as);
    attacker.animState = 'attack';
    attacker.attackSeq += 1;
    attacker.comboIndex = (attacker.comboIndex + 1) % 3;
    attacker.facing = target.x >= attacker.x ? 1 : -1;

    const isMelee = attacker.range < 4.5;
    let bonusMult = 1.0;

    // Cavalry charge / Tactical charge order launch!
    const isChargeHit = attacker.buffs.chargeReady;
    if (isChargeHit) {
      attacker.buffs.chargeReady = false;
      attacker.buffs.chargeRunTime = 0;
      attacker.isCharging = false;
      bonusMult *= 2.0;
      this.events.push({ kind: 'shockwave', x: target.x, z: target.z, color: '#fbbf24', radius: 3.2 });
      this.events.push({ kind: 'shake', intensity: 0.22 });
      const victims = this.queryNearbyEnemies(target.x, target.z, attacker.team, 2.8, grid);
      for (const other of victims) {
        if (!other.traits.includes('behemoth_unstoppable') && !other.traits.includes('airborne')) {
          other.buffs.stunTimer = Math.max(other.buffs.stunTimer, 0.85);
          other.vx = attacker.facing * (7.0 + this.rng() * 4.0);
          other.vy = 5.0 + this.rng() * 2.6;
          other.vz = (this.rng() - 0.5) * 3.5;
          other.isAirborneKnockback = true;
        }
      }
    }

    if (attacker.traits.includes('dragon_breath')) {
      this.events.push({ kind: 'breath', x: attacker.x + attacker.facing * 1.4, y: attacker.y + 0.6, z: attacker.z, facing: attacker.facing, range: 7.5, color: attacker.accentColor });
      this.events.push({ kind: 'sfx', x: attacker.x, sound: 'breath' });
      const coneCandidates = this.queryNearbyEnemies(attacker.x + attacker.facing * 3.5, attacker.z, attacker.team, 6.0, grid)
        .filter((victim) => {
          const dx = (victim.x - attacker.x) * attacker.facing;
          return dx >= -0.5 && dx <= 7.5 && Math.abs(victim.z - attacker.z) <= 4.0;
        })
        .sort((a, b) => Math.hypot(a.x - attacker.x, a.z - attacker.z) - Math.hypot(b.x - attacker.x, b.z - attacker.z))
        .slice(0, 6);
      if (coneCandidates.length > 0) {
        for (let i = 0; i < coneCandidates.length; i++) {
          const victim = coneCandidates[i];
          const isSec = i > 0;
          this.resolveSingleHit(attacker, victim, isSec ? bonusMult * 0.62 : bonusMult, isMelee, isSec);
          applyDragonBurn(victim, attacker.team);
        }
      } else {
        this.resolveSingleHit(attacker, target, bonusMult, isMelee, false);
        applyDragonBurn(target, attacker.team);
      }
      return;
    }

    if (!isMelee) {
      const dist = Math.hypot(target.x - attacker.x, target.z - attacker.z);
      this.events.push({
        kind: 'projectile',
        x1: attacker.x, y1: attacker.y + 1.3, z1: attacker.z,
        x2: target.x, y2: target.y + 0.9, z2: target.z,
        color: attacker.accentColor,
        speed: attacker.projectileSpeed || 21,
        arc: attacker.role === 'ranged' ? Math.min(6.2, 2.2 + dist * 0.24) : 0.45,
        kindTag: attacker.role === 'ranged' ? 'arrow' : 'magic',
      });
      this.events.push({
        kind: 'sfx',
        x: attacker.x,
        sound: attacker.combatTag === 'artillery' ? 'siege' : attacker.role === 'ranged' ? 'arrow' : 'magic',
      });
    } else {
      this.events.push({ kind: 'slash', x: (attacker.x + target.x) * 0.5, y: attacker.y + 1.05, z: target.z, facing: attacker.facing, color: attacker.accentColor, scale: attacker.scale });
      this.events.push({ kind: 'sfx', x: target.x, sound: attacker.combatTag === 'artillery' ? 'siege' : 'hit' });
    }

    this.resolveSingleHit(attacker, target, bonusMult, isMelee, false);

    if (attacker.traits.includes('multishot')) {
      const extras = this.queryNearbyEnemies(target.x, target.z, attacker.team, 6.0, grid)
        .filter((o) => o.uid !== target.uid && canAttackTarget(attacker.range, attacker.traits, o.traits))
        .slice(0, 1);
      for (const extra of extras) {
        const dist = Math.hypot(extra.x - attacker.x, extra.z - attacker.z);
        this.events.push({
          kind: 'projectile',
          x1: attacker.x, y1: attacker.y + 1.3, z1: attacker.z,
          x2: extra.x, y2: extra.y + 0.9, z2: extra.z,
          color: attacker.accentColor,
          speed: attacker.projectileSpeed || 21,
          arc: Math.min(6.2, 2.2 + dist * 0.24),
          kindTag: 'arrow',
        });
        this.resolveSingleHit(attacker, extra, bonusMult * 0.55, isMelee, true);
      }
    }

    if (attacker.traits.includes('chain_lightning')) {
      this.events.push({ kind: 'sfx', x: target.x, sound: 'lightning' });
      const visited = new Set<number>([target.uid]);
      let prev = target;
      let mult = bonusMult;
      for (let b = 0; b < 2; b++) {
        mult *= 0.72;
        const next = this.queryNearbyEnemies(prev.x, prev.z, attacker.team, 5.2, grid).find((o) => !visited.has(o.uid));
        if (!next) break;
        visited.add(next.uid);
        this.events.push({ kind: 'lightning', x1: prev.x, y1: prev.y + 1.2, z1: prev.z, x2: next.x, y2: next.y + 1.2, z2: next.z, color: attacker.accentColor });
        this.resolveSingleHit(attacker, next, mult, false, true);
        prev = next;
      }
    }

    if (attacker.aoeRadius > 0 && !attacker.traits.includes('dragon_breath')) {
      const splash = this.queryNearbyEnemies(target.x, target.z, attacker.team, attacker.aoeRadius, grid)
        .filter((o) => o.uid !== target.uid)
        .sort((a, b) => Math.hypot(a.x - target.x, a.z - target.z) - Math.hypot(b.x - target.x, b.z - target.z))
        .slice(0, 4);
      for (const other of splash) {
        this.resolveSingleHit(attacker, other, bonusMult * 0.42, isMelee, true);
      }
    }
  }

  private resolveSingleHit(attacker: UnitInstance, target: UnitInstance, bonusMult: number, isMelee: boolean, isSecondary: boolean): void {
    if (target.dead) return;
    let tacticalMult = bonusMult * (this.bannerOwner === attacker.team ? 1.12 : 1.0) * (attacker.team === 'ally' ? this.synAtkMult : 1.0);

    // Hard tactical counter system
    if (attacker.combatTag === 'anti_cav' && target.role === 'cavalry') {
      tacticalMult *= 1.50;
      if (target.isCharging || target.buffs.chargeReady) {
        target.isCharging = false;
        target.buffs.chargeReady = false;
        target.buffs.chargeRunTime = 0;
        if (!isSecondary) {
          this.events.push({ kind: 'sfx', x: target.x, sound: 'blocked' });
        }
      }
    } else if (attacker.combatTag === 'assassin' && (target.role === 'ranged' || target.role === 'mage' || target.role === 'support')) {
      tacticalMult *= 1.35;
    } else if (attacker.combatTag === 'anti_air' && (target.role === 'air' || target.traits.includes('airborne'))) {
      tacticalMult *= 1.40;
    } else if (attacker.combatTag === 'anti_air' && target.armorType === 'heavy') {
      tacticalMult *= 1.20;
    } else if (attacker.combatTag === 'artillery' && (target.armorType === 'heavy' || target.armorType === 'behemoth')) {
      tacticalMult *= 1.35;
    }

    const isCrit = this.rng() < attacker.critChance + (attacker.team === 'ally' ? this.synCritBonus : 0);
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
      bonusMult: tacticalMult,
    });

    if (isSecondary && (target.traits.includes('iron_wall') || target.armorType === 'heavy')) {
      dmg = Math.max(1, Math.round(dmg * 0.70));
    }

    if (target.team === 'ally' && this.shieldWallActiveTimer > 0) {
      dmg = Math.max(1, Math.round(dmg * 0.55));
      if (!isSecondary && this.rng() < 0.25) {
        this.events.push({ kind: 'sfx', x: target.x, sound: 'blocked' });
      }
    }
    if (target.team === 'ally' && this.synDrMult < 1.0) {
      dmg = Math.max(1, Math.round(dmg * this.synDrMult));
    }

    const execBonus = getExecuteBonusDamage(attacker, target.hp, target.maxHp);
    if (execBonus > 0) dmg += execBonus;

    if (attacker.traits.includes('armor_sunder')) applyArmorSunder(target);
    if (attacker.traits.includes('frost_slow')) applyFrostSlow(target);

    if (!isSecondary) {
      const kb = calcKnockbackDistance(attacker.knockback, target.mass, target.traits);
      if (kb > 0.1) {
        target.x = Math.max(ALLY_CASTLE_X + 1.4, Math.min(ENEMY_CASTLE_X - 1.4, target.x + attacker.facing * Math.min(1.6, kb)));
      }
    }

    const dealt = this.applyRawDamageToUnit(target, dmg, attacker.damageType, isCrit, attacker);

    const ls = getLifestealFraction(attacker);
    if (ls > 0 && dealt > 0 && !attacker.dead) {
      attacker.hp = Math.min(attacker.maxHp, attacker.hp + Math.max(1, Math.round(dealt * ls)));
    }

    const reflect = getThornsReflect(target.traits, isMelee, dealt);
    if (reflect > 0 && !attacker.dead && !isSecondary) {
      this.applyRawDamageToUnit(attacker, reflect, 'physical', false, null);
    }
  }

  private applyRawDamageToUnit(target: UnitInstance, amount: number, damageType: UnitInstance['damageType'], isCrit: boolean, killer: UnitInstance | null): number {
    if (target.dead) return 0;
    if (target.buffs.undyingTimer > 0) return 0;

    target.hitFlashTimer = 0.12;
    let remaining = amount;
    if (target.buffs.shield > 0) {
      const absorbed = Math.min(target.buffs.shield, remaining);
      target.buffs.shield -= absorbed;
      remaining -= absorbed;
    }
    target.hp -= remaining;
    this.events.push({ kind: 'damage', x: target.x, y: target.y + 1.5, z: target.z, amount, damageType, isCrit });
    if (isCrit) {
      this.events.push({ kind: 'sfx', x: target.x, sound: 'crit' });
    }

    if (target.hp <= 0) {
      if (target.traits.includes('undying_will') && !target.buffs.undyingUsed) {
        target.buffs.undyingUsed = true;
        target.buffs.undyingTimer = 2.5;
        target.hp = 1;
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
    if (!unit.isAirborneKnockback && killer) {
      unit.vx = killer.facing * (2.2 + this.rng() * 2.5);
      unit.vy = 2.8 + this.rng() * 1.8;
      unit.vz = (this.rng() - 0.5) * 1.6;
    }
    this.events.push({ kind: 'death', unitUid: unit.uid, x: unit.x, z: unit.z, team: unit.team });

    // Death split strictly obeys team cap so mass battles never explode past 400
    if (unit.traits.includes('death_split')) {
      const cap = unit.team === 'ally' ? ALLY_UNIT_CAP : ENEMY_UNIT_CAP;
      const room = cap - this.countAlive(unit.team);
      const sp = Math.min(2, room);
      for (let i = 0; i < sp; i++) {
        this.spawnUnitById('skeleton_minion', unit.team, unit.x + (i === 0 ? -0.5 : 0.5), unit.z + (i === 0 ? -0.6 : 0.6));
      }
    }

    if (unit.team === 'ally') {
      this.unitsLost += 1;
      return;
    }

    if (unit.team === 'enemy') {
      this.kills += 1;
      if (!this.hitMilestones.has(this.kills)) {
        const banner =
          this.kills === 50
            ? '🔥 五十斩 · 铁骑碾阵！'
            : this.kills === 150
              ? '⚡ 百五斩 · 锐不可当！'
              : this.kills === 300
                ? '👑 三百斩 · 尸山血海！'
                : this.kills === 500
                  ? '🌌 五百斩 · 万界霸主！'
                  : null;
        if (banner) {
          this.hitMilestones.add(this.kills);
          this.streakBanner = banner;
          this.streakTimer = 2.2;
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

      if (killer && killer.traits.includes('mana_siphon')) {
        this.gold += 5;
        this.xp += 1;
      }

      const isSupplyWarden = unit.name.startsWith('军资巨兽·');
      if (isSupplyWarden) {
        this.cores += 1;
        this.earnedEssence += 10;
        this.spawnDrop(unit.x, unit.z, 'rune', 1, rollRune(this.rng() < 0.3 ? 'legendary' : 'epic', this.rng));
        this.spawnDrop(unit.x + 1.0, unit.z, 'gold', 150);
        this.events.push({ kind: 'sfx', x: unit.x, sound: 'drop' });
        this.streakBanner = '🎁 击杀军资巨兽！核心+1 & 史诗符文掉落！';
        this.streakTimer = 2.8;
        return;
      }

      const baseDropChance = (unit.isBoss ? 1.0 : unit.isElite ? 0.6 : 0.08) * (1 + this.mods.dropRatePct + this.synDropBonus) * th.dropMult;
      if (unit.isBoss) {
        this.spawnDrop(unit.x, unit.z, 'rune', 1, rollRune(this.rng() < 0.35 ? 'legendary' : 'epic', this.rng));
        this.spawnDrop(unit.x + 1.0, unit.z, 'gold', 120);
        this.events.push({ kind: 'sfx', x: unit.x, sound: 'drop' });
      } else if (this.rng() < baseDropChance) {
        const r = this.rng();
        if (r < 0.2) {
          this.spawnDrop(unit.x, unit.z, 'rune', 1, rollRune(undefined, this.rng));
          this.events.push({ kind: 'sfx', x: unit.x, sound: 'drop' });
        } else if (r < 0.55) {
          this.spawnDrop(unit.x, unit.z, 'soul', 8 + this.era * 2);
        } else {
          this.spawnDrop(unit.x, unit.z, 'gold', 35 + this.era * 12);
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
        aliveByDef[u.defId] = (aliveByDef[u.defId] ?? 0) + 1;
      } else {
        enemyCount++;
        if (u.x < enemyFrontX) enemyFrontX = u.x;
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
      unitsLost: this.unitsLost,
      waveIndex: this.waveIndex,
      waveLabel: this.waveLabel,
      allyCastleHp: this.allyCastleHp,
      allyCastleMaxHp: this.allyCastleMaxHp,
      enemyCastleHp: this.enemyCastleHp,
      enemyCastleMaxHp: this.enemyCastleMaxHp,
      allyFortressShieldTimer: this.allyFortressShieldTimer,
      enemyFortressShieldTimer: this.enemyFortressShieldTimer,
      bannerControl: this.bannerControl,
      bannerOwner: this.bannerOwner,
      midfieldHoldSec: this.midfieldHoldSec,
      deployLane: this.deployLane,
      activeSynergies: [...this.activeSynergies],
      allyCount,
      enemyCount,
      allyCap: ALLY_UNIT_CAP,
      enemyCap: ENEMY_UNIT_CAP,
      batchMode: this.batchMode,
      chargeOrderCooldown: this.chargeOrderCooldown,
      chargeOrderMaxCooldown: this.chargeOrderMaxCooldown,
      chargeOrderActiveTimer: this.chargeOrderActiveTimer,
      shieldWallActiveTimer: this.shieldWallActiveTimer,
      commanderCooldown: this.commanderCooldown,
      commanderMaxCooldown: this.commanderMaxCooldown,
      rallyCooldown: this.rallyCooldown,
      rallyMaxCooldown: this.rallyMaxCooldown,
      autoSpawn: this.autoSpawn,
      autoMerge: this.autoMerge,
      autoOrders: this.autoOrders,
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
