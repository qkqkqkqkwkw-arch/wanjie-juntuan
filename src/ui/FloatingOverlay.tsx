import React from 'react';
import { BattleSnapshot, CameraMode } from '../core/types';
import { FloatingTextScreen } from '../render/BattleScene';

const CAMERA_LABELS: Record<CameraMode, string> = {
  overview: '视角：广角',
  follow: '视角：前线',
  hero: '视角：特写',
};

interface FloatingOverlayProps {
  snap: BattleSnapshot;
  floaters: FloatingTextScreen[];
  actionToast?: string | null;
  showResetPan: boolean;
  cameraMode: CameraMode;
  onCycleCameraMode: () => void;
  onResetPan: () => void;
  onMeteor: () => void;
  onRally: () => void;
  onCollectAll: () => void;
}

export const FloatingOverlay: React.FC<FloatingOverlayProps> = ({
  snap,
  floaters,
  actionToast,
  showResetPan,
  cameraMode,
  onCycleCameraMode,
  onResetPan,
  onMeteor,
  onRally,
  onCollectAll,
}) => {
  const meteorReady = snap.commanderCooldown <= 0;
  const rallyReady = snap.rallyCooldown <= 0;

  return (
    <>
      <div className="bottom-left-tools">
        <button className="cam-mode-btn" onClick={onCycleCameraMode} title="切换镜头距离">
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
        <button className={`fab-btn heal ${rallyReady ? '' : 'disabled'}`} onClick={onRally} disabled={!rallyReady}>
          <span>✨ 圣光</span>
          <span className="fab-cd">{rallyReady ? '就绪' : `${Math.ceil(snap.rallyCooldown)}s`}</span>
        </button>
        <button className={`fab-btn ${meteorReady ? '' : 'disabled'}`} onClick={onMeteor} disabled={!meteorReady}>
          <span>☄ 流星</span>
          <span className="fab-cd">{meteorReady ? '就绪' : `${Math.ceil(snap.commanderCooldown)}s`}</span>
        </button>
      </div>
    </>
  );
};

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
  return (
    <div className="modal-backdrop">
      <div className="modal-panel" style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 12, color: '#38bdf8', fontWeight: 800 }}>战局结算</div>
        <h2 style={{ margin: '2px 0', fontSize: 22, color: snap.status === 'victory' ? '#fde047' : '#f87171' }}>
          {snap.status === 'victory' ? '🏆 荡平敌阵 · 大获全胜' : '💀 防线失守 · 遗憾败退'}
        </h2>
        <div className="stat-grid">
          <div className="stat-box"><div className="stat-val">{snap.kills}</div><div className="stat-lbl">总击杀</div></div>
          <div className="stat-box"><div className="stat-val">{snap.score}</div><div className="stat-lbl">战局积分</div></div>
          <div className="stat-box"><div className="stat-val" style={{ color: '#fde047' }}>+{snap.earnedEssence}</div><div className="stat-lbl">精粹奖励</div></div>
          <div className="stat-box"><div className="stat-val">T{snap.era}</div><div className="stat-lbl">达成纪元</div></div>
          <div className="stat-box"><div className="stat-val">{snap.totalMergesThisRun}</div><div className="stat-lbl">精英合体</div></div>
          <div className="stat-box"><div className="stat-val">{snap.totalFusionsThisRun}</div><div className="stat-lbl">神话合成</div></div>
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
