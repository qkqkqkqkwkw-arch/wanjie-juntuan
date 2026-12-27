import React from 'react';
import { BattleSnapshot, CameraMode, QualityTier } from '../core/types';

interface TopHudProps {
  snap: BattleSnapshot;
  cameraMode: CameraMode;
  quality: QualityTier;
  muted: boolean;
  onUpgradeEra: () => void;
  onToggleSpeed: () => void;
  onToggleAutoSpawn: () => void;
  onToggleAutoMerge: () => void;
  onCycleCamera: () => void;
  onCycleQuality: () => void;
  onToggleMute: () => void;
  onPauseMenu: () => void;
}

export const TopHud: React.FC<TopHudProps> = ({
  snap,
  cameraMode,
  quality,
  muted,
  onUpgradeEra,
  onToggleSpeed,
  onToggleAutoSpawn,
  onToggleAutoMerge,
  onCycleCamera,
  onCycleQuality,
  onToggleMute,
  onPauseMenu,
}) => {
  const allyPct = Math.round((snap.allyCastleHp / Math.max(1, snap.allyCastleMaxHp)) * 100);
  const enemyPct = Math.round((snap.enemyCastleHp / Math.max(1, snap.enemyCastleMaxHp)) * 100);
  const mins = Math.floor(snap.timeSec / 60);
  const secs = Math.floor(snap.timeSec % 60).toString().padStart(2, '0');
  const camLabel = cameraMode === 'follow' ? '跟随' : cameraMode === 'overview' ? '全局' : '特写';
  const qLabel = quality === 'low' ? '流畅' : quality === 'medium' ? '均衡' : '极致';

  return (
    <header className="top-hud">
      <div className="hud-row-castles">
        <div className="castle-bar">
          <div className="castle-bar-head" style={{ color: '#7dd3fc' }}>
            <span>我堡 {snap.allyCount}/{snap.allyCap}</span>
            <span>{Math.ceil(snap.allyCastleHp)}</span>
          </div>
          <div className="bar-track">
            <div className="bar-fill ally" style={{ width: `${allyPct}%` }} />
          </div>
        </div>

        <button
          className={`era-badge ${snap.canUpgradeEra ? 'ready' : ''}`}
          onClick={onUpgradeEra}
          title="战功满条或每90秒自动升纪元"
        >
          <div>{snap.canUpgradeEra ? '点此升本!' : `T${snap.era} 纪元`}</div>
          <div style={{ fontSize: 9.5, opacity: 0.9 }}>{mins}:{secs} · 斩{snap.kills}</div>
        </button>

        <div className="castle-bar">
          <div className="castle-bar-head" style={{ color: '#fca5a5' }}>
            <span>{Math.ceil(snap.enemyCastleHp)}</span>
            <span>敌堡 {snap.enemyCount}</span>
          </div>
          <div className="bar-track">
            <div className="bar-fill enemy" style={{ width: `${enemyPct}%` }} />
          </div>
        </div>
      </div>

      <div className="hud-row-res">
        <div className="res-group">
          <span className="res-pill gold">🪙 {snap.gold}</span>
          <span className="res-pill soul">💎 {snap.soul}</span>
          <span className="res-pill core">🔥 {snap.cores}</span>
          {snap.era < 5 && (
            <span className="res-pill xp">
              战功 {snap.xp}/{snap.xpToNextEra}
            </span>
          )}
        </div>

        <div className="hud-actions">
          <button className={`hud-chip ${snap.speedMult === 2 ? 'active' : ''}`} onClick={onToggleSpeed}>
            {snap.speedMult}×
          </button>
          <button className={`hud-chip ${snap.autoSpawn ? 'active' : ''}`} onClick={onToggleAutoSpawn}>
            自动兵
          </button>
          <button className={`hud-chip ${snap.autoMerge ? 'active' : ''}`} onClick={onToggleAutoMerge}>
            自动合
          </button>
          <button className="hud-chip" onClick={onCycleCamera}>{camLabel}</button>
          <button className="hud-chip" onClick={onCycleQuality}>{qLabel}</button>
          <button className="hud-chip" onClick={onToggleMute}>{muted ? '🔇' : '🔊'}</button>
          <button className="hud-chip" onClick={onPauseMenu}>返回</button>
        </div>
      </div>
    </header>
  );
};
