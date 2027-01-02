import React from 'react';
import { BattleSnapshot, BattleTheme, CameraMode } from '../core/types';
import { FloatingTextScreen } from '../render/BattleScene';

const CAMERA_LABELS: Record<CameraMode, string> = {
  overview: '视角：45°全景',
  follow: '视角：冲锋近景',
  hero: '视角：高空俯瞰',
};

interface FloatingOverlayProps {
  snap: BattleSnapshot;
  battleTheme: BattleTheme;
  floaters: FloatingTextScreen[];
  actionToast?: string | null;
  showResetPan: boolean;
  cameraMode: CameraMode;
  onCycleCameraMode: () => void;
  onResetPan: () => void;
  onChargeOrder: () => void;
  onRally: () => void;
  onMeteor: () => void;
  onCollectAll: () => void;
}

export const FloatingOverlay: React.FC<FloatingOverlayProps> = ({
  snap,
  battleTheme,
  floaters,
  actionToast,
  showResetPan,
  cameraMode,
  onCycleCameraMode,
  onResetPan,
  onChargeOrder,
  onRally,
  onMeteor,
  onCollectAll,
}) => {
  const chargeReady = snap.chargeOrderCooldown <= 0;
  const chargeActive = snap.chargeOrderActiveTimer > 0;
  const rallyReady = snap.rallyCooldown <= 0;
  const rallyActive = snap.shieldWallActiveTimer > 0;
  const volleyReady = snap.commanderCooldown <= 0;

  return (
    <>
      <div className="bottom-left-tools">
        <button className="cam-mode-btn" onClick={onCycleCameraMode} title="切换镜头角度与距离">
          {CAMERA_LABELS[cameraMode]}
        </button>
        {showResetPan && (
          <button className="btn-ghost reset-pan-btn" onClick={onResetPan}>
            ⌖ 回前线
          </button>
        )}
      </div>

      {snap.bossAlert && <div className="boss-banner">⚠ {snap.bossAlert}</div>}
      {!snap.bossAlert && snap.streakBanner && <div className="streak-banner">{snap.streakBanner}</div>}
      {actionToast && <div className="action-toast">{actionToast}</div>}

      <div className="floater-layer">
        {floaters.map((f) => (
          <div
            key={f.id}
            className={`floater-text ${f.isCrit ? 'crit' : ''}`}
            style={{
              left: `${f.x}px`,
              top: `${f.y}px`,
              color: f.color,
              opacity: f.opacity,
              transform: `translate(-50%, -50%) scale(${f.scale})`,
            }}
          >
            {f.text}
          </div>
        ))}
      </div>

      <div className="fab-column">
        {snap.dropsUncollected > 0 && (
          <button className="fab-btn loot" onClick={onCollectAll}>
            <span>🧲 吸宝</span>
            <span className="fab-cd">{snap.dropsUncollected} 件</span>
          </button>
        )}
        <button
          className={`fab-btn charge ${chargeActive ? 'order-active' : chargeReady ? '' : 'disabled'}`}
          onClick={onChargeOrder}
          disabled={!chargeReady}
        >
          <span>⚔ 冲锋</span>
          <span className="fab-cd">
            {chargeActive ? `${Math.ceil(snap.chargeOrderActiveTimer)}s` : chargeReady ? '就绪' : `${Math.ceil(snap.chargeOrderCooldown)}s`}
          </span>
        </button>
        <button
          className={`fab-btn heal ${rallyActive ? 'order-active' : rallyReady ? '' : 'disabled'}`}
          onClick={onRally}
          disabled={!rallyReady}
        >
          <span>🛡 盾阵</span>
          <span className="fab-cd">
            {rallyActive ? `${Math.ceil(snap.shieldWallActiveTimer)}s` : rallyReady ? '就绪' : `${Math.ceil(snap.rallyCooldown)}s`}
          </span>
        </button>
        <button
          className={`fab-btn ${volleyReady ? '' : 'disabled'}`}
          onClick={onMeteor}
          disabled={!volleyReady}
        >
          <span>{battleTheme === 'scifi' ? '☄ 轰炸' : '🏹 箭雨'}</span>
          <span className="fab-cd">{volleyReady ? '就绪' : `${Math.ceil(snap.commanderCooldown)}s`}</span>
        </button>
      </div>
    </>
  );
};

export function computeBattleRank(snap: BattleSnapshot): { rank: 'SSS' | 'SS' | 'S' | 'A' | 'B'; bonusMult: number; color: string; hpPct: number; kd: string } {
  const hpPct = Math.round((snap.allyCastleHp / Math.max(1, snap.allyCastleMaxHp)) * 100);
  const kdNum = snap.kills / Math.max(1, snap.unitsLost);
  const timePts = snap.timeSec <= 120 ? 30 : snap.timeSec <= 180 ? 22 : snap.timeSec <= 260 ? 15 : 8;
  const hpPts = hpPct >= 90 ? 30 : hpPct >= 70 ? 22 : hpPct >= 45 ? 14 : 6;
  const flagPts = snap.midfieldHoldSec >= 45 ? 20 : snap.midfieldHoldSec >= 20 ? 14 : snap.midfieldHoldSec >= 8 ? 8 : 2;
  const kdPts = kdNum >= 2.2 ? 20 : kdNum >= 1.5 ? 14 : kdNum >= 1.0 ? 8 : 4;
  const total = timePts + hpPts + flagPts + kdPts;
  if (total >= 86) return { rank: 'SSS', bonusMult: 0.40, color: '#fde047', hpPct, kd: kdNum.toFixed(2) };
  if (total >= 72) return { rank: 'SS', bonusMult: 0.25, color: '#fb923c', hpPct, kd: kdNum.toFixed(2) };
  if (total >= 58) return { rank: 'S', bonusMult: 0.15, color: '#38bdf8', hpPct, kd: kdNum.toFixed(2) };
  if (total >= 42) return { rank: 'A', bonusMult: 0.08, color: '#4ade80', hpPct, kd: kdNum.toFixed(2) };
  return { rank: 'B', bonusMult: 0, color: '#94a3b8', hpPct, kd: kdNum.toFixed(2) };
}

interface ResultModalProps {
  snap: BattleSnapshot;
  onNextStage?: () => void;
  onEnterEndless?: () => void;
  onRestart: () => void;
  onExit: () => void;
}

export const ResultModal: React.FC<ResultModalProps> = ({ snap, onNextStage, onEnterEndless, onRestart, onExit }) => {
  if (snap.status !== 'victory' && snap.status !== 'defeat') return null;
  const hasNextStage = snap.status === 'victory' && !snap.isEndless && snap.stageId < 5 && Boolean(onNextStage);
  const showEndlessBtn = snap.status === 'victory' && !snap.isEndless && Boolean(onEnterEndless);
  const evalRank = computeBattleRank(snap);
  const bonusEss = snap.status === 'victory' ? Math.round(snap.earnedEssence * evalRank.bonusMult) : 0;
  return (
    <div className="modal-backdrop">
      <div className="modal-panel" style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 12, color: '#38bdf8', fontWeight: 800 }}>竞技战局结算</div>
        <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 10 }}>
          {snap.status === 'victory' && (
            <span style={{ fontSize: 28, fontWeight: 900, color: evalRank.color, textShadow: `0 0 14px ${evalRank.color}` }}>
              {evalRank.rank}
            </span>
          )}
          <h2 style={{ margin: '2px 0', fontSize: 21, color: snap.status === 'victory' ? '#fde047' : '#f87171' }}>
            {snap.status === 'victory' ? '🏆 荡平敌阵 · 大获全胜' : '💀 防线失守 · 遗憾败退'}
          </h2>
        </div>
        <div className="stat-grid">
          <div className="stat-box"><div className="stat-val">{snap.kills}/{snap.unitsLost}</div><div className="stat-lbl">歼敌/战损 ({evalRank.kd})</div></div>
          <div className="stat-box"><div className="stat-val">{evalRank.hpPct}%</div><div className="stat-lbl">主堡完好率</div></div>
          <div className="stat-box"><div className="stat-val">{Math.round(snap.midfieldHoldSec)}s</div><div className="stat-lbl">中军控旗时长</div></div>
          <div className="stat-box"><div className="stat-val" style={{ color: '#fde047' }}>+{snap.earnedEssence + bonusEss}</div><div className="stat-lbl">精粹{bonusEss > 0 ? `(含+${bonusEss})` : ''}</div></div>
        </div>
        <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
          {hasNextStage && (
            <button className="btn-gold" style={{ flex: 1, minHeight: 40 }} onClick={onNextStage}>
              下一关（第 {snap.stageId + 1} 关）→
            </button>
          )}
          {showEndlessBtn && (
            <button
              className={hasNextStage ? 'btn-ghost' : 'btn-gold'}
              style={{ flex: 1, minHeight: 40, borderColor: '#c084fc', color: hasNextStage ? '#e9d5ff' : undefined }}
              onClick={onEnterEndless}
            >
              {hasNextStage ? '无尽无限流 ♾' : '开启无尽无限流 ♾ →'}
            </button>
          )}
          <button className={hasNextStage || showEndlessBtn ? 'btn-ghost' : 'btn-gold'} style={{ flex: 1, minHeight: 40 }} onClick={onRestart}>再来一局</button>
          <button className="btn-ghost" style={{ flex: 1, minHeight: 40 }} onClick={onExit}>返回主界面</button>
        </div>
      </div>
    </div>
  );
};
