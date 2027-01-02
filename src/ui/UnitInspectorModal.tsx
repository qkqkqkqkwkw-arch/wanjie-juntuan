import React from 'react';
import { BattleSnapshot } from '../core/types';
import { ARMOR_TYPE_LABELS, calcUpgradeCost, computeEffectiveUnitStats, DAMAGE_TYPE_LABELS } from '../core/formulas';
import { UNIT_MAP } from '../data/units';
import { TRAIT_MAP } from '../data/traits';
import { RUNE_RARITY_META } from '../data/runes';

interface UnitInspectorModalProps {
  defId: string | null;
  snap: BattleSnapshot;
  portrait?: string;
  onClose: () => void;
  onUpgrade: (defId: string) => void;
  onEquipRune: (defId: string, runeId: string) => void;
  onUnequipRune: (defId: string, runeId: string) => void;
}

const COMBAT_TAG_META: Record<string, { label: string; color: string }> = {
  anti_cav: { label: '🔱 反骑拒马：对骑兵伤害 +50% 并立即打断冲锋', color: '#38bdf8' },
  assassin: { label: '🗡 影杀切后：优先锁定后排弓法牧，伤害 +35%', color: '#fb7185' },
  anti_air: { label: '🎯 制空破甲：对空中单位 +40%，对重甲 +20%', color: '#4ade80' },
  artillery: { label: '💣 攻城重炮：对重甲/巨兽/敌堡伤害 +35%', color: '#facc15' },
};

export const UnitInspectorModal: React.FC<UnitInspectorModalProps> = ({
  defId,
  snap,
  portrait,
  onClose,
  onUpgrade,
  onEquipRune,
  onUnequipRune,
}) => {
  if (!defId) return null;
  const def = UNIT_MAP[defId];
  if (!def) return null;
  const star = snap.unitLevels[defId] ?? 1;
  const runes = snap.unitRunes[defId] ?? [];
  const eff = computeEffectiveUnitStats(def, star, runes, snap.mods);
  const cost = calcUpgradeCost(def, star);
  const canUpgrade = snap.gold >= cost.gold && snap.soul >= cost.soul;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
        <div className="row-card-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="inspector-portrait-box">
              {portrait ? (
                <img src={portrait} alt={def.name} className="unit-portrait" />
              ) : (
                <span style={{ fontSize: 28 }}>{def.iconEmoji}</span>
              )}
            </div>
            <div>
              <strong style={{ fontSize: 16, color: def.accentColor }}>
                {def.name} ★{star}
              </strong>
              <div style={{ fontSize: 11, color: '#cbd5e1', display: 'flex', flexWrap: 'wrap', gap: '0 4px' }}>
                <span>T{def.tier} · {DAMAGE_TYPE_LABELS[def.damageType]}伤 · {ARMOR_TYPE_LABELS[def.armorType]} · 每次召唤 {eff.squadCount} 名 · CD {def.cooldown}s</span>
                <span style={{ whiteSpace: 'nowrap', color: '#fde047', fontWeight: 600 }}>· 方阵战力 {eff.squadPower}</span>
              </div>
            </div>
          </div>
          <button className="btn-ghost" onClick={onClose}>关闭</button>
        </div>

        <div style={{ fontSize: 11.5, color: '#e2e8f0' }}>{def.summary}</div>
        {def.combatTag && COMBAT_TAG_META[def.combatTag] && (
          <div style={{ fontSize: 11, fontWeight: 700, color: COMBAT_TAG_META[def.combatTag].color, padding: '4px 8px', borderRadius: 6, background: 'rgba(15,23,42,0.75)', border: `1px solid ${COMBAT_TAG_META[def.combatTag].color}` }}>
            {COMBAT_TAG_META[def.combatTag].label}
          </div>
        )}

        <div className="stat-grid">
          <div className="stat-box"><div className="stat-val">{eff.stats.maxHp}</div><div className="stat-lbl">生命值 HP</div></div>
          <div className="stat-box"><div className="stat-val">{eff.stats.attack}</div><div className="stat-lbl">攻击力 ATK</div></div>
          <div className="stat-box"><div className="stat-val" style={{ color: '#fde047' }}>{eff.dps}</div><div className="stat-lbl">理论秒伤 DPS</div></div>
          <div className="stat-box"><div className="stat-val">{eff.stats.armor}</div><div className="stat-lbl">护甲 ({eff.ehpPhys} EHP)</div></div>
          <div className="stat-box"><div className="stat-val">{eff.stats.magicRes}</div><div className="stat-lbl">魔抗 ({eff.ehpMagic} EHP)</div></div>
          <div className="stat-box"><div className="stat-val">{eff.stats.attackSpeed}/s</div><div className="stat-lbl">攻速 / 暴击{Math.round(eff.stats.critChance * 100)}%</div></div>
          <div className="stat-box"><div className="stat-val">{eff.stats.range}m</div><div className="stat-lbl">射程</div></div>
          <div className="stat-box"><div className="stat-val">{eff.stats.moveSpeed}</div><div className="stat-lbl">移速</div></div>
          <div className="stat-box"><div className="stat-val">{eff.stats.mass}/{eff.stats.knockback}</div><div className="stat-lbl">质量/击退</div></div>
        </div>

        <button className="btn-gold" disabled={!canUpgrade} onClick={() => onUpgrade(defId)}>
          {`无限升星强化 → ★${star + 1}（🪙${cost.gold} 💎${cost.soul}）`}
        </button>

        <div className="section-label">语义词条与真实公式（{eff.traits.length}）</div>
        <div className="list-grid">
          {eff.traits.map((tid) => {
            const t = TRAIT_MAP[tid];
            return (
              <div className="row-card" key={tid} style={{ borderColor: t.color, background: t.bgColor }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <strong style={{ color: t.color, fontSize: 12 }}>【{t.name}】</strong>
                  <span style={{ fontSize: 10, color: '#e2e8f0', fontFamily: 'monospace' }}>{t.formulaText}</span>
                </div>
                <div style={{ fontSize: 11, color: '#f1f5f9' }}>{t.description}</div>
              </div>
            );
          })}
        </div>

        <div className="section-label">符文镶嵌槽（{runes.length}/2）</div>
        {runes.length === 0 ? (
          <div style={{ fontSize: 11, color: '#94a3b8' }}>尚未镶嵌符文，点下方战利品背包直接装上：</div>
        ) : (
          <div className="list-grid">
            {runes.map((r) => {
              const meta = RUNE_RARITY_META[r.rarity];
              return (
                <div className="row-card" key={r.id} style={{ borderColor: meta.border, background: meta.bg }}>
                  <div className="row-card-head">
                    <div>
                      <strong style={{ color: meta.color, fontSize: 12 }}>{r.name}</strong>
                      <div style={{ fontSize: 10.5, color: '#e2e8f0' }}>
                        血+{Math.round(r.hpPct * 100)}% 攻+{Math.round(r.atkPct * 100)}% 甲+{r.armorFlat}
                        {r.traitId ? ` · 附词条【${TRAIT_MAP[r.traitId].shortTag}】` : ''}
                        {r.extraTraitId ? `【${TRAIT_MAP[r.extraTraitId].shortTag}】` : ''}
                      </div>
                    </div>
                    <button className="btn-ghost" onClick={() => onUnequipRune(defId, r.id)}>卸下</button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="section-label">待镶嵌符文背包（{snap.runeInventory.length}）</div>
        {snap.runeInventory.length === 0 ? (
          <div style={{ fontSize: 11, color: '#64748b' }}>击杀敌兵与首领概率掉落更多符文。</div>
        ) : (
          <div className="list-grid">
            {snap.runeInventory.map((r) => {
              const meta = RUNE_RARITY_META[r.rarity];
              return (
                <div className="row-card" key={r.id} style={{ borderColor: meta.border, background: meta.bg }}>
                  <div className="row-card-head">
                    <div>
                      <strong style={{ color: meta.color, fontSize: 12 }}>[{meta.label}] {r.name}</strong>
                      <div style={{ fontSize: 10.5, color: '#e2e8f0' }}>
                        血+{Math.round(r.hpPct * 100)}% 攻+{Math.round(r.atkPct * 100)}% 甲+{r.armorFlat} 速+{Math.round(r.atkSpeedPct * 100)}%
                        {r.traitId ? ` · 【${TRAIT_MAP[r.traitId].shortTag}】` : ''}
                      </div>
                    </div>
                    <button className="btn-gold" onClick={() => onEquipRune(defId, r.id)}>镶嵌</button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
