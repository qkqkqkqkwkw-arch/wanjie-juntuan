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
  smoothOrganic: boolean;
}

const ORGANIC_SMOOTH_IDS = new Set([
  'war_bull',
  'demon_bull',
  'holy_dragon',
  'abyss_dragon',
  'calamity_dragon',
  'frost_dragon',
  'behemoth',
  'horned_triceratops',
  'velociraptor',
  'giant_wasp',
  'dread_bat',
  'plague_slime',
  'spider',
  'horse_white',
  'horse_dark',
  'wolf',
]);

/**
 * Computes crease-aware smooth vertex normals across co-located vertices
 * without touching position, uv, skinIndex, skinWeight, index, or groups.
 */
function smoothCreasedNormals(geo: THREE.BufferGeometry, creaseCos = 0.42): void {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!pos || pos.count < 3) return;
  if (!geo.boundingBox) geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const diag = bb ? bb.min.distanceTo(bb.max) : 1;
  const eps = Math.max(1e-4, diag * 0.0005);
  const invEps = 1 / eps;

  const count = pos.count;
  const accum = new Float32Array(count * 3);
  const idx = geo.index;
  const triCount = idx ? idx.count / 3 : Math.floor(count / 3);

  const ax = new THREE.Vector3();
  const bx = new THREE.Vector3();
  const cx = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const fn = new THREE.Vector3();

  for (let t = 0; t < triCount; t++) {
    const i0 = idx ? idx.getX(t * 3) : t * 3;
    const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
    ax.fromBufferAttribute(pos, i0);
    bx.fromBufferAttribute(pos, i1);
    cx.fromBufferAttribute(pos, i2);
    ab.subVectors(bx, ax);
    ac.subVectors(cx, ax);
    fn.crossVectors(ab, ac); // Area-weighted face normal
    const fLen = fn.lengthSq();
    if (fLen < 1e-18) continue;
    accum[i0 * 3] += fn.x; accum[i0 * 3 + 1] += fn.y; accum[i0 * 3 + 2] += fn.z;
    accum[i1 * 3] += fn.x; accum[i1 * 3 + 1] += fn.y; accum[i1 * 3 + 2] += fn.z;
    accum[i2 * 3] += fn.x; accum[i2 * 3 + 1] += fn.y; accum[i2 * 3 + 2] += fn.z;
  }

  // Unit reference normal per vertex
  const unit = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const x = accum[i * 3];
    const y = accum[i * 3 + 1];
    const z = accum[i * 3 + 2];
    const len = Math.hypot(x, y, z) || 1;
    unit[i * 3] = x / len;
    unit[i * 3 + 1] = y / len;
    unit[i * 3 + 2] = z / len;
  }

  // Quantized position hash buckets (keeps sharp horns/armor creases crisp)
  const buckets = new Map<string, number[]>();
  for (let i = 0; i < count; i++) {
    const key = `${Math.round(pos.getX(i) * invEps)},${Math.round(pos.getY(i) * invEps)},${Math.round(pos.getZ(i) * invEps)}`;
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(i);
  }

  const out = new Float32Array(count * 3);
  for (const list of buckets.values()) {
    for (let a = 0; a < list.length; a++) {
      const ia = list[a];
      const uax = unit[ia * 3];
      const uay = unit[ia * 3 + 1];
      const uaz = unit[ia * 3 + 2];
      let sx = accum[ia * 3];
      let sy = accum[ia * 3 + 1];
      let sz = accum[ia * 3 + 2];
      for (let b = 0; b < list.length; b++) {
        if (a === b) continue;
        const ib = list[b];
        const dot = uax * unit[ib * 3] + uay * unit[ib * 3 + 1] + uaz * unit[ib * 3 + 2];
        if (dot >= creaseCos) {
          sx += accum[ib * 3];
          sy += accum[ib * 3 + 1];
          sz += accum[ib * 3 + 2];
        }
      }
      const len = Math.hypot(sx, sy, sz) || 1;
      out[ia * 3] = sx / len;
      out[ia * 3 + 1] = sy / len;
      out[ia * 3 + 2] = sz / len;
    }
  }
  geo.setAttribute('normal', new THREE.BufferAttribute(out, 3));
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
            if (ORGANIC_SMOOTH_IDS.has(id)) {
              smoothCreasedNormals(mesh.geometry, 0.42);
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
          ? entry.groundMinY
          : (box.isEmpty() ? 0 : box.min.y);
        const normScale = entry.targetHeight / rawH;
        const cached: CachedGltf = {
          gltf,
          normScale,
          groundOffsetY: -minY * normScale,
          actualHeight: entry.targetHeight,
          yawOffset: entry.yawOffset ?? 0,
          smoothOrganic: ORGANIC_SMOOTH_IDS.has(id),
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
    return this.buildFromCached(cached, castShadow, accentColor);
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
    const mountInst = this.buildFromCached(mountCached, castShadow, accentColor);
    const riderInst = this.buildFromCached(riderCached, castShadow, accentColor);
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

  private buildFromCached(cached: CachedGltf, castShadow: boolean, accentColor?: string): InstantiatedModel {
    const clone = SkeletonUtils.clone(cached.gltf.scene);
    clone.scale.setScalar(cached.normScale);
    clone.position.y = cached.groundOffsetY;
    if (cached.yawOffset) {
      clone.rotation.y = cached.yawOffset;
    }

    const tintCol = accentColor ? new THREE.Color(accentColor) : null;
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
              cm.roughness = Math.max(0.24, Math.min(0.82, cm.roughness ?? 0.45));
              cm.envMapIntensity = 0.65;
              if (cached.smoothOrganic && cm.flatShading) {
                cm.flatShading = false;
                cm.needsUpdate = true;
              }
              if (cm.name.toLowerCase().includes('lavacore')) {
                cm.color.setHex(0xff4a10);
                cm.emissive.setHex(0xff2c08);
                cm.emissiveIntensity = 3.2;
              } else if (tintCol) {
                cm.color.lerp(tintCol, 0.16);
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
