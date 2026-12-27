import React, { useState } from 'react';
import { FactionId, PersistentSave, QualityTier } from '../core/types';
import { ALL_TALENTS, RACE_LIST } from '../data/races';
import { STAGE_LIST } from '../data/stages';

interface TitleScreenProps {
  save: PersistentSave;
  selectedFaction: FactionId;
  selectedStage: number;
  loadingProgress: number;
  modelsReady: boolean;
  onSelectFaction: (f: FactionId) => void;
  onSelectStage: (id: number) => void;
  onBuyTalent: (talentId: string) => void;
  onSetQuality: (q: QualityTier) => void;
  onExportSave: () => string;
  onImportSave: (code: string) => boolean;
  onOpenGuide: () => void;
  onStart: () => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  save,
  selectedFaction,
  selectedStage,
  loadingProgress,
  modelsReady,
  onSelectFaction,
  onSelectStage,
  onBuyTalent,
  onSetQuality,
  onExportSave,
  onImportSave,
  onOpenGuide,
  onStart,
}) => {
  const [showTalents, setShowTalents] = useState(false);
  const [showSaveIo, setShowSaveIo] = useState(false);
  const [saveCode, setSaveCode] = useState('');
  const [ioMsg, setIoMsg] = useState('');

  return (
    <div className="title-screen">
      <div className="title-hero">
        <div className="title-kicker">3D 史诗横屏大战场 · 安卓 / 电脑自适应</div>
        <h1 className="title-main">万界军团：纪元对推</h1>
        <p className="title-sub">24兵种 · 20词条 · 符文镶嵌 · 三合一 · 6神话合成</p>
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
              <strong style={{ color: r.color, fontSize: 14 }}>{r.name}</strong>
              <span style={{ fontSize: 10, padding: '1px 5px', borderRadius: 4, background: 'rgba(245,158,11,0.18)', color: '#fde68a' }}>
                {r.badge}
              </span>
            </div>
            <div style={{ fontSize: 11, color: '#e2e8f0', fontWeight: 700 }}>{r.subtitle}</div>
            <div style={{ fontSize: 10.5, color: '#94a3b8', lineHeight: 1.35 }}>{r.passiveSummary}</div>
          </button>
        ))}
      </div>

      <div className="section-label">
        <span>2. 选择战局模式</span>
        <span style={{ color: '#94a3b8', fontWeight: 600 }}>最高无尽：第 {save.endlessBestWave} 波</span>
      </div>
      <div className="stage-strip">
        {STAGE_LIST.map((st) => {
          const perk = st.isEndless || st.id >= 5 ? '开局T3' : st.id === 4 ? 'T2+金' : st.id === 3 ? '开局T2' : st.id === 2 ? '+120金' : '';
          return (
            <button
              key={st.id}
              className={`stage-btn ${selectedStage === st.id ? 'selected' : ''}`}
              onClick={() => onSelectStage(st.id)}
            >
              <strong style={{ fontSize: 12, color: st.isEndless ? '#c084fc' : '#f8fafc' }}>{st.name}</strong>
              <span style={{ fontSize: 10, color: '#94a3b8' }}>{st.difficulty}</span>
              {perk && <span className="stage-perk">{perk}</span>}
            </button>
          );
        })}
      </div>

      <button className="start-cta" onClick={onStart}>
        {modelsReady ? '立即出征开战' : `加载 3D 兵模中 (${Math.round(loadingProgress * 100)}%) · 点此直接开战`}
      </button>

      <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
        <button
          className="btn-ghost"
          style={{ borderColor: '#f59e0b', color: '#fde68a', background: 'rgba(66, 32, 6, 0.45)' }}
          onClick={onOpenGuide}
        >
          玩法说明
        </button>
        <button className="btn-ghost" onClick={() => setShowTalents(true)}>
          通用天赋 ({ALL_TALENTS.length} · 精粹{save.essence})
        </button>
        <button
          className="btn-ghost"
          onClick={() => onSetQuality(save.quality === 'low' ? 'medium' : save.quality === 'medium' ? 'high' : 'low')}
        >
          画质：{save.quality === 'low' ? '流畅' : save.quality === 'medium' ? '均衡' : '极致'}
        </button>
        <button className="btn-ghost" onClick={() => { setSaveCode(onExportSave()); setIoMsg(''); setShowSaveIo(true); }}>
          存档码
        </button>
      </div>

      <div style={{ textAlign: 'center', fontSize: 10, color: '#64748b', lineHeight: 1.35 }}>
        横屏直玩 · 浏览器菜单「添加到主屏幕」可隐藏地址栏独立运行
      </div>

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
