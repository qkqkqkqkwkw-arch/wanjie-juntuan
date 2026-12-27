import { EraChoiceCard, RaceDefinition } from '../core/types';

export const RACE_LIST: RaceDefinition[] = [
  {
    id: 'mixed',
    name: '万界混编',
    subtitle: '全族主力 · 自由搭配',
    color: '#f59e0b',
    badge: '推荐',
    description: '开局开放人族/兽潮/深渊三大阵营精选主力，并可自由切换 8 个上阵出兵槽，最适合玩转跨阶神话合成。',
    passiveSummary: '初始金币 +60 / 融合核 +1 / 自由编队',
    starterUnits: [
      'iron_infantry',
      'longbow_ranger',
      'paladin',
      'royal_cavalry',
      'demon_bull',
      'necromancer',
      'holy_dragon',
      'abyss_dragon',
    ],
    reserveUnits: [
      'berserker_orc',
      'war_bull',
      'wolf_rider',
      'armored_triceratops',
      'ancient_behemoth',
      'skeleton_guard',
      'skeleton_archer',
      'abyss_spider',
      'hell_knight',
      'archmage',
    ],
    talents: [
      { id: 'mx_gold', faction: 'human', name: '军费筹措', description: '开局金币 +45 / 级', maxRank: 4, costEssence: 30, bonusPerRank: { startGold: 45 } },
      { id: 'mx_drop', faction: 'beast', name: '万界寻宝', description: '战利品掉落率 +12% / 级', maxRank: 4, costEssence: 35, bonusPerRank: { dropRatePct: 0.12 } },
      { id: 'mx_xp', faction: 'abyss', name: '军功洞察', description: '战功 XP 获取 +12% / 级', maxRank: 4, costEssence: 35, bonusPerRank: { xpGainPct: 0.12 } },
    ],
  },
  {
    id: 'human',
    name: '圣辉帝国',
    subtitle: '铁甲圣盾 · 光环愈合',
    color: '#3b82f6',
    badge: '稳健',
    description: '重甲盾墙搭配圣骑士治疗与大法师冰雷控场，后期圣光巨龙统治苍穹。',
    passiveSummary: '全体护甲 +10 / 主堡生命 +15%',
    starterUnits: [
      'iron_infantry',
      'longbow_ranger',
      'paladin',
      'royal_cavalry',
      'archmage',
      'holy_dragon',
    ],
    talents: [
      { id: 'hu_hp', faction: 'human', name: '圣盾祈祷', description: '全军生命 +8% / 级', maxRank: 5, costEssence: 25, bonusPerRank: { hpPct: 0.08 } },
      { id: 'hu_armor', faction: 'human', name: '精钢重铠', description: '全军护甲 +6 / 级', maxRank: 5, costEssence: 25, bonusPerRank: { armorFlat: 6 } },
      { id: 'hu_gold', faction: 'human', name: '帝国税赋', description: '金币收益 +10% / 级', maxRank: 5, costEssence: 30, bonusPerRank: { goldGainPct: 0.1 } },
      { id: 'hu_castle', faction: 'human', name: '圣辉壁垒', description: '主堡血量 +12% / 级', maxRank: 4, costEssence: 30, bonusPerRank: { castleHpPct: 0.12 } },
      { id: 'hu_cd', faction: 'human', name: '操典演练', description: '出兵冷却 -6% / 级', maxRank: 4, costEssence: 40, bonusPerRank: { cooldownPct: 0.06 } },
      { id: 'hu_start', faction: 'human', name: '皇家军需', description: '开局金币 +40 / 级', maxRank: 4, costEssence: 35, bonusPerRank: { startGold: 40 } },
    ],
  },
  {
    id: 'beast',
    name: '荒原兽潮',
    subtitle: '冲锋狂暴 · 巨兽破城',
    color: '#ef4444',
    badge: '猛攻',
    description: '高爆发狂战斧手与高速狼骑突击，中后期炼狱魔牛、三角巨兽与太古比蒙碾碎防线。',
    passiveSummary: '全军攻击 +10% / 暴击率 +5%',
    starterUnits: [
      'berserker_orc',
      'war_bull',
      'wolf_rider',
      'demon_bull',
      'armored_triceratops',
      'ancient_behemoth',
    ],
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
    subtitle: '亡语爆兵 · 雷焰双绝',
    color: '#a855f7',
    badge: '奇诡',
    description: '骸骨亡语无限铺场，毒蛛与死灵法收割魂晶，后期炼狱死骑与深渊魔龙焚毁主堡。',
    passiveSummary: '魂晶收益 +25% / 掉落率 +18%',
    starterUnits: [
      'skeleton_guard',
      'skeleton_archer',
      'abyss_spider',
      'necromancer',
      'hell_knight',
      'abyss_dragon',
    ],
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
  { id: 'ec_atk', name: '锋刃淬炼', rarity: 'rare', tag: '攻击', description: '本局全军攻击力 +16%', effect: { atkPct: 0.16 } },
  { id: 'ec_hp', name: '坚韧军纪', rarity: 'rare', tag: '生命', description: '本局全军最大生命 +18%，并修复主堡 15%', effect: { hpPct: 0.18, castleHealPct: 0.15 } },
  { id: 'ec_as', name: '疾风战号', rarity: 'epic', tag: '攻速', description: '本局全军攻击速度 +16%，出兵冷却 -8%', effect: { atkSpeedPct: 0.16, cooldownPct: 0.08 } },
  { id: 'ec_armor', name: '符文重铠', rarity: 'common', tag: '防御', description: '本局全军护甲 +14', effect: { armorFlat: 14 } },
  { id: 'ec_squad', name: '征兵扩编', rarity: 'legendary', tag: '爆兵', description: '所有 T1–T2 常规兵种每次召唤数量 +1！', effect: { squadBonus: 1 } },
  { id: 'ec_loot', name: '战利狂潮', rarity: 'epic', tag: '打宝', description: '掉落率 +45%，立刻获得 140 金币与 1 枚融合核', effect: { dropRatePct: 0.45, goldFlat: 140, coreFlat: 1 } },
  { id: 'ec_core', name: '熔火神核', rarity: 'legendary', tag: '合成', description: '立刻获得 2 枚融合核与 35 魂晶，加速神话锻造', effect: { coreFlat: 2, soulFlat: 35 } },
  { id: 'ec_rune', name: '遗迹秘匣', rarity: 'epic', tag: '符文', description: '立刻获赠 1 枚史诗品质词条符文 + 100 金币', effect: { grantRuneRarity: 'epic', goldFlat: 100 } },
  { id: 'ec_merc_bull', name: '异族契约：魔牛', rarity: 'rare', tag: '雇佣', description: '解锁「炼狱魔牛重装」加入本局出兵栏 + 1 融合核', effect: { unlockUnitId: 'demon_bull', coreFlat: 1 } },
  { id: 'ec_merc_dragon', name: '异族契约：圣龙', rarity: 'legendary', tag: '雇佣', description: '解锁「圣光巨龙」加入本局出兵栏 + 25 魂晶', effect: { unlockUnitId: 'holy_dragon', soulFlat: 25 } },
  { id: 'ec_merc_abyss', name: '异族契约：魔龙', rarity: 'legendary', tag: '雇佣', description: '解锁「深渊魔龙」加入本局出兵栏 + 25 魂晶', effect: { unlockUnitId: 'abyss_dragon', soulFlat: 25 } },
  { id: 'ec_merc_cav', name: '异族契约：重骑', rarity: 'rare', tag: '雇佣', description: '解锁「皇家白马重骑」加入本局出兵栏 + 120 金币', effect: { unlockUnitId: 'royal_cavalry', goldFlat: 120 } },
];
