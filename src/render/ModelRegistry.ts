import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

export interface ModelManifestEntry {
  file: string;
  bytes: number;
  tris: number;
  rawHeight: number;
  rawWidth: number;
  rawDepth: number;
  groundMinY: number;
  targetHeight: number;
  actions: string[];
  yawOffset?: number;
  source: string;
  note: string;
}

export interface CompoundEntry {
  mountModel: string;
  riderModel: string;
  riderOffsetY: number;
  riderOffsetZ: number;
  riderScale: number;
  targetHeight: number;
}

export interface ModelManifest {
  version: number;
  totalBytes: number;
  models: Record<string, ModelManifestEntry>;
  compounds: Record<string, CompoundEntry>;
}

export interface InstantiatedModel {
  root: THREE.Group;
  mixers: THREE.AnimationMixer[];
  clips: Record<string, THREE.AnimationAction[]>;
  materials: THREE.MeshStandardMaterial[];
  height: number;
}

interface CachedGltf {
  gltf: GLTF;
  normScale: number;
  groundOffsetY: number;
  actualHeight: number;
  yawOffset: number;
}

function normalizeClipSlot(rawName: string): string | null {
  const low = rawName.toLowerCase();
  if (low.startsWith('idle')) return 'idle';
  if (low.startsWith('move') || low.startsWith('run') || low.startsWith('walk')) return 'move';
  if (low.startsWith('attack')) return 'attack';
  if (low.startsWith('death') || low.startsWith('die')) return 'death';
  return null;
}

export class ModelRegistry {
  private loader = new GLTFLoader();
  private manifest: ModelManifest | null = null;
  private cache = new Map<string, CachedGltf>();
  private loading = new Map<string, Promise<CachedGltf | null>>();
  private baseUrl: string;

  constructor() {
    this.baseUrl = `${import.meta.env.BASE_URL}models/`;
  }

  public async loadManifest(): Promise<ModelManifest | null> {
    if (this.manifest) return this.manifest;
    try {
      const res = await fetch(`${this.baseUrl}manifest.json`);
      if (!res.ok) return null;
      this.manifest = (await res.json()) as ModelManifest;
      return this.manifest;
    } catch {
      return null;
    }
  }

  public getManifest(): ModelManifest | null {
    return this.manifest;
  }

  public async preloadList(ids: string[], onProgress?: (done: number, total: number) => void): Promise<void> {
    await this.loadManifest();
    const expanded = new Set<string>();
    for (const id of ids) {
      const comp = this.manifest?.compounds[id];
      if (comp) {
        expanded.add(comp.mountModel);
        expanded.add(comp.riderModel);
      } else if (this.manifest?.models[id]) {
        expanded.add(id);
      }
    }
    const list = Array.from(expanded);
    let done = 0;
    await Promise.all(
      list.map(async (id) => {
        await this.loadSingle(id);
        done++;
        onProgress?.(done, list.length);
      }),
    );
  }

  public loadSingle(id: string): Promise<CachedGltf | null> {
    if (this.cache.has(id)) return Promise.resolve(this.cache.get(id)!);
    if (this.loading.has(id)) return this.loading.get(id)!;

    const p = (async () => {
      const manifest = await this.loadManifest();
      const entry = manifest?.models[id];
      if (!entry) return null;
      try {
        const gltf = await this.loader.loadAsync(`${this.baseUrl}${entry.file}`);
        // Measure true mesh bounds (ignoring invisible helpers/bones)
        gltf.scene.updateMatrixWorld(true);
        const box = new THREE.Box3();
        let hasSkinned = false;
        gltf.scene.traverse((child) => {
          const mesh = child as THREE.Mesh;
          if (mesh.isMesh && mesh.geometry) {
            const matName = !Array.isArray(mesh.material) ? (mesh.material?.name ?? '').toLowerCase() : '';
            if (mesh.name.toLowerCase().startsWith('icosphere') && !matName.includes('lavacore') && mesh.parent?.name !== 'AbyssCoreOrb') {
              mesh.visible = false;
              return;
            }
            if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
              hasSkinned = true;
            }
            if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
            const gb = mesh.geometry.boundingBox;
            if (gb && !gb.isEmpty()) {
              const worldBox = gb.clone().applyMatrix4(mesh.matrixWorld);
              box.union(worldBox);
            }
          }
        });
        // Quaternius skinned GLBs carry Armature scale=(100..300) while raw vertex coords are already in world meters,
        // so applying matrixWorld to un-skinned geometry shrinks mounts/beasts 100x-610x. Use Blender's evaluated bounds instead.
        const useManifestBounds = hasSkinned && entry.rawHeight > 0;
        const rawH = useManifestBounds
          ? entry.rawHeight
          : (box.isEmpty() ? (entry.rawHeight || 1) : Math.max(0.05, box.max.y - box.min.y));
        const minY = useManifestBounds
          ? (id === 'ranger' ? Math.max(-0.04, entry.groundMinY) : entry.groundMinY)
          : (box.isEmpty() ? 0 : box.min.y);
        const normScale = entry.targetHeight / rawH;
        const cached: CachedGltf = {
          gltf,
          normScale,
          groundOffsetY: -minY * normScale,
          actualHeight: entry.targetHeight,
          yawOffset: entry.yawOffset ?? 0,
        };
        this.cache.set(id, cached);
        return cached;
      } catch {
        return null;
      }
    })();

    this.loading.set(id, p);
    return p;
  }

  public instantiate(modelId: string, accentColor: string, castShadow = true): InstantiatedModel {
    const comp = this.manifest?.compounds[modelId];
    if (comp) {
      return this.instantiateCompound(comp, accentColor, castShadow);
    }
    const cached = this.cache.get(modelId);
    if (!cached) {
      // Kick off background load for next spawn, return crisp stylized fallback now
      this.loadSingle(modelId);
      return this.createFallback(accentColor);
    }
    return this.buildFromCached(cached, castShadow);
  }

  private instantiateCompound(comp: CompoundEntry, accentColor: string, castShadow: boolean): InstantiatedModel {
    const mountCached = this.cache.get(comp.mountModel);
    const riderCached = this.cache.get(comp.riderModel);
    if (!mountCached || !riderCached) {
      this.loadSingle(comp.mountModel);
      this.loadSingle(comp.riderModel);
      return this.createFallback(accentColor);
    }

    const root = new THREE.Group();
    const mountInst = this.buildFromCached(mountCached, castShadow);
    const riderInst = this.buildFromCached(riderCached, castShadow);
    riderInst.root.scale.setScalar(comp.riderScale);
    riderInst.root.position.set(0, comp.riderOffsetY, comp.riderOffsetZ);

    root.add(mountInst.root);
    root.add(riderInst.root);

    const clips: Record<string, THREE.AnimationAction[]> = {};
    for (const key of new Set([...Object.keys(mountInst.clips), ...Object.keys(riderInst.clips)])) {
      clips[key] = [...(mountInst.clips[key] ?? []), ...(riderInst.clips[key] ?? [])];
    }

    return {
      root,
      mixers: [...mountInst.mixers, ...riderInst.mixers],
      clips,
      materials: [...mountInst.materials, ...riderInst.materials],
      height: comp.targetHeight,
    };
  }

  private buildFromCached(cached: CachedGltf, castShadow: boolean): InstantiatedModel {
    const clone = SkeletonUtils.clone(cached.gltf.scene);
    clone.scale.setScalar(cached.normScale);
    clone.position.y = cached.groundOffsetY;
    if (cached.yawOffset) {
      clone.rotation.y = cached.yawOffset;
    }

    const materials: THREE.MeshStandardMaterial[] = [];
    clone.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (mesh.isMesh) {
        const matName = !Array.isArray(mesh.material) ? (mesh.material?.name ?? '').toLowerCase() : '';
        if (mesh.name.toLowerCase().startsWith('icosphere') && !matName.includes('lavacore') && mesh.parent?.name !== 'AbyssCoreOrb') {
          mesh.visible = false;
          return;
        }
        mesh.castShadow = castShadow;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        if (mesh.material) {
          const origList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          const clonedList = origList.map((m) => {
            const cm = m.clone() as THREE.MeshStandardMaterial;
            if (cm.isMeshStandardMaterial) {
              cm.roughness = Math.min(0.85, cm.roughness ?? 0.55);
              if (cm.name.toLowerCase().includes('lavacore')) {
                cm.color.setHex(0xff3b00);
                cm.emissive.setHex(0xff2200);
                cm.emissiveIntensity = 1.25;
              }
              materials.push(cm);
            }
            return cm;
          });
          mesh.material = Array.isArray(mesh.material) ? clonedList : clonedList[0];
        }
      }
    });

    const root = new THREE.Group();
    root.add(clone);

    const mixers: THREE.AnimationMixer[] = [];
    const clips: Record<string, THREE.AnimationAction[]> = {};
    const anims = cached.gltf.animations;
    if (anims && anims.length > 0) {
      const mixer = new THREE.AnimationMixer(clone);
      mixers.push(mixer);
      for (const clip of anims) {
        const slot = normalizeClipSlot(clip.name);
        if (!slot) continue;
        const action = mixer.clipAction(clip);
        if (slot === 'death') {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
        } else if (slot === 'attack') {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = false;
        } else {
          action.setLoop(THREE.LoopRepeat, Infinity);
        }
        (clips[slot] ??= []).push(action);
      }
      // Flying units like dragons/bats often only ship idle+attack+death; alias idle -> move
      if (!clips['move'] && clips['idle']) {
        clips['move'] = clips['idle'];
      }
      const start = clips['move'] ?? clips['idle'] ?? [];
      for (const a of start) a.play();
    }

    return { root, mixers, clips, materials, height: cached.actualHeight };
  }

  private createFallback(accentColor: string): InstantiatedModel {
    const root = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.45, metalness: 0.35 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.9, 6, 12), mat);
    body.position.y = 0.85;
    body.castShadow = true;
    root.add(body);
    return { root, mixers: [], clips: {}, materials: [mat], height: 1.7 };
  }

  public isReady(modelId: string): boolean {
    const comp = this.manifest?.compounds[modelId];
    if (comp) return this.cache.has(comp.mountModel) && this.cache.has(comp.riderModel);
    return this.cache.has(modelId);
  }
}
