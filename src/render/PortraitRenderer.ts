import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { UnitDefinition } from '../core/types';
import { ModelRegistry } from './ModelRegistry';

/**
 * Generates crisp transparent 128×128 hero-angle portrait dataURLs directly from
 * the real loaded 3D GLBs (including compound rider+mount units) using a single
 * temporary offscreen WebGLRenderer that is immediately torn down afterwards so
 * runtime always keeps exactly 1 active WebGL context.
 */
export function renderUnitPortraits(
  registry: ModelRegistry,
  units: UnitDefinition[],
): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof document === 'undefined') return out;

  const size = 128;
  let renderer: THREE.WebGLRenderer | null = null;
  let envTarget: THREE.WebGLRenderTarget | null = null;

  try {
    renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'default',
    });
    renderer.setSize(size, size, false);
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.96;
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const env = new RoomEnvironment();
      envTarget = pmrem.fromScene(env, 0.04);
      scene.environment = envTarget.texture;
      scene.environmentIntensity = 0.55;
      env.dispose();
      pmrem.dispose();
    } catch {
      // Optional IBL
    }

    const hemi = new THREE.HemisphereLight('#cbd5e1', '#1e293b', 0.65);
    const key = new THREE.DirectionalLight('#fff5e6', 1.75);
    key.position.set(3.2, 4.4, 4.5);
    const rim = new THREE.DirectionalLight('#38bdf8', 0.95);
    rim.position.set(-3.4, 2.5, -2.5);
    scene.add(hemi, key, rim);

    const cam = new THREE.PerspectiveCamera(32, 1, 0.1, 40);
    const box = new THREE.Box3();
    const center = new THREE.Vector3();
    const sz = new THREE.Vector3();

    for (const def of units) {
      if (!registry.isReady(def.modelId)) continue;
      const inst = registry.instantiate(def.modelId, def.accentColor, false);
      // 3/4 hero turn facing slightly toward viewer-right
      inst.root.rotation.y = Math.PI * 0.22;
      scene.add(inst.root);
      inst.root.updateMatrixWorld(true);

      // Measure approximate visual bounds via manifest height for skinned safety
      const h = Math.max(0.8, inst.height);
      const isBeastOrAir = def.role === 'cavalry' || def.role === 'air' || def.role === 'boss' || def.modelId.includes('bull') || def.modelId.includes('spider');
      box.setFromObject(inst.root);
      if (!box.isEmpty() && Number.isFinite(box.max.y) && box.max.y - box.min.y > 0.2 && box.max.y - box.min.y < 12) {
        box.getCenter(center);
        box.getSize(sz);
      } else {
        center.set(0, h * 0.52, 0);
        sz.set(h * 0.72, h, h * 0.72);
      }

      // Frame upper body for tall humanoids, full silhouette for dragons/mechs/cavalry
      const focusY = isBeastOrAir ? Math.max(0.4, h * 0.48) : Math.max(0.55, h * 0.62);
      const frameH = isBeastOrAir ? Math.max(h * 0.92, sz.x * 0.72) : h * 0.66;
      const dist = (frameH * 0.5) / Math.tan(THREE.MathUtils.degToRad(16)) * 1.18;

      cam.position.set(center.x * 0.15 + 0.12, focusY + dist * 0.14, dist);
      cam.lookAt(0, focusY, 0);

      // Pose slightly into idle frame if clips exist
      if (inst.mixers.length > 0 && inst.clips['idle']?.length) {
        for (const a of inst.clips['idle']) a.play();
        for (const m of inst.mixers) m.update(0.15);
      }

      renderer.clear();
      renderer.render(scene, cam);
      out[def.id] = renderer.domElement.toDataURL('image/png');

      scene.remove(inst.root);
      for (const m of inst.mixers) m.stopAllAction();
      for (const mat of inst.materials) mat.dispose();
    }
  } catch {
    // Gracefully fall back to emoji icons if offscreen WebGL fails
  } finally {
    envTarget?.dispose();
    if (renderer) {
      try {
        renderer.forceContextLoss();
      } catch {
        // Ignore
      }
      renderer.dispose();
    }
  }

  return out;
}
