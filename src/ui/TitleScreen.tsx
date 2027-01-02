import React, { useState } from 'react';
import { BattleTheme, FactionId, OrientationMode, PersistentSave, QualityTier } from '../core/types';
import { ALL_TALENTS, RACE_LIST, RACE_MAP } from '../data/races';
import { UNIT_LIST, UNIT_MAP } from '../data/units';
import { STAGE_LIST } from '../data/stages';

const ORIENT_LABELS: Record<OrientationMode, string> = {
  auto: '自动',
  landscape: '锁横屏',
  portrait: '锁竖屏',
};

type DeckFilter = 'all' | 'human' | 'beast' | 'abyss' | 'mythic';

const DECK_PRESETS: Array<{ id: string; name: string; desc: string; deck: string[] }> = [
  {
    id: 'balanced',
    name: '均衡推进',
    desc: '盾枪防线+重弩+重骑+火炮+古龙',
    deck: ['iron_infantry', 'pike_phalanx', 'heavy_crossbow', 'battle_cleric', 'royal_cavalry', 'horned_mammoth', 'imperial_walker', 'glacial_chronodragon'],
  },
  {
    id: 'anti_cav',
    name: '反骑铁阵',
    desc: '长枪/血镰双反骑+重锤破城+牧师圣盾',
    deck: ['pike_phalanx', 'blood_reaper', 'heavy_crossbow', 'siege_hammer', 'battle_cleric', 'horned_mammoth', 'golden_colossus', 'mammoth_warlord'],
  },
  {
    id: 'blitz_air',
    name: '闪击空天',
    desc: '刺客龙骑切后+天马雷蜂魔蝠+炽天使',
    deck: ['shadow_assassin', 'raptor_pack', 'javelin_hunter', 'raptor_rider_unit', 'dread_gargoyle', 'pegasus_lancer', 'thunder_wasp', 'seraph_valkyrie'],
  },
];

interface TitleScreenProps {
  save: PersistentSave;
  portraits?: Record<string, string>;
  selectedFaction: FactionId;
  selectedStage: number;
  loadingProgress: number;
  modelsReady: boolean;
  orientationMode: OrientationMode;
  battleTheme: BattleTheme;
  forceRotate: boolean;
  onSelectFaction: (f: FactionId) => void;
  onSelectStage: (id: number) => void;
  onUpdateCustomDeck: (faction: FactionId, deck: string[]) => void;
  onBuyTalent: (talentId: string) => void;
  onSetQuality: (q: QualityTier) => void;
  onToggleBattleTheme: () => void;
  onCycleOrientation: () => void;
  onExportSave: () => string;
  onImportSave: (code: string) => boolean;
  onOpenGuide: () => void;
  onStart: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  save,
  portraits,
  selectedFaction,
  selectedStage,
  loadingProgress,
  modelsReady,
  orientationMode,
  battleTheme,
  forceRotate,
  onSelectFaction,
  onSelectStage,
  onUpdateCustomDeck,
  onBuyTalent,
  onSetQuality,
  onToggleBattleTheme,
  onCycleOrientation,
  onExportSave,
  onImportSave,
  onOpenGuide,
  onStart,
}) => {
  const [showTalents, setShowTalents] = useState(false);
  const [showDeck, setShowDeck] = useState(false);
  const [deckSlotIdx, setDeckSlotIdx] = useState(0);
  const [deckFilter, setDeckFilter] = useState<DeckFilter>('all');
  const [showSaveIo, setShowSaveIo] = useState(false);
  const [saveCode, setSaveCode] = useState('');
  const [ioMsg, setIoMsg] = useState('');

  const qLabel = save.quality === 'low' ? '流畅' : save.quality === 'medium' ? '高清' : '2K+ 超清';
  const themeLabel = battleTheme === 'scifi' ? '星穹科幻' : '史诗冷兵器';
  const race = RACE_MAP[selectedFaction] ?? RACE_MAP.mixed;
  const savedDeck = save.customDecks?.[selectedFaction];
  const activeDeck = savedDeck && savedDeck.length === 8 && savedDeck.every((id) => Boolean(UNIT_MAP[id]))
    ? savedDeck
    : race.starterUnits;

  const filteredDeckUnits = UNIT_LIST.filter((u) => deckFilter === 'all' || u.faction === deckFilter);

  const assignDeckUnit = (unitId: string) => {
    const next = [...activeDeck];
    const existing = next.indexOf(unitId);
    if (existing !== -1 && existing !== deckSlotIdx) {
      const prev = next[deckSlotIdx];
      next[deckSlotIdx] = unitId;
      next[existing] = prev;
    } else {
      next[deckSlotIdx] = unitId;
    }
    onUpdateCustomDeck(selectedFaction, next);
  };

  return (
    <div
      className="title-screen"
      data-orient={orientationMode}
      data-rotate={forceRotate ? 'cw90' : 'none'}
    >
      <div className="title-hero">
        <div className="title-kicker">45° 史诗大战场 · 400人同屏 · 48兵种自由军团</div>
        <h1 className="title-main">万界军团：纪元对推</h1>
        <p className="title-sub">144×44m 宽阔战场 · 中军战旗争夺 · 三路克制冲锋 · 双主题自由切换</p>
      </div>

      <div className="section-label">
        <span>1. 选择开局种族</span>
        <span style={{ color: '#fde047' }}>✨ 精粹：{save.essence}</span>
      </div>
      <div className="race-grid">
        {RACE_LIST.map((r) => (
          <button
            key={r.id}
            className={`race-card ${selectedFaction === r.id ? 'selected' : ''}`}
            onClick={() => onSelectFaction(r.id)}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ color: r.color, fontSize: 13 }}>{r.name}</strong>
              <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 4, background: 'rgba(56,189,248,0.18)', color: '#bae6fd' }}>
                {r.badge}
              </span>
            </div>
            <div style={{ fontSize: 10.5, color: '#e2e8f0', fontWeight: 700 }}>{r.subtitle}</div>
            <div className="race-passive" style={{ fontSize: 10, color: '#cbd5e1', lineHeight: 1.3 }}>{r.passiveSummary}</div>
          </button>
        ))}
      </div>

      <div className="section-label">
        <span>2. 选择战局模式</span>
        <span style={{ color: '#bae6fd', fontWeight: 600 }}>最高无尽：第 {save.endlessBestWave} 波</span>
      </div>
      <div className="stage-strip">
        {STAGE_LIST.map((st) => {
          const perk = st.isEndless || st.id >= 5 ? '开局T3' : st.id === 4 ? 'T2+金' : st.id === 3 ? '开局T2' : st.id === 2 ? '+120金' : '';
          const bestRank = save.bestRanks?.[st.id];
          return (
            <button
              key={st.id}
              className={`stage-btn ${selectedStage === st.id ? 'selected' : ''}`}
              onClick={() => onSelectStage(st.id)}
              style={{ position: 'relative' }}
            >
              {bestRank && (
                <span style={{ position: 'absolute', top: 3, right: 4, fontSize: 9, fontWeight: 900, color: bestRank === 'SSS' ? '#fde047' : bestRank === 'SS' ? '#fb923c' : '#38bdf8' }}>
                  {bestRank}
                </span>
              )}
              <strong style={{ fontSize: 11.5, color: st.isEndless ? '#e879f9' : '#f8fafc' }}>{st.name}</strong>
              <span style={{ fontSize: 9.5, color: '#cbd5e1' }}>{st.difficulty}</span>
              {perk && <span className="stage-perk">{perk}</span>}
            </button>
          );
        })}
      </div>

      <button className="start-cta" onClick={onStart}>
        {modelsReady ? '立即出征开战' : `加载巨兽/机甲兵模中 (${Math.round(loadingProgress * 100)}%) · 点此直接开战`}
      </button>

      <div className="title-tools-row">
        <button
          className="btn-ghost"
          style={{ borderColor: '#f59e0b', color: '#fde68a', background: 'rgba(120, 53, 15, 0.42)' }}
          onClick={() => setShowDeck(true)}
        >
          ⚔ 战前编队 ({UNIT_LIST.length}兵种)
        </button>
        <button
          className="btn-ghost"
          style={{ borderColor: '#38bdf8', color: '#bae6fd', background: 'rgba(12, 74, 110, 0.45)' }}
          onClick={onOpenGuide}
        >
          玩法说明
        </button>
        <button
          className={`btn-ghost ${battleTheme === 'scifi' ? 'active-chip' : ''}`}
          style={battleTheme === 'epic' ? { borderColor: '#f59e0b', color: '#fde68a' } : undefined}
          onClick={onToggleBattleTheme}
        >
          战场：{themeLabel}
        </button>
        <button className="btn-ghost" onClick={() => setShowTalents(true)}>
          天赋 ({ALL_TALENTS.length} · 精粹{save.essence})
        </button>
        <button
          className="btn-ghost"
          onClick={() => onSetQuality(save.quality === 'low' ? 'medium' : save.quality === 'medium' ? 'high' : 'low')}
        >
          画质：{qLabel}
        </button>
        <button
          className={`btn-ghost ${orientationMode !== 'auto' ? 'active-chip' : ''}`}
          onClick={onCycleOrientation}
        >
          方向：{ORIENT_LABELS[orientationMode]}
        </button>
        <button className="btn-ghost" onClick={() => { setSaveCode(onExportSave()); setIoMsg(''); setShowSaveIo(true); }}>
          存档码
        </button>
      </div>

      <div style={{ textAlign: 'center', fontSize: 10, color: '#94a3b8', lineHeight: 1.35 }}>
        支持手动「锁横屏 / 锁竖屏」防误转 · 浏览器菜单「添加到主屏幕」可全屏独立运行
      </div>

      {showDeck && (
        <div className="modal-backdrop" onClick={() => setShowDeck(false)}>
          <div className="modal-panel" style={{ maxWidth: 820 }} onClick={(e) => e.stopPropagation()}>
            <div className="row-card-head">
              <strong style={{ fontSize: 15, color: '#fde68a' }}>
                ⚔ 战前编队 · {race.name}（8 槽 / {UNIT_LIST.length} 兵种自由配阵）
              </strong>
              <button className="btn-ghost" onClick={() => setShowDeck(false)}>完成</button>
            </div>

            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              <span style={{ fontSize: 11, color: '#94a3b8' }}>三大竞技预设：</span>
              {DECK_PRESETS.map((p) => (
                <button
                  key={p.id}
                  className="btn-gold"
                  style={{ minHeight: 28, fontSize: 11, padding: '2px 10px' }}
                  title={p.desc}
                  onClick={() => onUpdateCustomDeck(selectedFaction, p.deck)}
                >
                  {p.name}
                </button>
              ))}
              <button
                className="btn-ghost"
                style={{ minHeight: 28, fontSize: 11, padding: '2px 10px' }}
                onClick={() => onUpdateCustomDeck(selectedFaction, race.starterUnits)}
              >
                恢复种族默认
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6 }}>
              {activeDeck.map((uid, idx) => {
                const u = UNIT_MAP[uid];
                return (
                  <button
                    key={`${uid}-${idx}`}
                    className={`row-card ${deckSlotIdx === idx ? 'selected' : ''}`}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 6, padding: '5px 7px',
                      borderColor: deckSlotIdx === idx ? '#fde047' : undefined,
                      background: deckSlotIdx === idx ? 'rgba(120,53,15,0.45)' : undefined,
                    }}
                    onClick={() => setDeckSlotIdx(idx)}
                  >
                    {portraits?.[uid] ? (
                      <img src={portraits[uid]} alt={u?.shortName ?? uid} className="row-portrait" style={{ width: 28, height: 28 }} />
                    ) : (
                      <span>{u?.iconEmoji}</span>
                    )}
                    <div style={{ textAlign: 'left', minWidth: 0 }}>
                      <div style={{ fontSize: 11, fontWeight: 800, color: u?.accentColor ?? '#f8fafc' }}>#{idx + 1} {u?.shortName ?? uid}</div>
                      <div style={{ fontSize: 9.5, color: '#cbd5e1' }}>T{u?.tier} · {u?.squadCount}人</div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
              {([
                ['all', `全部 (${UNIT_LIST.length})`],
                ['human', `圣辉 (${UNIT_LIST.filter((u) => u.faction === 'human').length})`],
                ['beast', `兽潮 (${UNIT_LIST.filter((u) => u.faction === 'beast').length})`],
                ['abyss', `深渊 (${UNIT_LIST.filter((u) => u.faction === 'abyss').length})`],
                ['mythic', `T5王牌 (${UNIT_LIST.filter((u) => u.faction === 'mythic').length})`],
              ] as Array<[DeckFilter, string]>).map(([val, lbl]) => (
                <button
                  key={val}
                  className={`hud-chip ${deckFilter === val ? 'active' : ''}`}
                  onClick={() => setDeckFilter(val)}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <div className="list-grid cols-2" style={{ maxHeight: 230, overflowY: 'auto' }}>
              {filteredDeckUnits.map((u) => {
                const inDeck = activeDeck.includes(u.id);
                return (
                  <button
                    key={u.id}
                    className="row-card"
                    style={{
                      display: 'flex', alignItems: 'center', gap: 8, textAlign: 'left',
                      borderColor: inDeck ? '#38bdf8' : undefined,
                      opacity: inDeck ? 0.85 : 1,
                    }}
                    onClick={() => assignDeckUnit(u.id)}
                  >
                    {portraits?.[u.id] ? (
                      <img src={portraits[u.id]} alt={u.shortName} className="row-portrait" style={{ width: 32, height: 32 }} />
                    ) : (
                      <span style={{ fontSize: 18 }}>{u.iconEmoji}</span>
                    )}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div className="row-card-head">
                        <strong style={{ fontSize: 11.5, color: u.accentColor }}>{u.name}</strong>
                        <span style={{ fontSize: 9.5, color: inDeck ? '#38bdf8' : '#fde68a' }}>
                          {inDeck ? '已上阵' : `换入#${deckSlotIdx + 1}`} · T{u.tier}
                        </span>
                      </div>
                      <div style={{ fontSize: 10, color: '#cbd5e1', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {u.squadCount}人 · {u.summary}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {showTalents && (
        <div className="modal-backdrop" onClick={() => setShowTalents(false)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="row-card-head">
              <strong style={{ fontSize: 15, color: '#fde68a' }}>全族通用永久天赋（精粹：{save.essence}）</strong>
              <button className="btn-ghost" onClick={() => setShowTalents(false)}>关闭</button>
            </div>
            <div className="list-grid">
              {ALL_TALENTS.map((t) => {
                const rank = save.talentRanks[t.id] ?? 0;
                const cost = t.costEssence * (rank + 1);
                const maxed = rank >= t.maxRank;
                const facLabel = t.id.startsWith('mx_') ? '通用' : t.faction === 'human' ? '圣辉' : t.faction === 'beast' ? '兽潮' : '深渊';
                return (
                  <div className="row-card" key={t.id}>
                    <div className="row-card-head">
                      <div>
                        <strong style={{ fontSize: 12.5 }}>{t.name}</strong>{' '}
                        <span style={{ fontSize: 10, color: '#94a3b8' }}>[{facLabel}] Lv.{rank}/{t.maxRank}</span>
                        <div style={{ fontSize: 11, color: '#cbd5e1' }}>{t.description}</div>
                      </div>
                      <button
                        className="btn-gold"
                        disabled={maxed || save.essence < cost}
                        onClick={() => onBuyTalent(t.id)}
                      >
                        {maxed ? '已满' : `${cost} 精粹`}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {showSaveIo && (
        <div className="modal-backdrop" onClick={() => setShowSaveIo(false)}>
          <div className="modal-panel" onClick={(e) => e.stopPropagation()}>
            <div className="row-card-head">
              <strong style={{ fontSize: 15, color: '#fde68a' }}>存档码导入 / 导出</strong>
              <button className="btn-ghost" onClick={() => setShowSaveIo(false)}>关闭</button>
            </div>
            <textarea
              rows={4}
              value={saveCode}
              onChange={(e) => setSaveCode(e.target.value)}
              style={{
                width: '100%', background: '#020617', color: '#e2e8f0', borderRadius: 8,
                border: '1px solid #334155', padding: 8, fontSize: 11, fontFamily: 'monospace',
              }}
            />
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="btn-ghost"
                onClick={() => { navigator.clipboard?.writeText(saveCode).catch(() => {}); setIoMsg('已复制存档码'); }}
              >
                复制
              </button>
              <button
                className="btn-gold"
                onClick={() => {
                  const ok = onImportSave(saveCode);
                  setIoMsg(ok ? '导入成功！' : '存档码格式无效');
                }}
              >
                导入覆盖
              </button>
            </div>
            {ioMsg && <div style={{ fontSize: 11, color: '#fde047' }}>{ioMsg}</div>}
          </div>
        </div>
      )}
    </div>
  );
};
