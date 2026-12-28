import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { UnitDefinition } from '../core/types';
import { ModelRegistry } from './ModelRegistry';
import { createInstancedPortraitPreview, isInstancedLegionUnit } from './LegionInstancedRenderer';

/**
 * Generates crisp transparent 128×128 hero-angle portrait dataURLs matching the live
 * battlefield rendering: sculpted GPU-legion previews for regiments and GLB rigs
 * for Titans/Dragons/Bulls/Mechs. Immediately tears down its offscreen WebGL context.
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
    renderer.toneMappingExposure = 1.0;
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const env = new RoomEnvironment();
      envTarget = pmrem.fromScene(env, 0.04);
      scene.environment = envTarget.texture;
      scene.environmentIntensity = 0.62;
      env.dispose();
      pmrem.dispose();
    } catch {
      // Optional IBL
    }

    const hemi = new THREE.HemisphereLight('#e2e8f0', '#1e293b', 0.72);
    const key = new THREE.DirectionalLight('#fff5e6', 1.9);
    key.position.set(3.2, 4.4, 4.5);
    const rim = new THREE.DirectionalLight('#cbd5e1', 1.15);
    rim.position.set(-3.4, 2.5, -2.5);
    const fill = new THREE.DirectionalLight('#94a3b8', 0.65);
    fill.position.set(0, -2.0, 3.8);
    scene.add(hemi, key, rim, fill);

    const cam = new THREE.PerspectiveCamera(34, 1, 0.1, 40);
    const box = new THREE.Box3();
    const center = new THREE.Vector3();
    const sz = new THREE.Vector3();

    for (const def of units) {
      if (isInstancedLegionUnit(def.modelId)) {
        const preview = createInstancedPortraitPreview(def);
        preview.rotation.y = Math.PI * 0.24;
        scene.add(preview);
        preview.updateMatrixWorld(true);
        box.setFromObject(preview);
        box.getCenter(center);
        box.getSize(sz);
        const span = Math.max(sz.y * 0.96, sz.x * 0.85, 1.3);
        const dist = (span * 0.5) / Math.tan(THREE.MathUtils.degToRad(17)) * 1.18;
        cam.position.set(center.x + 0.15, center.y + dist * 0.22, center.z + dist);
        cam.lookAt(center.x, center.y, center.z);
        renderer.clear();
        renderer.render(scene, cam);
        out[def.id] = renderer.domElement.toDataURL('image/png');
        scene.remove(preview);
        preview.traverse((c) => {
          const m = c as THREE.Mesh;
          if (m.isMesh) {
            m.geometry?.dispose();
            if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
            else m.material?.dispose();
          }
        });
        continue;
      }

      if (!registry.isReady(def.modelId)) continue;
      const inst = registry.instantiate(def.modelId, def.accentColor, false);
      inst.root.rotation.y = Math.PI * 0.22;
      scene.add(inst.root);
      inst.root.updateMatrixWorld(true);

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

      const focusY = isBeastOrAir ? Math.max(0.4, h * 0.48) : Math.max(0.55, h * 0.62);
      const frameH = isBeastOrAir ? Math.max(h * 0.92, sz.x * 0.72) : h * 0.66;
      const dist = (frameH * 0.5) / Math.tan(THREE.MathUtils.degToRad(17)) * 1.18;

      cam.position.set(center.x * 0.15 + 0.12, focusY + dist * 0.16, dist);
      cam.lookAt(0, focusY, 0);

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
