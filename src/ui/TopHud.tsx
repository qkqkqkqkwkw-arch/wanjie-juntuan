import React from 'react';
import { BattleSnapshot } from '../core/types';

interface TopHudProps {
  snap: BattleSnapshot;
  paused: boolean;
  hasAutoActive: boolean;
  onUpgradeEra: () => void;
  onTogglePause: () => void;
  onToggleSpeed: () => void;
  onToggleQuickAuto: () => void;
  onOpenGuide: () => void;
  onOpenMenu: () => void;
}

export const TopHud: React.FC<TopHudProps> = ({
  snap,
  paused,
  hasAutoActive,
  onUpgradeEra,
  onTogglePause,
  onToggleSpeed,
  onToggleQuickAuto,
  onOpenGuide,
  onOpenMenu,
}) => {
  const allyPct = Math.round((snap.allyCastleHp / Math.max(1, snap.allyCastleMaxHp)) * 100);
  const enemyPct = Math.round((snap.enemyCastleHp / Math.max(1, snap.enemyCastleMaxHp)) * 100);
  const mins = Math.floor(snap.timeSec / 60);
  const secs = Math.floor(snap.timeSec % 60).toString().padStart(2, '0');
  const frontPct = Math.round(snap.frontlinePct * 100);

  const eraTopLabel =
    snap.era >= 5
      ? 'T5 满纪元'
      : snap.canUpgradeEraByXp
        ? `⬆ 免费升T${snap.era + 1}!`
        : snap.canUpgradeEraByGold
          ? `⬆ 升T${snap.era + 1} · 🪙${snap.eraGoldCost}`
          : `T${snap.era} 纪元 · 🪙${snap.eraGoldCost}`;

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
          title="战功满条免费升本，或随时花金币直接升本；每36秒自动晋升"
          style={{ position: 'relative', overflow: 'hidden' }}
        >
          <div>{eraTopLabel}</div>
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
            <span>{Math.ceil(snap.enemyCastleHp)}{snap.enemyFortressShieldTimer > 0 ? ' 🛡' : ''}</span>
            <span>敌堡 {snap.enemyCount}</span>
          </div>
          <div className="bar-track">
            <div className="bar-fill enemy" style={{ width: `${enemyPct}%` }} />
          </div>
        </div>
      </div>

      <div className="frontline-bar" title="战线推进与中军战旗归属">
        <div className="frontline-fill-ally" style={{ width: `${frontPct}%` }} />
        <div className="frontline-marker" style={{ left: `${frontPct}%` }} />
      </div>

      <div className="hud-row-res">
        <div className="res-group">
          <span className="res-pill gold">🪙 {snap.gold}</span>
          <span className="res-pill soul">💎 {snap.soul}</span>
          <span
            className="res-pill"
            style={{
              borderColor: snap.bannerOwner === 'ally' ? '#38bdf8' : snap.bannerOwner === 'enemy' ? '#f43f5e' : '#eab308',
              color: snap.bannerOwner === 'ally' ? '#7dd3fc' : snap.bannerOwner === 'enemy' ? '#fca5a5' : '#fde047',
            }}
            title="占领中央战旗可获+22%经济与+12%攻击士气"
          >
            🚩{snap.bannerOwner === 'ally' ? '我控旗' : snap.bannerOwner === 'enemy' ? '敌控旗' : `争旗${Math.round(snap.bannerControl)}`}
          </span>
          {snap.allyFortressShieldTimer > 0 && (
            <span className="res-pill" style={{ color: '#7dd3fc', borderColor: '#38bdf8' }}>🛡圣盾</span>
          )}
          {snap.activeSynergies.map((syn) => (
            <span
              key={syn.id}
              className="res-pill"
              style={{ color: syn.color, borderColor: syn.color }}
              title={syn.bonusText}
            >
              {syn.name}
            </span>
          ))}
          {snap.era < 5 && (
            <span className="res-pill xp">
              战功 {snap.xp}/{snap.xpToNextEra}
            </span>
          )}
          <span className="wave-inline">
            {snap.isEndless ? `无尽R${snap.endlessRound + 1}` : snap.stageName} · {snap.waveLabel}
          </span>
        </div>

        <div className="hud-actions">
          <button className={`hud-chip ${paused ? 'active' : ''}`} onClick={onTogglePause} title={paused ? '继续' : '暂停'}>
            {paused ? '▶' : '❚❚'}
          </button>
          <button className={`hud-chip ${snap.speedMult > 1 ? 'active' : ''}`} onClick={onToggleSpeed} title="切换倍速 1×/2×/3×">
            {snap.speedMult}×
          </button>
          <button className={`hud-chip ${hasAutoActive ? 'auto-on' : ''}`} onClick={onToggleQuickAuto} title="一键开关智能自动出兵与号令">
            {hasAutoActive ? '● ' : ''}自动
          </button>
          <button className="hud-chip" onClick={onOpenGuide} title="玩法与音效说明">百科</button>
          <button className="hud-chip menu-chip-trigger" onClick={onOpenMenu} title="更多设置">
            ⚙{hasAutoActive && <span className="menu-dot" />}
          </button>
        </div>
      </div>
    </header>
  );
};
