import { RuneItem, RuneRarity, TraitId } from '../core/types';
import { TRAIT_LIST } from './traits';

export const RUNE_RARITY_META: Record<RuneRarity, { label: string; color: string; bg: string; border: string; weight: number }> = {
  common: { label: '凡品', color: '#e2e8f0', bg: 'rgba(148,163,184,0.16)', border: '#64748b', weight: 52 },
  rare: { label: '精良', color: '#60a5fa', bg: 'rgba(59,130,246,0.18)', border: '#3b82f6', weight: 28 },
  epic: { label: '史诗', color: '#c084fc', bg: 'rgba(168,85,247,0.2)', border: '#a855f7', weight: 14 },
  legendary: { label: '传说', color: '#fbbf24', bg: 'rgba(245,158,11,0.24)', border: '#f59e0b', weight: 6 },
};

const RUNE_PREFIX: Record<RuneRarity, string[]> = {
  common: ['铁铸', '青铜', '斥候', '坚实'],
  rare: ['霜纹', '赤焰', '战歌', '疾风'],
  epic: ['龙语', '星界', '霸主', '暗雷'],
  legendary: ['神谕', '灾厄', '永恒', '太古'],
};

const RUNE_SUFFIX: Record<string, string> = {
  iron_wall: '壁垒印',
  holy_shield: '圣盾印',
  behemoth_unstoppable: '霸体印',
  thorns: '荆棘印',
  trample_charge: '践踏印',
  armor_sunder: '破甲印',
  dragon_breath: '龙焰印',
  multishot: '散射印',
  execute: '处决印',
  blood_frenzy: '嗜血印',
  holy_heal: '愈合印',
  undying_will: '不屈印',
  death_split: '亡语印',
  commander_aura: '统帅印',
  treasure_hunter: '寻宝印',
  frost_slow: '冰霜印',
  chain_lightning: '雷链印',
  airborne: '御风印',
  siege_breaker: '破城印',
  mana_siphon: '汲魂印',
};

const NON_AIR_RUNE_TRAITS: TraitId[] = TRAIT_LIST.map((t) => t.id).filter((id) => id !== 'airborne');

let runeSeq = 1;

export function rollRune(forcedRarity?: RuneRarity, rng: () => number = Math.random): RuneItem {
  let rarity: RuneRarity = forcedRarity ?? 'common';
  if (!forcedRarity) {
    const r = rng() * 100;
    if (r < 6) rarity = 'legendary';
    else if (r < 20) rarity = 'epic';
    else if (r < 48) rarity = 'rare';
    else rarity = 'common';
  }

  const mult = rarity === 'legendary' ? 2.4 : rarity === 'epic' ? 1.75 : rarity === 'rare' ? 1.3 : 1.0;
  const pickTrait = () => NON_AIR_RUNE_TRAITS[Math.floor(rng() * NON_AIR_RUNE_TRAITS.length)];
  const traitId = rarity === 'common' && rng() < 0.4 ? undefined : pickTrait();
  let extraTraitId: TraitId | undefined;
  if (rarity === 'legendary') {
    const candidate = pickTrait();
    if (candidate !== traitId) extraTraitId = candidate;
  }

  const prefList = RUNE_PREFIX[rarity];
  const prefix = prefList[Math.floor(rng() * prefList.length)];
  const suffix = traitId ? (RUNE_SUFFIX[traitId] ?? '战魂印') : '精钢印';

  return {
    id: `rune_${Date.now().toString(36)}_${runeSeq++}_${Math.floor(rng() * 999)}`,
    name: `${prefix}·${suffix}`,
    rarity,
    hpPct: Number(((0.06 + rng() * 0.08) * mult).toFixed(2)),
    atkPct: Number(((0.05 + rng() * 0.08) * mult).toFixed(2)),
    armorFlat: Math.round((4 + rng() * 7) * mult),
    magicResFlat: Math.round((3 + rng() * 6) * mult),
    atkSpeedPct: rarity === 'common' ? 0 : Number(((0.04 + rng() * 0.06) * (mult * 0.7)).toFixed(2)),
    critChanceFlat: rarity === 'epic' || rarity === 'legendary' ? Number(((0.04 + rng() * 0.05) * (rarity === 'legendary' ? 1.4 : 1)).toFixed(2)) : 0,
    traitId,
    extraTraitId,
    createdAt: Date.now(),
  };
}
