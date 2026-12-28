import { PersistentSave } from '../core/types';

const STORAGE_KEY = 'wanjie_juntuan_save_v1';

export function createDefaultSave(): PersistentSave {
  return {
    version: 4,
    essence: 160, // generous starter essence so players can test talents right away
    talentRanks: {},
    bestStage: 1,
    endlessBestWave: 0,
    endlessBestKills: 0,
    totalKills: 0,
    totalFusions: 0,
    unlockedCodex: [],
    lastFaction: 'mixed',
    quality: 'high',
    muted: false,
    audioMode: 'full',
    orientationMode: 'auto',
    battleTheme: 'epic',
    damageNumbers: 'minimal',
    autoOrders: true,
  };
}

/**
 * Abstract persistence adapter interface.
 * Phase 1 uses LocalStorage + import/export save codes.
 * Phase 2 can drop in FirestoreSaveAdapter without modifying any game or UI code.
 */
export interface SaveAdapter {
  load(): PersistentSave;
  save(data: PersistentSave): void;
  exportCode(data: PersistentSave): string;
  importCode(code: string): PersistentSave | null;
  reset(): PersistentSave;
}

export class LocalStorageSaveAdapter implements SaveAdapter {
  load(): PersistentSave {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultSave();
      const parsed = JSON.parse(raw) as Partial<PersistentSave>;
      const merged: PersistentSave = { ...createDefaultSave(), ...parsed };
      if ((parsed.version ?? 1) < 4) {
        merged.version = 4;
        merged.quality = 'high';
        merged.battleTheme = 'epic';
        merged.damageNumbers = 'minimal';
        merged.autoOrders = true;
        if (!merged.orientationMode) merged.orientationMode = 'auto';
        this.save(merged);
      }
      return merged;
    } catch {
      return createDefaultSave();
    }
  }

  save(data: PersistentSave): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Ignore quota errors on restricted mobile browsers
    }
  }

  exportCode(data: PersistentSave): string {
    const json = JSON.stringify(data);
    return btoa(unescape(encodeURIComponent(json)));
  }

  importCode(code: string): PersistentSave | null {
    try {
      const json = decodeURIComponent(escape(atob(code.trim())));
      const parsed = JSON.parse(json) as Partial<PersistentSave>;
      if (typeof parsed.essence !== 'number') return null;
      const merged: PersistentSave = { ...createDefaultSave(), ...parsed };
      this.save(merged);
      return merged;
    } catch {
      return null;
    }
  }

  reset(): PersistentSave {
    const fresh = createDefaultSave();
    this.save(fresh);
    return fresh;
  }
}

export const saveAdapter: SaveAdapter = new LocalStorageSaveAdapter();
