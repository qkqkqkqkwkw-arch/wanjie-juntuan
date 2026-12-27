import React from 'react';
import { BattleSnapshot, CameraMode, QualityTier } from '../core/types';

interface TopHudProps {
  snap: BattleSnapshot;
  cameraMode: CameraMode;
  quality: QualityTier;
  muted: boolean;
  paused: boolean;
  onUpgradeEra: () => void;
  onToggleSpeed: () => void;
  onTogglePause: () => void;
  onToggleAutoSpawn: () => void;
  onToggleAutoMerge: () => void;
  onCycleCamera: () => void;
  onCycleQuality: () => void;
  onToggleMute: () => void;
  onFullscreenLandscape: () => void;
  onPauseMenu: () => void;
}

export const TopHud: React.FC<TopHudProps> = ({
  snap,
  cameraMode,
  quality,
  muted,
  paused,
  onUpgradeEra,
  onToggleSpeed,
  onTogglePause,
  onToggleAutoSpawn,
  onToggleAutoMerge,
  onCycleCamera,
  onCycleQuality,
  onToggleMute,
  onFullscreenLandscape,
  onPauseMenu,
}) => {
  const allyPct = Math.round((snap.allyCastleHp / Math.max(1, snap.allyCastleMaxHp)) * 100);
  const enemyPct = Math.round((snap.enemyCastleHp / Math.max(1, snap.enemyCastleMaxHp)) * 100);
  const mins = Math.floor(snap.timeSec / 60);
  const secs = Math.floor(snap.timeSec % 60).toString().padStart(2, '0');
  const camLabel = cameraMode === 'overview' ? '大战场' : cameraMode === 'follow' ? '前线' : '近景';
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
          style={{ position: 'relative', overflow: 'hidden' }}
        >
          <div>{snap.canUpgradeEra ? '点此升本!' : `T${snap.era} 纪元`}</div>
          <div style={{ fontSize: 9.5, opacity: 0.9 }}>{mins}:{secs} · 斩{snap.kills}</div>
          <div
            style={{
              position: 'absolute',
              left: 0,
              bottom: 0,
              height: 3,
              width: `${Math.round(snap.eraProgress * 100)}%`,
              background: snap.canUpgradeEra ? '#0b1120' : '#38bdf8',
              transition: 'width 0.2s linear',
            }}
          />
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
          <button className={`hud-chip ${paused ? 'active' : ''}`} onClick={onTogglePause} title={paused ? '继续' : '暂停'}>
            {paused ? '▶' : '⏸'}
          </button>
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
          <button className="hud-chip" onClick={onFullscreenLandscape} title="横屏全屏">⛶ 全屏</button>
          <button className="hud-chip" onClick={onPauseMenu}>返回</button>
        </div>
      </div>
    </header>
  );
};
