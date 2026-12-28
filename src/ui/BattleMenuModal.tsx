import React, { useState } from 'react';
import { BattleSnapshot, CameraMode, OrientationMode, QualityTier } from '../core/types';
import { AudioMode } from '../render/AudioManager';

const ORIENT_LABELS: Record<OrientationMode, string> = {
  auto: '自动',
  landscape: '锁横屏',
  portrait: '锁竖屏',
};

interface BattleMenuModalProps {
  snap: BattleSnapshot;
  cameraMode: CameraMode;
  quality: QualityTier;
  orientationMode: OrientationMode;
  audioMode: AudioMode;
  onClose: () => void;
  onToggleAutoSpawn: () => void;
  onToggleAutoMerge: () => void;
  onSetCameraMode: (mode: CameraMode) => void;
  onResetPan: () => void;
  onCycleQuality: () => void;
  onCycleOrientation: () => void;
  onCycleAudioMode: () => void;
  onFullscreenLandscape: () => void;
  onOpenGuide: () => void;
  onExitToTitle: () => void;
}

export const BattleMenuModal: React.FC<BattleMenuModalProps> = ({
  snap,
  cameraMode,
  quality,
  orientationMode,
  audioMode,
  onClose,
  onToggleAutoSpawn,
  onToggleAutoMerge,
  onSetCameraMode,
  onResetPan,
  onCycleQuality,
  onCycleOrientation,
  onCycleAudioMode,
  onFullscreenLandscape,
  onOpenGuide,
  onExitToTitle,
}) => {
  const [confirmExit, setConfirmExit] = useState(false);

  const qLabel = quality === 'low' ? '流畅' : quality === 'medium' ? '高清' : '2K+ 超清';
  const audioLabel = audioMode === 'full' ? '完整音效' : audioMode === 'cues' ? '仅关键提示' : '静音';
  const audioIcon = audioMode === 'full' ? '🔊' : audioMode === 'cues' ? '🔔' : '🔇';
  const isFullscreen = typeof document !== 'undefined' && Boolean(document.fullscreenElement);
  const isCoarsePointer = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-panel menu-modal" onClick={(e) => e.stopPropagation()}>
        <div className="row-card-head">
          <strong style={{ fontSize: 15, color: '#bae6fd' }}>⚙ 战术与设置（已暂停）</strong>
          <button className="btn-ghost" onClick={onClose}>关闭</button>
        </div>

        <div className="menu-group">
          <div className="menu-group-label">战斗托管（智能攒钱升本出高阶/神话兵）</div>
          <div className="menu-row">
            <button
              className={`menu-chip ${snap.autoSpawn ? 'active' : ''}`}
              onClick={onToggleAutoSpawn}
            >
              智能自动出兵：{snap.autoSpawn ? '已开启' : '关闭'}
            </button>
            <button
              className={`menu-chip ${snap.autoMerge ? 'active' : ''}`}
              onClick={onToggleAutoMerge}
            >
              自动精英合体：{snap.autoMerge ? '已开启' : '关闭'}
            </button>
          </div>
        </div>

        <div className="menu-group">
          <div className="menu-group-label">战场视角</div>
          <div className="menu-row">
            {([
              ['overview', '广角'],
              ['follow', '前线'],
              ['hero', '特写'],
            ] as const).map(([mode, label]) => (
              <button
                key={mode}
                className={`menu-chip ${cameraMode === mode ? 'active' : ''}`}
                onClick={() => onSetCameraMode(mode)}
              >
                {label}
              </button>
            ))}
            <button className="menu-chip" onClick={() => { onResetPan(); onClose(); }}>
              ⌖ 回正
            </button>
          </div>
        </div>

        <div className="menu-group">
          <div className="menu-group-label">画面、方向与音效</div>
          <div className="menu-row">
            <button className="menu-chip" onClick={onCycleQuality}>
              画质：{qLabel}
            </button>
            <button
              className={`menu-chip ${orientationMode !== 'auto' ? 'active' : ''}`}
              onClick={onCycleOrientation}
            >
              方向：{ORIENT_LABELS[orientationMode]}
            </button>
            <button className={`menu-chip ${audioMode !== 'muted' ? 'active' : ''}`} onClick={onCycleAudioMode}>
              {audioIcon} {audioLabel}
            </button>
            {isFullscreen ? (
              <button className="menu-chip active" onClick={onFullscreenLandscape}>
                ✕ 退出全屏
              </button>
            ) : !isCoarsePointer ? (
              <button className="menu-chip" onClick={onFullscreenLandscape}>
                ⛶ 桌面全屏
              </button>
            ) : null}
          </div>
        </div>

        <div className="menu-footer">
          <button className="btn-gold" style={{ flex: 1, minHeight: 38 }} onClick={onClose}>
            继续战斗
          </button>
          <button className="btn-ghost" style={{ minHeight: 38 }} onClick={onOpenGuide}>
            📖 玩法说明
          </button>
          <button
            className="btn-ghost"
            style={{
              minHeight: 38,
              borderColor: confirmExit ? '#ef4444' : undefined,
              color: confirmExit ? '#fca5a5' : undefined,
              background: confirmExit ? 'rgba(127, 29, 29, 0.55)' : undefined,
            }}
            onClick={() => {
              if (!confirmExit) {
                setConfirmExit(true);
              } else {
                onExitToTitle();
              }
            }}
          >
            {confirmExit ? '确认撤退？再点一次' : '撤退返回主界面'}
          </button>
        </div>
      </div>
    </div>
  );
};
