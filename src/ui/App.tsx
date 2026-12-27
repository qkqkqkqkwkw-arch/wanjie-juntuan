import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BattleEngine } from '../core/battleEngine';
import { BattleSnapshot, CameraMode, FactionId, PersistentSave, QualityTier } from '../core/types';
import { ALL_TALENTS } from '../data/races';
import { UNIT_LIST } from '../data/units';
import { STAGE_MAP } from '../data/stages';
import { ModelRegistry } from '../render/ModelRegistry';
import { BattleScene, FloatingTextScreen } from '../render/BattleScene';
import { AudioManager } from '../render/AudioManager';
import { saveAdapter } from '../services/saveAdapter';
import { TitleScreen } from './TitleScreen';
import { TopHud } from './TopHud';
import { CommandDock } from './CommandDock';
import { FloatingOverlay } from './FloatingOverlay';
import { UnitInspectorModal } from './UnitInspectorModal';
import { EraChoiceModal } from './EraChoiceModal';

export const App: React.FC = () => {
  const [save, setSave] = useState<PersistentSave>(() => saveAdapter.load());
  const [screen, setScreen] = useState<'title' | 'battle'>('title');
  const [selectedFaction, setSelectedFaction] = useState<FactionId>(() => saveAdapter.load().lastFaction);
  const [selectedStage, setSelectedStage] = useState<number>(1);
  const [loadProgress, setLoadProgress] = useState(0);
  const [modelsReady, setModelsReady] = useState(false);

  const [snap, setSnap] = useState<BattleSnapshot | null>(null);
  const [floaters, setFloaters] = useState<FloatingTextScreen[]>([]);
  const [cameraMode, setCameraMode] = useState<CameraMode>('follow');
  const [inspectId, setInspectId] = useState<string | null>(null);

  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<BattleEngine | null>(null);
  const sceneRef = useRef<BattleScene | null>(null);
  const registryRef = useRef<ModelRegistry | null>(null);
  const audioRef = useRef<AudioManager | null>(null);
  const saveRecordedRef = useRef(false);

  // Initialize shared registry & audio, preload GLB assets in background immediately
  useEffect(() => {
    const registry = new ModelRegistry();
    const audio = new AudioManager();
    audio.muted = save.muted;
    registryRef.current = registry;
    audioRef.current = audio;

    const modelIds = new Set<string>([
      'fortress_ally', 'fortress_enemy', 'mountain', 'pine_group', 'rock_group',
      'drop_gold', 'drop_soul', 'drop_core', 'drop_rune', 'skeleton_minion',
      ...UNIT_LIST.map((u) => u.modelId),
    ]);
    registry.preloadList(Array.from(modelIds), (done, total) => {
      setLoadProgress(total > 0 ? done / total : 1);
    }).then(() => {
      setModelsReady(true);
      sceneRef.current?.rebuildProps();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const persist = useCallback((updater: (prev: PersistentSave) => PersistentSave) => {
    setSave((prev) => {
      const next = updater(prev);
      saveAdapter.save(next);
      return next;
    });
  }, []);

  // Mount Three.js scene when entering battle
  useEffect(() => {
    if (screen !== 'battle' || !canvasHostRef.current || !registryRef.current || !audioRef.current) return;
    const host = canvasHostRef.current;
    const engine = new BattleEngine({ stageId: selectedStage, faction: selectedFaction, save });
    engineRef.current = engine;
    saveRecordedRef.current = false;

    const battleScene = new BattleScene(host, registryRef.current, audioRef.current, {
      quality: save.quality,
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

      engine.step(dt);
      battleScene.sync(engine, dt);

      hudAccum += dt;
      if (hudAccum >= 0.1) {
        hudAccum = 0;
        const nextSnap = engine.getSnapshot();
        setSnap(nextSnap);
        if ((nextSnap.status === 'victory' || nextSnap.status === 'defeat') && !saveRecordedRef.current) {
          saveRecordedRef.current = true;
          persist((prev) => ({
            ...prev,
            essence: prev.essence + nextSnap.earnedEssence,
            totalKills: prev.totalKills + nextSnap.kills,
            totalFusions: prev.totalFusions + nextSnap.totalFusionsThisRun,
            bestStage: nextSnap.status === 'victory' && !nextSnap.isEndless ? Math.max(prev.bestStage, nextSnap.stageId) : prev.bestStage,
            endlessBestWave: nextSnap.isEndless ? Math.max(prev.endlessBestWave, nextSnap.waveIndex) : prev.endlessBestWave,
            endlessBestKills: nextSnap.isEndless ? Math.max(prev.endlessBestKills, nextSnap.kills) : prev.endlessBestKills,
            lastFaction: selectedFaction,
          }));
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
  }, [screen, selectedStage, selectedFaction]);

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

  const handleToggleMute = () => {
    const nextMuted = !save.muted;
    if (audioRef.current) audioRef.current.muted = nextMuted;
    persist((prev) => ({ ...prev, muted: nextMuted }));
  };

  const refreshSnap = () => {
    if (engineRef.current) setSnap(engineRef.current.getSnapshot());
  };

  if (screen === 'title') {
    return (
      <TitleScreen
        save={save}
        selectedFaction={selectedFaction}
        selectedStage={selectedStage}
        loadingProgress={loadProgress}
        modelsReady={modelsReady}
        onSelectFaction={(f) => { setSelectedFaction(f); persist((p) => ({ ...p, lastFaction: f })); }}
        onSelectStage={setSelectedStage}
        onBuyTalent={handleBuyTalent}
        onSetQuality={handleSetQuality}
        onExportSave={() => saveAdapter.exportCode(save)}
        onImportSave={(code) => {
          const imported = saveAdapter.importCode(code);
          if (!imported) return false;
          setSave(imported);
          setSelectedFaction(imported.lastFaction);
          return true;
        }}
        onStart={() => {
          audioRef.current?.unlock();
          setInspectId(null);
          setScreen('battle');
        }}
      />
    );
  }

  return (
    <div className="app-shell">
      {snap && (
        <TopHud
          snap={snap}
          cameraMode={cameraMode}
          quality={save.quality}
          muted={save.muted}
          onUpgradeEra={() => { engineRef.current?.triggerEraUpgrade(); refreshSnap(); }}
          onToggleSpeed={() => {
            if (engineRef.current) {
              engineRef.current.speedMult = engineRef.current.speedMult === 1 ? 2 : 1;
              refreshSnap();
            }
          }}
          onToggleAutoSpawn={() => {
            if (engineRef.current) {
              engineRef.current.autoSpawn = !engineRef.current.autoSpawn;
              refreshSnap();
            }
          }}
          onToggleAutoMerge={() => {
            if (engineRef.current) {
              engineRef.current.autoMerge = !engineRef.current.autoMerge;
              refreshSnap();
            }
          }}
          onCycleCamera={() => {
            const next: CameraMode = cameraMode === 'follow' ? 'overview' : cameraMode === 'overview' ? 'hero' : 'follow';
            setCameraMode(next);
            sceneRef.current?.setCameraMode(next);
          }}
          onCycleQuality={() => handleSetQuality(save.quality === 'low' ? 'medium' : save.quality === 'medium' ? 'high' : 'low')}
          onToggleMute={handleToggleMute}
          onPauseMenu={() => { setInspectId(null); setScreen('title'); }}
        />
      )}

      <div className="battlefield-wrap">
        <div ref={canvasHostRef} className="battlefield-canvas" />
        {snap && (
          <FloatingOverlay
            snap={snap}
            floaters={floaters}
            onMeteor={() => { audioRef.current?.unlock(); engineRef.current?.castMeteorStrike(); refreshSnap(); }}
            onRally={() => { audioRef.current?.unlock(); engineRef.current?.castHolyRally(); refreshSnap(); }}
            onCollectAll={() => { audioRef.current?.unlock(); engineRef.current?.collectAllDrops(); refreshSnap(); }}
            onRestart={() => {
              setInspectId(null);
              setScreen('title');
              setTimeout(() => setScreen('battle'), 30);
            }}
            onExit={() => { setInspectId(null); setScreen('title'); }}
          />
        )}
      </div>

      {snap && (
        <CommandDock
          snap={snap}
          onSummon={(id) => { audioRef.current?.unlock(); engineRef.current?.summonUnit(id); refreshSnap(); }}
          onMerge={(id) => { audioRef.current?.unlock(); engineRef.current?.mergeEliteUnit(id); refreshSnap(); }}
          onUpgrade={(id) => { engineRef.current?.upgradeUnitStar(id); refreshSnap(); }}
          onFuse={(rid) => { audioRef.current?.unlock(); engineRef.current?.triggerFusion(rid); refreshSnap(); }}
          onInspect={(id) => setInspectId(id)}
          onSwapLoadout={(idx, uid) => { engineRef.current?.setLoadoutSlot(idx, uid); refreshSnap(); }}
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
          onClose={() => setInspectId(null)}
          onUpgrade={(id) => { engineRef.current?.upgradeUnitStar(id); refreshSnap(); }}
          onEquipRune={(id, rid) => { engineRef.current?.equipRune(id, rid); refreshSnap(); }}
          onUnequipRune={(id, rid) => { engineRef.current?.unequipRune(id, rid); refreshSnap(); }}
        />
      )}
    </div>
  );
};
