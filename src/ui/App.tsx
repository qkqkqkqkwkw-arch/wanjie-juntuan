import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BattleEngine } from '../core/battleEngine';
import { BatchMode, BattleSnapshot, BattleTheme, CameraMode, DamageNumberMode, DeployLane, FactionId, OrientationMode, PersistentSave, QualityTier } from '../core/types';
import { ALL_TALENTS } from '../data/races';
import { UNIT_LIST } from '../data/units';
import { STAGE_MAP } from '../data/stages';
import { ModelRegistry } from '../render/ModelRegistry';
import { BattleScene, FloatingTextScreen } from '../render/BattleScene';
import { AudioManager, AudioMode } from '../render/AudioManager';
import { renderUnitPortraits } from '../render/PortraitRenderer';
import { isInstancedLegionUnit } from '../render/LegionInstancedRenderer';
import { saveAdapter } from '../services/saveAdapter';
import { TitleScreen } from './TitleScreen';
import { TopHud } from './TopHud';
import { CommandDock } from './CommandDock';
import { computeBattleRank, FloatingOverlay, ResultModal } from './FloatingOverlay';
import { UnitInspectorModal } from './UnitInspectorModal';
import { EraChoiceModal } from './EraChoiceModal';
import { GuidePage } from './GuidePage';
import { BattleMenuModal } from './BattleMenuModal';

const RANK_ORDER: Record<string, number> = { B: 1, A: 2, S: 3, SS: 4, SSS: 5 };

const IS_QA_SHOWCASE = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('qa_showcase') === '1';
const IS_QA_PAUSE = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('qa_pause') === '1';

function toggleDesktopFullscreen(): void {
  try {
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
      return;
    }
    if (window.matchMedia('(pointer: coarse)').matches) return;
    const el = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    const req = el.requestFullscreen?.() ?? el.webkitRequestFullscreen?.();
    if (req && typeof (req as Promise<void>).catch === 'function') {
      (req as Promise<void>).catch(() => {});
    }
  } catch {
    // Ignore on unsupported browsers
  }
}

function tryLockScreenOrientation(mode: OrientationMode): void {
  try {
    const orient = screen.orientation as ScreenOrientation & {
      lock?: (orientation: string) => Promise<void>;
      unlock?: () => void;
    };
    if (!orient) return;
    if (mode === 'auto') {
      orient.unlock?.();
    } else if (typeof orient.lock === 'function') {
      orient.lock(mode === 'landscape' ? 'landscape' : 'portrait')?.catch(() => {});
    }
  } catch {
    // Gracefully rely on CSS virtual orientation lock when native lock is unsupported
  }
}

function setupQaShowcase(engine: BattleEngine): void {
  engine.era = 5;
  engine.gold = 9999;
  engine.soul = 999;
  engine.units = [];
  engine.drops = [];
  engine.bossAlert = null;
  engine.chargeOrderActiveTimer = 5.0;
  engine.bannerOwner = 'ally';
  engine.bannerControl = 100;
  engine.drainEvents();

  // Keep central midfield war-banner ring (x in [-5, 5], z in [-5, 5]) clear while framing all 7 new GLBs + 2 compounds + new weapons/wings
  const allyRegiments: Array<[string, number, number]> = [
    ['pike_phalanx', -7.2, -7.8],
    ['siege_hammer', -7.2, 7.8],
    ['iron_infantry', -13.0, -13.5],
    ['heavy_crossbow', -17.5, -6.5],
    ['seraph_valkyrie', -16.8, 12.2],
  ];
  const enemyRegiments: Array<[string, number, number]> = [
    ['blood_reaper', 7.2, -7.8],
    ['shadow_assassin', 7.2, 7.8],
    ['skeleton_guard', 13.0, -13.5],
    ['reaper_sovereign', 14.5, 11.8],
    ['skeleton_archer', 17.8, -6.8],
  ];

  // Single-specimen hero lineup near center for crisp close-up facing & fidelity QA
  const allySpecimens: Array<[string, number, number]> = [
    ['horned_mammoth', -10.8, -4.4],
    ['mammoth_warlord', -14.8, -1.6],
    ['raptor_pack', -8.8, 0.2],
    ['raptor_pack', -9.6, 2.2],
    ['raptor_rider_unit', -11.4, 5.2],
    ['imperial_walker', -14.6, 5.6],
    ['thunder_wasp', -10.4, -1.8],
    ['pegasus_lancer', -13.2, 2.2],
  ];
  const enemySpecimens: Array<[string, number, number]> = [
    ['plague_ooze', 8.8, -0.4],
    ['plague_ooze', 9.8, 2.2],
    ['dread_gargoyle', 10.6, -4.4],
    ['frost_wyrm', 14.4, -1.8],
    ['abyss_dragon', 15.8, 5.4],
    ['demon_bull', 11.6, 5.2],
  ];

  let seq = 1;
  const pose = (u: BattleEngine['units'][number]) => {
    if (u.role === 'cavalry') u.isCharging = true;
    if (Math.abs(u.x) < 8.5) {
      u.animState = 'attack';
      u.attackSeq = seq++;
      u.comboIndex = (seq % 3) as 0 | 1 | 2;
    }
  };
  for (const [id, x, z] of allyRegiments) {
    engine.spawnRegiment(id, 'ally', x, z, false).forEach(pose);
  }
  for (const [id, x, z] of enemyRegiments) {
    engine.spawnRegiment(id, 'enemy', x, z, false).forEach(pose);
  }
  for (const [id, x, z] of allySpecimens) {
    const u = engine.spawnUnitById(id, 'ally', x, z);
    if (u) pose(u);
  }
  for (const [id, x, z] of enemySpecimens) {
    const u = engine.spawnUnitById(id, 'enemy', x, z);
    if (u) pose(u);
  }
  engine.drainEvents();
}

export const App: React.FC = () => {
  const [save, setSave] = useState<PersistentSave>(() => saveAdapter.load());
  const [screen, setScreen] = useState<'title' | 'battle'>(() => (IS_QA_SHOWCASE ? 'battle' : 'title'));
  const [selectedFaction, setSelectedFaction] = useState<FactionId>(() => saveAdapter.load().lastFaction);
  const [selectedStage, setSelectedStage] = useState<number>(1);
  const [runNonce, setRunNonce] = useState<number>(0);
  const [loadProgress, setLoadProgress] = useState(0);
  const [modelsReady, setModelsReady] = useState(false);
  const [portraits, setPortraits] = useState<Record<string, string>>({});
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720,
  }));

  const [snap, setSnap] = useState<BattleSnapshot | null>(null);
  const [floaters, setFloaters] = useState<FloatingTextScreen[]>([]);
  const [cameraMode, setCameraMode] = useState<CameraMode>('overview');
  const [inspectId, setInspectId] = useState<string | null>(null);
  const [manualPaused, setManualPaused] = useState(() => IS_QA_PAUSE);
  const [showGuide, setShowGuide] = useState(false);
  const [showBattleMenu, setShowBattleMenu] = useState(false);
  const [showResetPan, setShowResetPan] = useState(false);
  const [actionToast, setActionToast] = useState<string | null>(null);

  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<BattleEngine | null>(null);
  const sceneRef = useRef<BattleScene | null>(null);
  const registryRef = useRef<ModelRegistry | null>(null);
  const audioRef = useRef<AudioManager | null>(null);
  const saveRecordedRef = useRef(false);
  const manualPausedRef = useRef(IS_QA_PAUSE);
  const showGuideRef = useRef(false);
  const showBattleMenuRef = useRef(false);
  const inspectIdRef = useRef<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const orientationMode: OrientationMode = save.orientationMode ?? 'auto';
  const battleTheme: BattleTheme = save.battleTheme ?? 'epic';
  const damageNumbers: DamageNumberMode = save.damageNumbers ?? 'minimal';
  const forceRotate = orientationMode === 'landscape' && viewport.w < viewport.h;

  useEffect(() => {
    const onVpResize = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
      sceneRef.current?.resize();
    };
    window.addEventListener('resize', onVpResize);
    return () => window.removeEventListener('resize', onVpResize);
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => sceneRef.current?.resize(), 40);
    return () => window.clearTimeout(t);
  }, [orientationMode, forceRotate]);

  const showToast = useCallback((msg: string) => {
    setActionToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setActionToast(null);
      toastTimerRef.current = null;
    }, 2000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const currentAudioMode: AudioMode = save.audioMode ?? (save.muted ? 'muted' : 'full');

  useEffect(() => {
    manualPausedRef.current = manualPaused;
  }, [manualPaused]);

  useEffect(() => {
    showGuideRef.current = showGuide;
  }, [showGuide]);

  useEffect(() => {
    showBattleMenuRef.current = showBattleMenu;
  }, [showBattleMenu]);

  useEffect(() => {
    inspectIdRef.current = inspectId;
  }, [inspectId]);

  // Initialize shared registry & audio, preload GLB assets in background, then snapshot 3D portraits
  useEffect(() => {
    const registry = new ModelRegistry();
    const audio = new AudioManager();
    audio.setMode(currentAudioMode);
    registryRef.current = registry;
    audioRef.current = audio;

    const modelIds = new Set<string>([
      'fortress_ally', 'fortress_enemy',
      'drop_gold', 'drop_soul', 'drop_core', 'drop_rune', 'skeleton_minion',
      ...UNIT_LIST.filter((u) => !isInstancedLegionUnit(u.modelId)).map((u) => u.modelId),
    ]);
    registry.preloadList(Array.from(modelIds), (done, total) => {
      setLoadProgress(total > 0 ? done / total : 1);
    }).then(() => {
      setModelsReady(true);
      sceneRef.current?.rebuildProps();
      // Generate crisp transparent 3D unit portraits offscreen and immediately release context
      const generated = renderUnitPortraits(registry, UNIT_LIST);
      if (Object.keys(generated).length > 0) {
        setPortraits(generated);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const persist = useCallback((updater: (prev: PersistentSave) => PersistentSave) => {
    setSave((prev) => {
      const next = updater(prev);
      if (!IS_QA_SHOWCASE) {
        saveAdapter.save(next);
      }
      return next;
    });
  }, []);

  const trackCodex = useCallback((ids: string[]) => {
    if (ids.length === 0 || IS_QA_SHOWCASE) return;
    persist((prev) => {
      const set = new Set(prev.unlockedCodex);
      let changed = false;
      for (const id of ids) {
        if (id && !set.has(id)) {
          set.add(id);
          changed = true;
        }
      }
      if (!changed) return prev;
      return { ...prev, unlockedCodex: Array.from(set) };
    });
  }, [persist]);

  // Mount Three.js scene when entering battle
  useEffect(() => {
    if (screen !== 'battle' || !canvasHostRef.current || !registryRef.current || !audioRef.current) return;
    const host = canvasHostRef.current;
    const engine = new BattleEngine({ stageId: selectedStage, faction: selectedFaction, save });
    if (IS_QA_SHOWCASE) {
      setupQaShowcase(engine);
    }
    engineRef.current = engine;
    saveRecordedRef.current = false;
    setManualPaused(IS_QA_PAUSE);
    setShowBattleMenu(false);
    setShowGuide(false);
    setShowResetPan(false);

    const battleScene = new BattleScene(host, registryRef.current, audioRef.current, {
      quality: save.quality,
      battleTheme,
      damageNumbers,
      onTapGround: (wx, wz) => {
        audioRef.current?.unlock();
        engine.collectDropsNear(wx, wz, 5.2);
      },
      onFloaters: (items) => {
        setFloaters(items);
      },
    });
    battleScene.applyStageTheme(STAGE_MAP[selectedStage] ?? STAGE_MAP[1]);
    battleScene.setCameraMode(cameraMode);
    sceneRef.current = battleScene;
    setSnap(engine.getSnapshot());

    const onResize = () => battleScene.resize();
    window.addEventListener('resize', onResize);

    let raf = 0;
    let lastTime = performance.now();
    let hudAccum = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const isPaused =
        manualPausedRef.current ||
        showGuideRef.current ||
        showBattleMenuRef.current ||
        inspectIdRef.current !== null ||
        engine.pendingEraChoices.length > 0;

      if (!isPaused) {
        engine.step(dt);
        battleScene.sync(engine, dt);
      } else {
        battleScene.sync(engine, 0);
      }

      hudAccum += dt;
      if (hudAccum >= 0.1) {
        hudAccum = 0;
        const nextSnap = engine.getSnapshot();
        setSnap(nextSnap);
        setShowResetPan(battleScene.isManuallyPanned());
        if ((nextSnap.status === 'victory' || nextSnap.status === 'defeat') && !saveRecordedRef.current) {
          saveRecordedRef.current = true;
          const evalRank = computeBattleRank(nextSnap);
          const bonusEss = nextSnap.status === 'victory' ? Math.round(nextSnap.earnedEssence * evalRank.bonusMult) : 0;
          const usedIds = Array.from(
            new Set([
              ...nextSnap.loadout,
              ...nextSnap.unlockedMythics,
              ...nextSnap.unlockedMercenaries,
              ...Object.keys(nextSnap.aliveByDef),
            ]),
          );
          persist((prev) => {
            const prevBest = prev.bestRanks?.[nextSnap.stageId];
            const shouldUpdateRank =
              nextSnap.status === 'victory' &&
              !nextSnap.isEndless &&
              (!prevBest || RANK_ORDER[evalRank.rank] > (RANK_ORDER[prevBest] ?? 0));
            return {
              ...prev,
              essence: prev.essence + nextSnap.earnedEssence + bonusEss,
              totalKills: prev.totalKills + nextSnap.kills,
              totalFusions: prev.totalFusions + nextSnap.totalFusionsThisRun,
              bestStage: nextSnap.status === 'victory' && !nextSnap.isEndless ? Math.max(prev.bestStage, nextSnap.stageId) : prev.bestStage,
              bestRanks: shouldUpdateRank ? { ...(prev.bestRanks ?? {}), [nextSnap.stageId]: evalRank.rank } : prev.bestRanks,
              endlessBestWave: nextSnap.isEndless ? Math.max(prev.endlessBestWave, nextSnap.waveIndex) : prev.endlessBestWave,
              endlessBestKills: nextSnap.isEndless ? Math.max(prev.endlessBestKills, nextSnap.kills) : prev.endlessBestKills,
              unlockedCodex: Array.from(new Set([...prev.unlockedCodex, ...usedIds])),
              lastFaction: selectedFaction,
            };
          });
        }
      }
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', onResize);
      battleScene.dispose();
      sceneRef.current = null;
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, selectedStage, selectedFaction, runNonce]);

  const handleBuyTalent = (talentId: string) => {
    const talent = ALL_TALENTS.find((t) => t.id === talentId);
    if (!talent) return;
    persist((prev) => {
      const rank = prev.talentRanks[talentId] ?? 0;
      const cost = talent.costEssence * (rank + 1);
      if (rank >= talent.maxRank || prev.essence < cost) return prev;
      return {
        ...prev,
        essence: prev.essence - cost,
        talentRanks: { ...prev.talentRanks, [talentId]: rank + 1 },
      };
    });
  };

  const handleSetQuality = (q: QualityTier) => {
    persist((prev) => ({ ...prev, quality: q }));
    sceneRef.current?.applyQuality(q);
  };

  const handleToggleBattleTheme = () => {
    const next: BattleTheme = battleTheme === 'epic' ? 'scifi' : 'epic';
    persist((prev) => ({ ...prev, battleTheme: next }));
    sceneRef.current?.setBattleTheme(next);
    audioRef.current?.unlock();
    audioRef.current?.play('ui');
    showToast(next === 'scifi' ? '战场主题：星穹科幻' : '战场主题：史诗冷兵器');
  };

  const handleCycleDamageNumbers = () => {
    const next: DamageNumberMode =
      damageNumbers === 'minimal' ? 'full' : damageNumbers === 'full' ? 'off' : 'minimal';
    persist((prev) => ({ ...prev, damageNumbers: next }));
    sceneRef.current?.setDamageNumberMode(next);
    audioRef.current?.unlock();
    audioRef.current?.play('ui');
    showToast(next === 'off' ? '伤害跳字：关闭' : next === 'minimal' ? '伤害跳字：极简' : '伤害跳字：完整');
  };

  const handleCycleOrientation = () => {
    const next: OrientationMode =
      orientationMode === 'auto' ? 'landscape' : orientationMode === 'landscape' ? 'portrait' : 'auto';
    persist((prev) => ({ ...prev, orientationMode: next }));
    tryLockScreenOrientation(next);
    audioRef.current?.unlock();
    audioRef.current?.play('ui');
    showToast(next === 'auto' ? '方向：自动适应' : next === 'landscape' ? '方向：已锁定横屏' : '方向：已锁定竖屏');
  };

  const handleCycleAudioMode = () => {
    const next: AudioMode = currentAudioMode === 'full' ? 'cues' : currentAudioMode === 'cues' ? 'muted' : 'full';
    if (audioRef.current) {
      audioRef.current.setMode(next);
      if (next !== 'muted') {
        audioRef.current.unlock();
        audioRef.current.play('ui', true);
      }
    }
    persist((prev) => ({ ...prev, audioMode: next, muted: next === 'muted' }));
  };

  const refreshSnap = () => {
    if (engineRef.current) setSnap(engineRef.current.getSnapshot());
  };

  const handlePreviewSound = (sound: string) => {
    audioRef.current?.unlock();
    audioRef.current?.play(sound, true);
  };

  const exitToTitle = () => {
    setShowBattleMenu(false);
    setShowGuide(false);
    setManualPaused(false);
    setInspectId(null);
    setScreen('title');
  };

  if (screen === 'title') {
    return (
      <>
        <TitleScreen
          save={save}
          portraits={portraits}
          selectedFaction={selectedFaction}
          selectedStage={selectedStage}
          loadingProgress={loadProgress}
          modelsReady={modelsReady}
          orientationMode={orientationMode}
          battleTheme={battleTheme}
          forceRotate={forceRotate}
          onSelectFaction={(f) => { setSelectedFaction(f); persist((p) => ({ ...p, lastFaction: f })); }}
          onSelectStage={setSelectedStage}
          onUpdateCustomDeck={(fac, deck) => {
            persist((p) => ({
              ...p,
              customDecks: { ...(p.customDecks ?? {}), [fac]: deck },
            }));
          }}
          onBuyTalent={handleBuyTalent}
          onSetQuality={handleSetQuality}
          onToggleBattleTheme={handleToggleBattleTheme}
          onCycleOrientation={handleCycleOrientation}
          onExportSave={() => saveAdapter.exportCode(save)}
          onImportSave={(code) => {
            const imported = saveAdapter.importCode(code);
            if (!imported) return false;
            setSave(imported);
            setSelectedFaction(imported.lastFaction);
            audioRef.current?.setMode(imported.audioMode ?? (imported.muted ? 'muted' : 'full'));
            return true;
          }}
          onOpenGuide={() => {
            audioRef.current?.unlock();
            audioRef.current?.play('ui');
            setShowGuide(true);
          }}
          onStart={() => {
            audioRef.current?.unlock();
            audioRef.current?.play('ui');
            setInspectId(null);
            setManualPaused(false);
            setShowBattleMenu(false);
            setShowGuide(false);
            setScreen('battle');
          }}
        />
        {showGuide && (
          <GuidePage
            inBattle={false}
            onClose={() => setShowGuide(false)}
            onPreviewSound={handlePreviewSound}
          />
        )}
      </>
    );
  }

  return (
    <div
      className="app-shell"
      data-orient={orientationMode}
      data-rotate={forceRotate ? 'cw90' : 'none'}
    >
      {snap && (
        <TopHud
          snap={snap}
          paused={manualPaused}
          hasAutoActive={snap.autoSpawn}
          onUpgradeEra={() => {
            const eng = engineRef.current;
            if (!eng) return;
            audioRef.current?.unlock();
            if (!eng.triggerEraUpgrade()) {
              if (eng.era >= 5) {
                showToast('已达最高纪元 T5');
              } else {
                const s = eng.getSnapshot();
                showToast(`升 T${eng.era + 1} 需战功 ${s.xpToNextEra}（当前 ${s.xp}）或金币 🪙${s.eraGoldCost}`);
              }
              audioRef.current?.play('blocked');
            }
            refreshSnap();
          }}
          onTogglePause={() => setManualPaused((p) => !p)}
          onToggleSpeed={() => {
            const eng = engineRef.current;
            if (!eng) return;
            eng.speedMult = eng.speedMult === 1 ? 2 : eng.speedMult === 2 ? 3 : 1;
            audioRef.current?.unlock();
            audioRef.current?.play('ui');
            showToast(`已切换至 ${eng.speedMult}× 倍速`);
            refreshSnap();
          }}
          onToggleQuickAuto={() => {
            const eng = engineRef.current;
            if (!eng) return;
            const next = !eng.autoSpawn;
            eng.autoSpawn = next;
            eng.autoOrders = next;
            audioRef.current?.unlock();
            audioRef.current?.play('ui');
            showToast(next ? '🤖 已开启智能托管（升纪元+批量出兵+自动号令）' : '已关闭全自动托管');
            refreshSnap();
          }}
          onOpenGuide={() => {
            audioRef.current?.unlock();
            audioRef.current?.play('ui');
            setShowGuide(true);
          }}
          onOpenMenu={() => {
            audioRef.current?.unlock();
            audioRef.current?.play('ui');
            setShowBattleMenu(true);
          }}
        />
      )}

      <div className="battlefield-wrap">
        <div ref={canvasHostRef} className="battlefield-canvas" />
        {snap && (
          <FloatingOverlay
            snap={snap}
            battleTheme={battleTheme}
            floaters={floaters}
            actionToast={actionToast}
            showResetPan={showResetPan}
            cameraMode={cameraMode}
            onCycleCameraMode={() => {
              const next: CameraMode = cameraMode === 'overview' ? 'follow' : cameraMode === 'follow' ? 'hero' : 'overview';
              setCameraMode(next);
              sceneRef.current?.setCameraMode(next);
              audioRef.current?.unlock();
              audioRef.current?.play('ui');
              showToast(next === 'overview' ? '视角：45°全景' : next === 'follow' ? '视角：冲锋近景' : '视角：高空俯瞰');
            }}
            onResetPan={() => {
              sceneRef.current?.resetPan();
              setShowResetPan(false);
            }}
            onChargeOrder={() => { audioRef.current?.unlock(); engineRef.current?.castChargeOrder(); refreshSnap(); }}
            onRally={() => { audioRef.current?.unlock(); engineRef.current?.castHolyRally(); refreshSnap(); }}
            onMeteor={() => { audioRef.current?.unlock(); engineRef.current?.castMeteorStrike(); refreshSnap(); }}
            onCollectAll={() => { audioRef.current?.unlock(); engineRef.current?.collectAllDrops(); refreshSnap(); }}
          />
        )}
      </div>

      {snap && (
        <CommandDock
          snap={snap}
          portraits={portraits}
          onSetBatchMode={(mode: BatchMode) => {
            engineRef.current?.setBatchMode(mode);
            audioRef.current?.unlock();
            audioRef.current?.play('ui');
            refreshSnap();
          }}
          onSetDeployLane={(lane: DeployLane) => {
            engineRef.current?.setDeployLane(lane);
            audioRef.current?.unlock();
            audioRef.current?.play('ui');
            refreshSnap();
          }}
          onSummon={(id) => {
            audioRef.current?.unlock();
            if (engineRef.current?.summonUnit(id)) trackCodex([id]);
            refreshSnap();
          }}
          onCardBlocked={(reason) => {
            audioRef.current?.unlock();
            audioRef.current?.play('blocked');
            showToast(reason);
          }}
          onUpgrade={(id) => { engineRef.current?.upgradeUnitStar(id); refreshSnap(); }}
          onInspect={(id) => setInspectId(id)}
          onSwapLoadout={(idx, uid) => { engineRef.current?.setLoadoutSlot(idx, uid); refreshSnap(); }}
        />
      )}

      {snap && (
        <ResultModal
          snap={snap}
          onNextStage={snap.stageId < 5 && !snap.isEndless ? () => {
            setInspectId(null);
            setManualPaused(false);
            setShowBattleMenu(false);
            setShowGuide(false);
            setSelectedStage((s) => Math.min(5, s + 1));
          } : undefined}
          onEnterEndless={!snap.isEndless ? () => {
            setInspectId(null);
            setManualPaused(false);
            setShowBattleMenu(false);
            setShowGuide(false);
            setSelectedStage(6);
            setRunNonce((n) => n + 1);
          } : undefined}
          onRestart={() => {
            setInspectId(null);
            setManualPaused(false);
            setShowBattleMenu(false);
            setShowGuide(false);
            setRunNonce((n) => n + 1);
          }}
          onExit={exitToTitle}
        />
      )}

      {snap && (
        <EraChoiceModal
          era={snap.era}
          choices={snap.pendingEraChoices}
          onPick={(cid) => { engineRef.current?.pickEraChoice(cid); refreshSnap(); }}
        />
      )}

      {snap && (
        <UnitInspectorModal
          defId={inspectId}
          snap={snap}
          portrait={inspectId ? portraits[inspectId] : undefined}
          onClose={() => setInspectId(null)}
          onUpgrade={(id) => { engineRef.current?.upgradeUnitStar(id); refreshSnap(); }}
          onEquipRune={(id, rid) => { engineRef.current?.equipRune(id, rid); refreshSnap(); }}
          onUnequipRune={(id, rid) => { engineRef.current?.unequipRune(id, rid); refreshSnap(); }}
        />
      )}

      {snap && showBattleMenu && (
        <BattleMenuModal
          snap={snap}
          cameraMode={cameraMode}
          quality={save.quality}
          battleTheme={battleTheme}
          damageNumbers={damageNumbers}
          orientationMode={orientationMode}
          audioMode={currentAudioMode}
          onClose={() => setShowBattleMenu(false)}
          onToggleAutoSpawn={() => {
            if (engineRef.current) {
              engineRef.current.autoSpawn = !engineRef.current.autoSpawn;
              refreshSnap();
            }
          }}
          onToggleAutoOrders={() => {
            if (engineRef.current) {
              const next = !engineRef.current.autoOrders;
              engineRef.current.autoOrders = next;
              persist((p) => ({ ...p, autoOrders: next }));
              refreshSnap();
            }
          }}
          onSetCameraMode={(mode) => {
            setCameraMode(mode);
            sceneRef.current?.setCameraMode(mode);
          }}
          onResetPan={() => {
            sceneRef.current?.resetPan();
            setShowResetPan(false);
          }}
          onCycleQuality={() => handleSetQuality(save.quality === 'low' ? 'medium' : save.quality === 'medium' ? 'high' : 'low')}
          onToggleBattleTheme={handleToggleBattleTheme}
          onCycleDamageNumbers={handleCycleDamageNumbers}
          onCycleOrientation={handleCycleOrientation}
          onCycleAudioMode={handleCycleAudioMode}
          onFullscreenLandscape={() => {
            toggleDesktopFullscreen();
            setShowBattleMenu(false);
          }}
          onOpenGuide={() => {
            setShowBattleMenu(false);
            setShowGuide(true);
          }}
          onExitToTitle={exitToTitle}
        />
      )}

      {showGuide && (
        <GuidePage
          inBattle={true}
          onClose={() => setShowGuide(false)}
          onPreviewSound={handlePreviewSound}
        />
      )}
    </div>
  );
};
