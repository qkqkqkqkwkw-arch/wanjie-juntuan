export type FactionId = 'human' | 'beast' | 'abyss' | 'mixed';
export type Team = 'ally' | 'enemy';
export type DamageType = 'physical' | 'magic' | 'siege' | 'true';
export type ArmorType = 'light' | 'heavy' | 'behemoth' | 'magic' | 'building';
export type UnitRole = 'tank' | 'melee' | 'ranged' | 'cavalry' | 'mage' | 'air' | 'support' | 'boss';
export type RuneRarity = 'common' | 'rare' | 'epic' | 'legendary';
export type QualityTier = 'low' | 'medium' | 'high';
export type CameraMode = 'follow' | 'overview' | 'hero';
export type OrientationMode = 'auto' | 'landscape' | 'portrait';
export type BattleTheme = 'epic' | 'scifi';
export type DamageNumberMode = 'off' | 'minimal' | 'full';
export type BatchMode = 1 | 2 | 4 | 'max';
export type DeployLane = 'all' | 'north' | 'mid' | 'south';
export type BannerOwner = 'ally' | 'enemy' | 'neutral';
export type CombatTag = 'anti_cav' | 'assassin' | 'anti_air' | 'artillery';

export interface SynergyBadge {
  id: string;
  name: string;
  bonusText: string;
  color: string;
}

export type TraitId =
  | 'iron_wall'
  | 'holy_shield'
  | 'behemoth_unstoppable'
  | 'thorns'
  | 'trample_charge'
  | 'armor_sunder'
  | 'dragon_breath'
  | 'multishot'
  | 'execute'
  | 'blood_frenzy'
  | 'holy_heal'
  | 'undying_will'
  | 'death_split'
  | 'commander_aura'
  | 'treasure_hunter'
  | 'frost_slow'
  | 'chain_lightning'
  | 'airborne'
  | 'siege_breaker'
  | 'mana_siphon';

export interface TraitDefinition {
  id: TraitId;
  name: string;
  shortTag: string;
  category: 'defense' | 'offense' | 'magic' | 'aura' | 'economy' | 'mobility';
  color: string;
  bgColor: string;
  description: string;
  formulaText: string;
  values: Record<string, number>;
}

export interface UnitStats {
  maxHp: number;
  attack: number;
  attackSpeed: number; // attacks per second
  range: number; // meters (>= 4.5 counts as ranged and can hit airborne)
  moveSpeed: number; // m/s
  armor: number;
  magicRes: number;
  critChance: number; // 0..1
  critMult: number; // e.g. 1.75
  knockback: number;
  mass: number;
  aoeRadius: number;
  projectileSpeed: number;
  flightHeight: number; // > 0 for airborne visual
}

export interface UnitDefinition {
  id: string;
  name: string;
  shortName: string;
  faction: Exclude<FactionId, 'mixed'> | 'mythic';
  tier: 1 | 2 | 3 | 4 | 5;
  isMythic?: boolean;
  role: UnitRole;
  combatTag?: CombatTag;
  damageType: DamageType;
  armorType: ArmorType;
  costGold: number;
  costSoul: number;
  cooldown: number; // seconds
  squadCount: number; // spawned per click
  modelId: string;
  scale: number;
  accentColor: string;
  iconEmoji: string;
  summary: string;
  stats: UnitStats;
  traits: TraitId[];
}

export interface RuneItem {
  id: string;
  name: string;
  rarity: RuneRarity;
  hpPct: number;
  atkPct: number;
  armorFlat: number;
  magicResFlat: number;
  atkSpeedPct: number;
  critChanceFlat: number;
  traitId?: TraitId;
  extraTraitId?: TraitId;
  createdAt: number;
}

export interface TalentNode {
  id: string;
  faction: Exclude<FactionId, 'mixed'>;
  name: string;
  description: string;
  maxRank: number;
  costEssence: number;
  bonusPerRank: {
    hpPct?: number;
    atkPct?: number;
    armorFlat?: number;
    atkSpeedPct?: number;
    goldGainPct?: number;
    dropRatePct?: number;
    cooldownPct?: number;
    startGold?: number;
    castleHpPct?: number;
    xpGainPct?: number;
    soulGainPct?: number;
    critFlat?: number;
  };
}

export interface RaceDefinition {
  id: FactionId;
  name: string;
  subtitle: string;
  color: string;
  badge: string;
  description: string;
  starterUnits: string[]; // unit IDs shown in dock initially (up to 8)
  reserveUnits?: string[]; // additional swappable units for mixed mode
  talents: TalentNode[];
  passiveSummary: string;
}

export interface EraChoiceCard {
  id: string;
  name: string;
  rarity: RuneRarity;
  description: string;
  tag: string;
  effect: {
    atkPct?: number;
    hpPct?: number;
    atkSpeedPct?: number;
    armorFlat?: number;
    cooldownPct?: number;
    dropRatePct?: number;
    goldFlat?: number;
    soulFlat?: number;
    coreFlat?: number;
    squadBonus?: number;
    castleHealPct?: number;
    unlockUnitId?: string;
    grantRuneRarity?: RuneRarity;
  };
}

export interface FusionRecipe {
  id: string;
  resultUnitId: string;
  name: string;
  description: string;
  ingredientA: string; // unit id
  ingredientB: string; // unit id
  minLiveEach: number; // minimum alive on field OR upgraded level >= minStarEach
  minStarEach: number;
  costGold: number;
  costSoul: number;
  costCore: number;
}

export interface EnemyWaveEntry {
  unitId: string;
  count: number;
  delay?: number;
  isBoss?: boolean;
}

export interface StageDefinition {
  id: number;
  name: string;
  subtitle: string;
  difficulty: string;
  enemyCastleHp: number;
  enemyFaction: Exclude<FactionId, 'mixed'>;
  isEndless?: boolean;
  rewardEssence: number;
  waveInterval: number;
  waves: {
    timeSec: number;
    title: string;
    entries: EnemyWaveEntry[];
  }[];
  ambientColor: string;
  horizonColor: string;
  skyTopColor: string;
}

export interface ActiveBuffs {
  shield: number;
  shieldMax: number;
  shieldCooldown: number;
  healCooldown: number;
  armorShredStacks: number;
  armorShredTimer: number;
  burnTimer: number;
  burnDps: number;
  burnSourceTeam: Team | null;
  slowTimer: number;
  stunTimer: number;
  undyingUsed: boolean;
  undyingTimer: number;
  chargeRunTime: number;
  chargeReady: boolean;
}

export interface UnitInstance {
  uid: number;
  defId: string;
  name: string;
  team: Team;
  role: UnitRole;
  combatTag?: CombatTag;
  damageType: DamageType;
  armorType: ArmorType;
  x: number; // battlefield axis: ally castle -30, enemy castle +30
  z: number; // lane depth: -5..+5
  y: number; // flight height
  facing: number; // +1 right (ally), -1 left (enemy)
  scale: number;
  isElite: boolean;
  isMythic: boolean;
  isBoss: boolean;
  starLevel: number;
  hp: number;
  maxHp: number;
  attack: number;
  attackSpeed: number;
  range: number;
  moveSpeed: number;
  armor: number;
  magicRes: number;
  critChance: number;
  critMult: number;
  knockback: number;
  mass: number;
  aoeRadius: number;
  projectileSpeed: number;
  bountyGold: number;
  bountySoul: number;
  bountyXp: number;
  traits: TraitId[];
  animState: 'idle' | 'move' | 'attack' | 'death';
  animTimer: number;
  attackSeq: number;
  attackCooldown: number;
  hitFlashTimer: number;
  deathTimer: number;
  dead: boolean;
  targetUid: number | null;
  auraAtkSpeedBonus: number;
  auraArmorBonus: number;
  buffs: ActiveBuffs;
  modelId: string;
  accentColor: string;
  vx: number;
  vy: number;
  vz: number;
  isAirborneKnockback: boolean;
  isCharging: boolean;
  hasBanner: boolean;
  comboIndex: number;
  formationZ: number;
}

export type DropType = 'gold' | 'soul' | 'core' | 'rune';

export interface LootDrop {
  id: number;
  type: DropType;
  x: number;
  z: number;
  y: number;
  vy: number;
  value: number;
  rune?: RuneItem;
  collected: boolean;
  magnetizing: boolean;
  age: number;
}

export type BattleEvent =
  | { kind: 'damage'; x: number; y: number; z: number; amount: number; damageType: DamageType; isCrit: boolean; isBurn?: boolean }
  | { kind: 'heal'; x: number; y: number; z: number; amount: number }
  | { kind: 'text'; x: number; y: number; z: number; text: string; color: string }
  | { kind: 'slash'; x: number; y: number; z: number; facing: number; color: string; scale: number }
  | { kind: 'projectile'; x1: number; y1: number; z1: number; x2: number; y2: number; z2: number; color: string; speed: number; arc: number; kindTag: 'arrow' | 'magic' | 'bolt' }
  | { kind: 'breath'; x: number; y: number; z: number; facing: number; range: number; color: string }
  | { kind: 'lightning'; x1: number; y1: number; z1: number; x2: number; y2: number; z2: number; color: string }
  | { kind: 'pillar'; x: number; z: number; color: string; radius: number }
  | { kind: 'shockwave'; x: number; z: number; color: string; radius: number }
  | { kind: 'rally'; team: Team; orderType: 'charge' | 'shield' }
  | { kind: 'spawn'; unitUid: number; defId: string; team: Team; isMythic: boolean; isElite: boolean }
  | { kind: 'death'; unitUid: number; x: number; z: number; team: Team }
  | { kind: 'drop'; drop: LootDrop }
  | { kind: 'pickup'; dropId: number; type: DropType; value: number; runeName?: string }
  | { kind: 'shake'; intensity: number }
  | { kind: 'sfx'; x?: number; sound: 'spawn' | 'hit' | 'crit' | 'blocked' | 'arrow' | 'siege' | 'magic' | 'breath' | 'lightning' | 'merge' | 'mythic' | 'drop' | 'coin' | 'era' | 'horn' | 'charge' | 'boss' | 'heal' | 'upgrade' | 'meteor' | 'victory' | 'defeat' | 'ui' };

export interface GlobalRunMods {
  atkPct: number;
  hpPct: number;
  atkSpeedPct: number;
  armorFlat: number;
  cooldownPct: number;
  dropRatePct: number;
  goldGainPct: number;
  soulGainPct: number;
  xpGainPct: number;
  squadBonus: number;
  critFlat: number;
}

export interface PersistentSave {
  version: number;
  essence: number;
  talentRanks: Record<string, number>;
  bestStage: number;
  endlessBestWave: number;
  endlessBestKills: number;
  totalKills: number;
  totalFusions: number;
  unlockedCodex: string[];
  lastFaction: FactionId;
  quality: QualityTier;
  muted: boolean;
  audioMode?: 'full' | 'cues' | 'muted';
  orientationMode?: OrientationMode;
  battleTheme?: BattleTheme;
  damageNumbers?: DamageNumberMode;
  autoOrders?: boolean;
  customDecks?: Partial<Record<FactionId, string[]>>;
  bestRanks?: Record<number, string>;
}

export interface BattleSnapshot {
  status: 'playing' | 'paused' | 'victory' | 'defeat';
  stageId: number;
  stageName: string;
  isEndless: boolean;
  endlessRound: number;
  faction: FactionId;
  timeSec: number;
  era: number; // 1..5
  eraProgress: number; // 0..1 (time-based)
  xp: number;
  xpToNextEra: number;
  eraGoldCost: number;
  canUpgradeEraByXp: boolean;
  canUpgradeEraByGold: boolean;
  canUpgradeEra: boolean;
  pendingEraChoices: EraChoiceCard[];
  gold: number;
  soul: number;
  cores: number;
  kills: number;
  unitsLost: number;
  waveIndex: number;
  waveLabel: string;
  allyCastleHp: number;
  allyCastleMaxHp: number;
  enemyCastleHp: number;
  enemyCastleMaxHp: number;
  allyFortressShieldTimer: number;
  enemyFortressShieldTimer: number;
  bannerControl: number; // -100..+100
  bannerOwner: BannerOwner;
  midfieldHoldSec: number;
  deployLane: DeployLane;
  activeSynergies: SynergyBadge[];
  frontlinePct: number;
  allyCount: number;
  enemyCount: number;
  allyCap: number;
  enemyCap: number;
  batchMode: BatchMode;
  chargeOrderCooldown: number;
  chargeOrderMaxCooldown: number;
  chargeOrderActiveTimer: number;
  shieldWallActiveTimer: number;
  commanderCooldown: number;
  commanderMaxCooldown: number;
  rallyCooldown: number;
  rallyMaxCooldown: number;
  autoSpawn: boolean;
  autoMerge: boolean;
  autoOrders: boolean;
  speedMult: 1 | 2 | 3;
  loadout: string[]; // active unit IDs in dock
  unlockedMythics: string[];
  unlockedMercenaries: string[];
  unitLevels: Record<string, number>;
  unitCooldowns: Record<string, number>;
  unitRunes: Record<string, RuneItem[]>;
  runeInventory: RuneItem[];
  aliveByDef: Record<string, number>;
  mergeableByDef: Record<string, boolean>;
  dropsUncollected: number;
  score: number;
  earnedEssence: number;
  totalFusionsThisRun: number;
  totalMergesThisRun: number;
  bossAlert: string | null;
  streakBanner: string | null;
  mods: GlobalRunMods;
}
