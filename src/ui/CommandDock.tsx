import React, { useState } from 'react';
import { BattleSnapshot } from '../core/types';
import { ARMOR_TYPE_LABELS, calcUpgradeCost, computeEffectiveUnitStats, COUNTER_MATRIX, DAMAGE_TYPE_LABELS } from '../core/formulas';
import { UNIT_LIST, UNIT_MAP } from '../data/units';
import { TRAIT_LIST, TRAIT_MAP } from '../data/traits';
import { FUSION_RECIPES } from '../data/fusions';
import { RACE_MAP } from '../data/races';

type DockTab = 'summon' | 'upgrade' | 'fusion' | 'codex';

interface CommandDockProps {
  snap: BattleSnapshot;
  portraits?: Record<string, string>;
  onSummon: (defId: string) => void;
  onCardBlocked?: (reason: string) => void;
  onMerge: (defId: string) => void;
  onUpgrade: (defId: string) => void;
  onFuse: (recipeId: string) => void;
  onInspect: (defId: string) => void;
  onSwapLoadout: (slotIndex: number, unitId: string) => void;
}

export const CommandDock: React.FC<CommandDockProps> = ({
  snap,
  portraits,
  onSummon,
  onCardBlocked,
  onMerge,
  onUpgrade,
  onFuse,
  onInspect,
  onSwapLoadout,
}) => {
  const [tab, setTab] = useState<DockTab>('summon');
  const [codexSub, setCodexSub] = useState<'units' | 'traits' | 'matrix'>('units');
  const [swapSlotIdx, setSwapSlotIdx] = useState<number>(7);

  const anyMergeable = Object.values(snap.mergeableByDef).some(Boolean);
  const readyFusionCount = FUSION_RECIPES.filter((r) => {
    const aliveA = snap.aliveByDef[r.ingredientA] ?? 0;
    const aliveB = snap.aliveByDef[r.ingredientB] ?? 0;
    const okA = aliveA >= r.minLiveEach || (snap.unitLevels[r.ingredientA] ?? 1) >= r.minStarEach;
    const okB = aliveB >= r.minLiveEach || (snap.unitLevels[r.ingredientB] ?? 1) >= r.minStarEach;
    return okA && okB && snap.gold >= r.costGold && snap.soul >= r.costSoul && snap.cores >= r.costCore;
  }).length;

  const isUnlocked = (id: string) => {
    const def = UNIT_MAP[id];
    if (!def) return false;
    if (def.isMythic) return snap.unlockedMythics.includes(id);
    if (snap.unlockedMercenaries.includes(id)) return true;
    return snap.era >= Math.min(def.tier, 4);
  };

  const reservePool = Array.from(
    new Set([
      ...(snap.faction === 'mixed' ? (RACE_MAP.mixed.reserveUnits ?? []) : []),
      ...snap.unlockedMercenaries,
      ...snap.unlockedMythics,
    ]),
  ).filter((uid) => !snap.loadout.includes(uid) && Boolean(UNIT_MAP[uid]));

  return (
    <section className={`command-dock ${tab !== 'summon' ? 'drawer-open' : ''}`}>
      <div className="dock-tabs">
        <button className={`dock-tab ${tab === 'summon' ? 'active' : ''}`} onClick={() => setTab('summon')}>
          出兵 {anyMergeable && <span className="tab-dot" />}
        </button>
        <button
          className={`dock-tab ${tab === 'upgrade' ? 'active' : ''}`}
          onClick={() => setTab(tab === 'upgrade' ? 'summon' : 'upgrade')}
        >
          强化·词条 {snap.runeInventory.length > 0 && <span className="tab-dot" />}
          {tab === 'upgrade' && <span style={{ fontSize: 10, opacity: 0.78 }}>✕</span>}
        </button>
        <button
          className={`dock-tab ${tab === 'fusion' ? 'active' : ''}`}
          onClick={() => setTab(tab === 'fusion' ? 'summon' : 'fusion')}
        >
          神话合成 {readyFusionCount > 0 && <span style={{ fontSize: 10 }}>({readyFusionCount})</span>}
          {tab === 'fusion' && <span style={{ fontSize: 10, opacity: 0.78 }}>✕</span>}
        </button>
        <button
          className={`dock-tab ${tab === 'codex' ? 'active' : ''}`}
          onClick={() => setTab(tab === 'codex' ? 'summon' : 'codex')}
        >
          图鉴·克制 {tab === 'codex' && <span style={{ fontSize: 10, opacity: 0.78 }}>✕</span>}
        </button>
      </div>

      <div className="dock-body">
        {tab === 'summon' && (
          <div
            className="summon-grid"
            data-count={snap.loadout.length}
            style={{ '--dock-cols': Math.max(6, snap.loadout.length) } as React.CSSProperties}
          >
            {snap.loadout.map((id) => {
              const def = UNIT_MAP[id];
              if (!def) return null;
              const unlocked = isUnlocked(id);
              const cd = snap.unitCooldowns[id] ?? 0;
              const cdPct = unlocked && def.cooldown > 0 ? Math.min(100, (cd / def.cooldown) * 100) : 0;
              const canAfford = snap.gold >= def.costGold && snap.soul >= def.costSoul;
              const star = snap.unitLevels[id] ?? 1;
              const alive = snap.aliveByDef[id] ?? 0;
              const canMerge = Boolean(snap.mergeableByDef[id]);

              return (
                <div
                  key={id}
                  data-faction={def.faction}
                  className={`unit-card ${def.isMythic ? 'mythic' : ''} ${unlocked ? (canAfford && cd <= 0 ? 'ready' : 'cant-afford') : 'locked'}`}
                  onClick={() => {
                    if (!unlocked) {
                      const reqEra = Math.min(def.tier, 4);
                      const msg = def.isMythic
                        ? `${def.shortName} 为神话兵种：请先切到「神话合成」锻造解锁`
                        : `${def.shortName} 需 T${reqEra} 解锁：点顶栏中央「⬆ 升本」花战功或金币立即解锁`;
                      onCardBlocked?.(msg);
                      return;
                    }
                    if (cd > 0) {
                      onCardBlocked?.(`${def.shortName} 冷却中（剩余 ${Math.ceil(cd)} 秒）`);
                      return;
                    }
                    if (snap.gold < def.costGold) {
                      onCardBlocked?.(`金币不足：召唤 ${def.shortName} 需 🪙${def.costGold}（当前 ${snap.gold}）`);
                      return;
                    }
                    if (snap.soul < def.costSoul) {
                      onCardBlocked?.(`魂晶不足：召唤 ${def.shortName} 需 💎${def.costSoul}（当前 ${snap.soul}）`);
                      return;
                    }
                    onSummon(id);
                  }}
                  role="button"
                >
                  <button
                    className="unit-info-trigger"
                    onClick={(e) => { e.stopPropagation(); onInspect(id); }}
                    title="查看真实参数与词条"
                  >
                    i
                  </button>
                  {canMerge && (
                    <button
                      className="merge-btn"
                      onClick={(e) => { e.stopPropagation(); onMerge(id); }}
                    >
                      合体★
                    </button>
                  )}
                  <div className="unit-top-meta">
                    <span style={{ marginLeft: 18 }}>★{star}</span>
                    {!canMerge && <span style={{ color: '#cbd5e1' }}>场{alive}</span>}
                  </div>
                  <div className="unit-medallion">
                    {portraits?.[id] ? (
                      <img src={portraits[id]} alt={def.shortName} className="unit-portrait" />
                    ) : (
                      <span className="unit-emoji">{def.iconEmoji}</span>
                    )}
                  </div>
                  <div className="unit-name">{def.shortName}</div>
                  <div className="unit-costs">
                    {!unlocked ? (
                      <span className="unit-lock-tag">🔒T{Math.min(def.tier, 4)}</span>
                    ) : (
                      <>
                        <span className="g">{def.costGold}</span>
                        {def.costSoul > 0 && <span className="s">/{def.costSoul}魂</span>}
                      </>
                    )}
                  </div>
                  {cdPct > 0 && <div className="unit-cd-mask" style={{ height: `${cdPct}%` }} />}
                </div>
              );
            })}
          </div>
        )}

        {tab === 'upgrade' && (
          <div className="list-grid cols-2">
            {snap.loadout.map((id) => {
              const def = UNIT_MAP[id];
              if (!def) return null;
              const star = snap.unitLevels[id] ?? 1;
              const runes = snap.unitRunes[id] ?? [];
              const eff = computeEffectiveUnitStats(def, star, runes, snap.mods);
              const cost = calcUpgradeCost(def, star);
              return (
                <div className="row-card" key={id}>
                  <div className="row-card-head">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {portraits?.[id] && (
                        <img src={portraits[id]} alt={def.shortName} className="row-portrait" />
                      )}
                      <div>
                        <strong style={{ fontSize: 12.5, color: def.accentColor }}>{def.name} ★{star}</strong>
                        <div style={{ fontSize: 10.5, color: '#cbd5e1' }}>
                          血 {eff.stats.maxHp} · 攻 {eff.stats.attack} · DPS {eff.dps} · 甲 {eff.stats.armor} · 符文 {runes.length}/2
                        </div>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 5 }}>
                      <button className="btn-ghost" onClick={() => onInspect(id)}>词条/符文</button>
                      <button
                        className="btn-gold"
                        disabled={snap.gold < cost.gold || snap.soul < cost.soul}
                        onClick={() => onUpgrade(id)}
                      >
                        升星 {cost.gold}
                      </button>
                    </div>
                  </div>
                  <div className="trait-row">
                    {eff.traits.slice(0, 4).map((tid) => {
                      const t = TRAIT_MAP[tid];
                      return (
                        <span key={tid} className="trait-pill" style={{ color: t.color, background: t.bgColor }}>
                          {t.shortTag}
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {reservePool.length > 0 && (
              <div className="row-card">
                <div className="row-card-head">
                  <strong style={{ fontSize: 12, color: '#fde68a' }}>自由换将 / 雇佣与神话替补</strong>
                  <span style={{ fontSize: 10, color: '#cbd5e1' }}>替换槽 #{swapSlotIdx + 1}</span>
                </div>
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {snap.loadout.map((uid, idx) => (
                    <button
                      key={`${uid}-${idx}`}
                      className={`hud-chip ${swapSlotIdx === idx ? 'active' : ''}`}
                      onClick={() => setSwapSlotIdx(idx)}
                    >
                      {idx + 1}:{UNIT_MAP[uid]?.shortName ?? uid}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  {reservePool.map((uid) => {
                    const d = UNIT_MAP[uid];
                    if (!d) return null;
                    return (
                      <button
                        key={uid}
                        className="btn-ghost"
                        style={{ minHeight: 26, fontSize: 10.5, padding: '2px 7px', borderColor: d.isMythic ? '#f59e0b' : undefined }}
                        onClick={() => onSwapLoadout(swapSlotIdx, uid)}
                      >
                        {d.iconEmoji} {d.shortName}{d.isMythic ? '(神话)' : ''}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'fusion' && (
          <div className="list-grid cols-2">
            {FUSION_RECIPES.map((r) => {
              const res = UNIT_MAP[r.resultUnitId];
              const a = UNIT_MAP[r.ingredientA];
              const b = UNIT_MAP[r.ingredientB];
              const unlockedMythic = snap.unlockedMythics.includes(r.resultUnitId);
              const inDock = snap.loadout.includes(r.resultUnitId);
              const mythicCd = snap.unitCooldowns[r.resultUnitId] ?? 0;
              const canSummonMythic = unlockedMythic && mythicCd <= 0 && res && snap.gold >= res.costGold && snap.soul >= res.costSoul;
              const okA = (snap.aliveByDef[r.ingredientA] ?? 0) >= r.minLiveEach || (snap.unitLevels[r.ingredientA] ?? 1) >= r.minStarEach;
              const okB = (snap.aliveByDef[r.ingredientB] ?? 0) >= r.minLiveEach || (snap.unitLevels[r.ingredientB] ?? 1) >= r.minStarEach;
              const canPay = snap.gold >= r.costGold && snap.soul >= r.costSoul && snap.cores >= r.costCore;
              const canFuse = okA && okB && canPay;
              return (
                <div className={`row-card ${canFuse || canSummonMythic ? 'highlight' : ''}`} key={r.id}>
                  <div className="row-card-head">
                    <div>
                      <strong style={{ fontSize: 13, color: res?.accentColor ?? '#fde047' }}>
                        {res?.iconEmoji} {r.name} {unlockedMythic && <span style={{ fontSize: 10, color: '#4ade80' }}>[已解锁]</span>}
                      </strong>
                      <div style={{ fontSize: 10.5, color: '#cbd5e1' }}>
                        <span style={{ color: okA ? '#4ade80' : '#fca5a5' }}>{a?.shortName}(场{snap.aliveByDef[r.ingredientA] ?? 0}/★{snap.unitLevels[r.ingredientA] ?? 1})</span>
                        {' + '}
                        <span style={{ color: okB ? '#4ade80' : '#fca5a5' }}>{b?.shortName}(场{snap.aliveByDef[r.ingredientB] ?? 0}/★{snap.unitLevels[r.ingredientB] ?? 1})</span>
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      {unlockedMythic && res && (
                        <>
                          <button className="btn-gold" disabled={!canSummonMythic} onClick={() => onSummon(r.resultUnitId)}>
                            {mythicCd > 0 ? `冷却${Math.ceil(mythicCd)}s` : `出战 🪙${res.costGold}/💎${res.costSoul}`}
                          </button>
                          {!inDock && (
                            <button
                              className="btn-ghost"
                              onClick={() => onSwapLoadout(snap.loadout.length < 8 ? snap.loadout.length : 7, r.resultUnitId)}
                            >
                              放进出兵栏
                            </button>
                          )}
                        </>
                      )}
                      {!unlockedMythic && (
                        <button className="btn-gold" disabled={!canFuse} onClick={() => onFuse(r.id)}>
                          锻造 🪙{r.costGold}/💎{r.costSoul}/🔥{r.costCore}
                        </button>
                      )}
                    </div>
                  </div>
                  <div style={{ fontSize: 10.5, color: '#94a3b8' }}>{r.description}</div>
                  {res && (
                    <div className="trait-row">
                      {res.traits.map((tid) => {
                        const t = TRAIT_MAP[tid];
                        return (
                          <span key={tid} className="trait-pill" style={{ color: t.color, background: t.bgColor }}>
                            {t.shortTag}
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {tab === 'codex' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', gap: 6 }}>
              <button className={`hud-chip ${codexSub === 'units' ? 'active' : ''}`} onClick={() => setCodexSub('units')}>
                全部 24 兵种
              </button>
              <button className={`hud-chip ${codexSub === 'traits' ? 'active' : ''}`} onClick={() => setCodexSub('traits')}>
                20 语义词条
              </button>
              <button className={`hud-chip ${codexSub === 'matrix' ? 'active' : ''}`} onClick={() => setCodexSub('matrix')}>
                克制矩阵
              </button>
            </div>

            {codexSub === 'units' && (
              <div className="list-grid cols-2">
                {UNIT_LIST.map((u) => (
                  <button
                    key={u.id}
                    className="row-card"
                    style={{ textAlign: 'left' }}
                    onClick={() => onInspect(u.id)}
                  >
                    <div className="row-card-head">
                      <strong style={{ color: u.accentColor, fontSize: 12 }}>
                        {u.iconEmoji} {u.name} <span style={{ color: '#94a3b8', fontSize: 10 }}>T{u.tier}</span>
                      </strong>
                      <span style={{ fontSize: 10, color: '#fde68a' }}>
                        {DAMAGE_TYPE_LABELS[u.damageType]} / {ARMOR_TYPE_LABELS[u.armorType]}
                      </span>
                    </div>
                    <div style={{ fontSize: 10.5, color: '#cbd5e1' }}>
                      HP {u.stats.maxHp} · ATK {u.stats.attack} · 射程 {u.stats.range}m · 甲 {u.stats.armor} / 抗 {u.stats.magicRes}
                    </div>
                  </button>
                ))}
              </div>
            )}

            {codexSub === 'traits' && (
              <div className="list-grid cols-2">
                {TRAIT_LIST.map((t) => (
                  <div className="row-card" key={t.id} style={{ borderColor: t.color, background: t.bgColor }}>
                    <div className="row-card-head">
                      <strong style={{ color: t.color, fontSize: 12 }}>【{t.name}】</strong>
                      <span style={{ fontSize: 9.5, color: '#e2e8f0', fontFamily: 'monospace' }}>{t.formulaText}</span>
                    </div>
                    <div style={{ fontSize: 10.5, color: '#f1f5f9' }}>{t.description}</div>
                  </div>
                ))}
              </div>
            )}

            {codexSub === 'matrix' && (
              <div className="row-card">
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11, textAlign: 'center' }}>
                  <thead>
                    <tr style={{ color: '#fde68a' }}>
                      <th>伤害\护甲</th>
                      <th>轻甲</th>
                      <th>重甲</th>
                      <th>巨兽</th>
                      <th>魔甲</th>
                      <th>建筑</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(['physical', 'magic', 'siege', 'true'] as const).map((dt) => (
                      <tr key={dt} style={{ borderTop: '1px solid rgba(148,163,184,0.2)' }}>
                        <td style={{ fontWeight: 800, padding: '4px 0' }}>{DAMAGE_TYPE_LABELS[dt]}</td>
                        {(['light', 'heavy', 'behemoth', 'magic', 'building'] as const).map((at) => {
                          const v = COUNTER_MATRIX[dt][at];
                          const col = v >= 1.25 ? '#4ade80' : v <= 0.85 ? '#f87171' : '#e2e8f0';
                          return <td key={at} style={{ color: col, fontWeight: 700 }}>{v.toFixed(2)}×</td>;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div style={{ fontSize: 10, color: '#94a3b8', marginTop: 4 }}>
                  减伤公式：物理 = 100 / (100 + 护甲 - 破甲)；魔法 = 100 / (100 + 魔抗)；真实伤害无视防御。
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
