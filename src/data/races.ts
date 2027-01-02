import { EraChoiceCard, RaceDefinition } from '../core/types';
import { UNIT_LIST } from './units';

const ALL_UNIT_IDS = UNIT_LIST.map((u) => u.id);
const reserveFor = (starters: string[]) => ALL_UNIT_IDS.filter((id) => !starters.includes(id));

const MIXED_STARTERS = [
  'iron_infantry',
  'pike_phalanx',
  'heavy_crossbow',
  'royal_cavalry',
  'horned_mammoth',
  'raptor_rider_unit',
  'imperial_walker',
  'glacial_chronodragon',
];

const HUMAN_STARTERS = [
  'iron_infantry',
  'pike_phalanx',
  'heavy_crossbow',
  'siege_hammer',
  'battle_cleric',
  'pegasus_lancer',
  'imperial_walker',
  'seraph_valkyrie',
];

const BEAST_STARTERS = [
  'berserker_orc',
  'raptor_pack',
  'javelin_hunter',
  'horned_mammoth',
  'raptor_rider_unit',
  'flame_shaman',
  'thunder_wasp',
  'mammoth_warlord',
];

const ABYSS_STARTERS = [
  'skeleton_guard',
  'shadow_assassin',
  'plague_ooze',
  'blood_reaper',
  'dread_gargoyle',
  'plague_alchemist',
  'frost_wyrm',
  'reaper_sovereign',
];

export const RACE_LIST: RaceDefinition[] = [
  {
    id: 'mixed',
    name: '万界混编',
    subtitle: '全族主力 · 48兵种自由配阵',
    color: '#f59e0b',
    badge: '推荐',
    description: '开局集结盾墙、反骑长枪、破甲重弩、重骑、三角龙、龙骑与神机火炮甲；支持三路战术分兵与战前 8 槽自由配阵。',
    passiveSummary: '初始金币 +80 / 全族 48 兵种自由编队',
    starterUnits: MIXED_STARTERS,
    reserveUnits: reserveFor(MIXED_STARTERS),
    talents: [
      { id: 'mx_gold', faction: 'human', name: '军费筹措', description: '开局金币 +60 / 级', maxRank: 4, costEssence: 30, bonusPerRank: { startGold: 60 } },
      { id: 'mx_drop', faction: 'beast', name: '万界寻宝', description: '战利品掉落率 +12% / 级', maxRank: 4, costEssence: 35, bonusPerRank: { dropRatePct: 0.12 } },
      { id: 'mx_xp', faction: 'abyss', name: '军功洞察', description: '战功 XP 获取 +12% / 级', maxRank: 4, costEssence: 35, bonusPerRank: { xpGainPct: 0.12 } },
    ],
  },
  {
    id: 'human',
    name: '圣辉帝国',
    subtitle: '铁壁枪弩 · 天马炮甲',
    color: '#3b82f6',
    badge: '稳健',
    description: '高甲盾卫与反骑长枪阵守线，重弩防空、圣咏牧师群体圣盾愈合，天马圣枪骑与神机火炮甲制霸空地，T5 直出炽天使圣翼军。',
    passiveSummary: '全体护甲 +10 / 主堡生命 +15%',
    starterUnits: HUMAN_STARTERS,
    reserveUnits: reserveFor(HUMAN_STARTERS),
    talents: [
      { id: 'hu_hp', faction: 'human', name: '圣盾祈祷', description: '全军生命 +8% / 级', maxRank: 5, costEssence: 25, bonusPerRank: { hpPct: 0.08 } },
      { id: 'hu_armor', faction: 'human', name: '精钢重铠', description: '全军护甲 +6 / 级', maxRank: 5, costEssence: 25, bonusPerRank: { armorFlat: 6 } },
      { id: 'hu_gold', faction: 'human', name: '帝国税赋', description: '金币收益 +10% / 级', maxRank: 5, costEssence: 30, bonusPerRank: { goldGainPct: 0.1 } },
      { id: 'hu_castle', faction: 'human', name: '圣辉壁垒', description: '主堡血量 +12% / 级', maxRank: 4, costEssence: 30, bonusPerRank: { castleHpPct: 0.12 } },
      { id: 'hu_cd', faction: 'human', name: '操典演练', description: '出兵冷却 -6% / 级', maxRank: 4, costEssence: 40, bonusPerRank: { cooldownPct: 0.06 } },
      { id: 'hu_start', faction: 'human', name: '皇家军需', description: '开局金币 +50 / 级', maxRank: 4, costEssence: 35, bonusPerRank: { startGold: 50 } },
    ],
  },
  {
    id: 'beast',
    name: '荒原兽潮',
    subtitle: '迅猛龙群 · 巨兽战车',
    color: '#ef4444',
    badge: '猛攻',
    description: '迅猛龙群与龙骑突袭切穿后排，三角龙与魔牛霸体冲锋，雷霆巨蜂制空链雷，T5 蛮荒巨兽战车碾平敌堡。',
    passiveSummary: '全军攻击 +10% / 暴击率 +5%',
    starterUnits: BEAST_STARTERS,
    reserveUnits: reserveFor(BEAST_STARTERS),
    talents: [
      { id: 'be_atk', faction: 'beast', name: '嗜血本能', description: '全军攻击 +8% / 级', maxRank: 5, costEssence: 25, bonusPerRank: { atkPct: 0.08 } },
      { id: 'be_as', faction: 'beast', name: '战鼓催动', description: '全军攻速 +7% / 级', maxRank: 5, costEssence: 30, bonusPerRank: { atkSpeedPct: 0.07 } },
      { id: 'be_crit', faction: 'beast', name: '撕裂獠牙', description: '暴击率 +4% / 级', maxRank: 5, costEssence: 30, bonusPerRank: { critFlat: 0.04 } },
      { id: 'be_drop', faction: 'beast', name: '掠夺嗅觉', description: '战利品掉率 +12% / 级', maxRank: 4, costEssence: 30, bonusPerRank: { dropRatePct: 0.12 } },
      { id: 'be_hp', faction: 'beast', name: '巨兽筋骨', description: '全军生命 +8% / 级', maxRank: 5, costEssence: 30, bonusPerRank: { hpPct: 0.08 } },
      { id: 'be_cd', faction: 'beast', name: '兽潮涌动', description: '出兵冷却 -6% / 级', maxRank: 4, costEssence: 40, bonusPerRank: { cooldownPct: 0.06 } },
    ],
  },
  {
    id: 'abyss',
    name: '深渊龙裔',
    subtitle: '暗影刺杀 · 冰霜亡灵',
    color: '#a855f7',
    badge: '奇诡',
    description: '骸骨与腐化魔泥亡语铺场，暗影刺客与幽冥魔蝠双线切后排，血镰卫反骑断冲锋，冰霜巨龙与冥狱死神亲卫冰封斩首。',
    passiveSummary: '魂晶收益 +25% / 掉落率 +18%',
    starterUnits: ABYSS_STARTERS,
    reserveUnits: reserveFor(ABYSS_STARTERS),
    talents: [
      { id: 'ab_soul', faction: 'abyss', name: '魂晶献祭', description: '魂晶收益 +15% / 级', maxRank: 5, costEssence: 25, bonusPerRank: { soulGainPct: 0.15 } },
      { id: 'ab_xp', faction: 'abyss', name: '古龙低语', description: '战功 XP 获取 +12% / 级', maxRank: 5, costEssence: 30, bonusPerRank: { xpGainPct: 0.12 } },
      { id: 'ab_drop', faction: 'abyss', name: '暗域宝藏', description: '掉落率 +14% / 级', maxRank: 4, costEssence: 30, bonusPerRank: { dropRatePct: 0.14 } },
      { id: 'ab_atk', faction: 'abyss', name: '深渊魔纹', description: '全军攻击 +8% / 级', maxRank: 5, costEssence: 30, bonusPerRank: { atkPct: 0.08 } },
      { id: 'ab_as', faction: 'abyss', name: '幽冥疾风', description: '全军攻速 +7% / 级', maxRank: 4, costEssence: 35, bonusPerRank: { atkSpeedPct: 0.07 } },
      { id: 'ab_cd', faction: 'abyss', name: '骨潮复苏', description: '出兵冷却 -6% / 级', maxRank: 4, costEssence: 40, bonusPerRank: { cooldownPct: 0.06 } },
    ],
  },
];

export const RACE_MAP = RACE_LIST.reduce(
  (acc, r) => {
    acc[r.id] = r;
    return acc;
  },
  {} as Record<string, RaceDefinition>,
);

export const ALL_TALENTS = [
  ...RACE_LIST[0].talents,
  ...RACE_LIST[1].talents,
  ...RACE_LIST[2].talents,
  ...RACE_LIST[3].talents,
];

/** Era upgrade 3-choice roguelike cards */
export const ERA_CHOICE_POOL: EraChoiceCard[] = [
  { id: 'ec_atk', name: '锋刃淬炼', rarity: 'rare', tag: '攻击', description: '本局全军攻击力 +18%', effect: { atkPct: 0.18 } },
  { id: 'ec_hp', name: '坚韧军纪', rarity: 'rare', tag: '生命', description: '本局全军最大生命 +20%，并修复主堡 18%', effect: { hpPct: 0.20, castleHealPct: 0.18 } },
  { id: 'ec_as', name: '疾风战号', rarity: 'epic', tag: '攻速', description: '本局全军攻击速度 +18%，出兵冷却 -10%', effect: { atkSpeedPct: 0.18, cooldownPct: 0.10 } },
  { id: 'ec_armor', name: '铁壁重铠', rarity: 'common', tag: '防御', description: '本局全军护甲 +16', effect: { armorFlat: 16 } },
  { id: 'ec_squad', name: '扩编征召', rarity: 'legendary', tag: '爆兵', description: '所有 T1–T2 方阵每次召唤人数额外 +2！', effect: { squadBonus: 2 } },
  { id: 'ec_loot', name: '战利狂潮', rarity: 'epic', tag: '补给', description: '掉落率 +45%，立刻获补 220 金币与 18 魂晶', effect: { dropRatePct: 0.45, goldFlat: 220, soulFlat: 18 } },
  { id: 'ec_warchest', name: '皇家军饷', rarity: 'legendary', tag: '爆兵', description: '立刻获得 360 金币与 32 魂晶，全速成军', effect: { goldFlat: 360, soulFlat: 32 } },
  { id: 'ec_rune', name: '遗迹秘匣', rarity: 'epic', tag: '符文', description: '立刻获赠 1 枚史诗品质词条符文 + 160 金币', effect: { grantRuneRarity: 'epic', goldFlat: 160 } },
  { id: 'ec_merc_bull', name: '异族征召：魔牛', rarity: 'rare', tag: '编队', description: '解锁「炼狱魔牛群」并获得 140 金币', effect: { unlockUnitId: 'demon_bull', goldFlat: 140 } },
  { id: 'ec_merc_dragon', name: '异族征召：圣龙', rarity: 'legendary', tag: '编队', description: '解锁「圣光巨龙」并获得 28 魂晶', effect: { unlockUnitId: 'holy_dragon', soulFlat: 28 } },
  { id: 'ec_merc_abyss', name: '异族征召：魔龙', rarity: 'legendary', tag: '编队', description: '解锁「深渊魔龙」并获得 28 魂晶', effect: { unlockUnitId: 'abyss_dragon', soulFlat: 28 } },
  { id: 'ec_merc_cav', name: '异族征召：重骑', rarity: 'rare', tag: '编队', description: '解锁「皇家重装骑兵」并获得 160 金币', effect: { unlockUnitId: 'royal_cavalry', goldFlat: 160 } },
  { id: 'ec_merc_walker', name: '异族征召：炮甲', rarity: 'epic', tag: '编队', description: '解锁「神机火炮甲」并获得 180 金币', effect: { unlockUnitId: 'imperial_walker', goldFlat: 180 } },
  { id: 'ec_merc_raptor', name: '异族征召：龙骑', rarity: 'epic', tag: '编队', description: '解锁「龙骑突袭营」并获得 160 金币', effect: { unlockUnitId: 'raptor_rider_unit', goldFlat: 160 } },
  { id: 'ec_merc_frost', name: '异族征召：冰龙', rarity: 'legendary', tag: '编队', description: '解锁「凛冬冰霜龙」并获得 28 魂晶', effect: { unlockUnitId: 'frost_wyrm', soulFlat: 28 } },
  { id: 'ec_merc_pegasus', name: '异族征召：天马', rarity: 'epic', tag: '编队', description: '解锁「天马圣枪骑」并获得 20 魂晶', effect: { unlockUnitId: 'pegasus_lancer', soulFlat: 20 } },
];
