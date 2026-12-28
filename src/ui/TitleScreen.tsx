import React, { useState } from 'react';
import { BattleTheme, FactionId, OrientationMode, PersistentSave, QualityTier } from '../core/types';
import { ALL_TALENTS, RACE_LIST } from '../data/races';
import { STAGE_LIST } from '../data/stages';

const ORIENT_LABELS: Record<OrientationMode, string> = {
  auto: '自动',
  landscape: '锁横屏',
  portrait: '锁竖屏',
};

interface TitleScreenProps {
  save: PersistentSave;
  selectedFaction: FactionId;
  selectedStage: number;
  loadingProgress: number;
  modelsReady: boolean;
  orientationMode: OrientationMode;
  battleTheme: BattleTheme;
  forceRotate: boolean;
  onSelectFaction: (f: FactionId) => void;
  onSelectStage: (id: number) => void;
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
  selectedFaction,
  selectedStage,
  loadingProgress,
  modelsReady,
  orientationMode,
  battleTheme,
  forceRotate,
  onSelectFaction,
  onSelectStage,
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
  const [showSaveIo, setShowSaveIo] = useState(false);
  const [saveCode, setSaveCode] = useState('');
  const [ioMsg, setIoMsg] = useState('');

  const qLabel = save.quality === 'low' ? '流畅' : save.quality === 'medium' ? '高清' : '2K+ 超清';
  const themeLabel = battleTheme === 'scifi' ? '星穹科幻' : '史诗冷兵器';

  return (
    <div
      className="title-screen"
      data-orient={orientationMode}
      data-rotate={forceRotate ? 'cw90' : 'none'}
    >
      <div className="title-hero">
        <div className="title-kicker">45° 史诗大战场 · 360人同屏军团冲锋</div>
        <h1 className="title-main">万界军团：纪元对推</h1>
        <p className="title-sub">144×44m 宽阔战场 · 批量整编方阵 · 骑兵挑飞箭雨 · 双主题自由切换</p>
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
          return (
            <button
              key={st.id}
              className={`stage-btn ${selectedStage === st.id ? 'selected' : ''}`}
              onClick={() => onSelectStage(st.id)}
            >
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
