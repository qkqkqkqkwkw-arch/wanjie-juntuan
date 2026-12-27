import * as THREE from 'three';
import { ALLY_CASTLE_X, BattleEngine, ENEMY_CASTLE_X } from '../core/battleEngine';
import { CameraMode, QualityTier, StageDefinition } from '../core/types';
import { ModelRegistry } from './ModelRegistry';
import { UnitVisual } from './UnitVisual';
import { VfxManager } from './VfxManager';
import { AudioManager } from './AudioManager';

export interface FloatingTextScreen {
  id: number;
  x: number; // px
  y: number; // px
  text: string;
  color: string;
  scale: number;
  opacity: number;
  isCrit?: boolean;
}

interface FloatingWorldItem {
  id: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  gravity: number;
  text: string;
  color: string;
  scale: number;
  isCrit?: boolean;
  t: number;
  dur: number;
}

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export class BattleScene {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private registry: ModelRegistry;
  private vfx: VfxManager;
  public audio: AudioManager;

  private sunLight: THREE.DirectionalLight;
  private skyMat: THREE.ShaderMaterial | null = null;
  private farMountainMat: THREE.MeshStandardMaterial | null = null;
  private midMountainMat: THREE.MeshStandardMaterial | null = null;
  private allyCastleGroup = new THREE.Group();
  private enemyCastleGroup = new THREE.Group();
  private allyOrbRing: THREE.Mesh | null = null;
  private enemyOrbRing1: THREE.Mesh | null = null;
  private enemyOrbRing2: THREE.Mesh | null = null;
  private dustPoints: THREE.Points | null = null;
  private dustMat: THREE.PointsMaterial | null = null;
  private dustSpeeds: Float32Array | null = null;
  private visuals = new Map<number, UnitVisual>();
  private floaters: FloatingWorldItem[] = [];
  private floaterSeq = 1;

  public cameraMode: CameraMode = 'overview';
  private manualPanX = 0;
  private userZoom = 1.0;
  private currentFocusX = 0;
  private shakeAmp = 0;
  private hitstopTimer = 0;
  private prevAllyCastleHp = -1;
  private prevEnemyCastleHp = -1;
  private allyCastleShake = 0;
  private enemyCastleShake = 0;
  private quality: QualityTier = 'medium';
  private elapsed = 0;
  private lastWidth = 0;
  private lastHeight = 0;
  private resizeObserver: ResizeObserver | null = null;

  private raycaster = new THREE.Raycaster();
  private groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private pointerDownX = 0;
  private pointerMoved = false;
  private isDragging = false;
  private activePointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;

  private onTapGround?: (worldX: number, worldZ: number) => void;
  private onFloaters?: (items: FloatingTextScreen[]) => void;

  constructor(
    container: HTMLElement,
    registry: ModelRegistry,
    audio: AudioManager,
    opts?: {
      quality?: QualityTier;
      onTapGround?: (wx: number, wz: number) => void;
      onFloaters?: (items: FloatingTextScreen[]) => void;
    },
  ) {
    this.container = container;
    this.registry = registry;
    this.audio = audio;
    this.quality = opts?.quality ?? 'medium';
    this.onTapGround = opts?.onTapGround;
    this.onFloaters = opts?.onFloaters;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2('#1f2a44', 0.0056);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.lastWidth = w;
    this.lastHeight = h;
    const initialFov = w < h ? 46 : 38;
    this.camera = new THREE.PerspectiveCamera(initialFov, w / h, 0.5, 400);
    this.camera.position.set(0, 11, 34);

    this.renderer = new THREE.WebGLRenderer({ antialias: this.quality !== 'low', powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    this.renderer.shadowMap.enabled = this.quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.setSize(w, h);
    container.appendChild(this.renderer.domElement);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.container);
    }

    // Dramatic golden-hour 3-point lighting for strong unit figure-ground contrast
    const hemi = new THREE.HemisphereLight('#a5c8ff', '#2e241c', 1.15);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight('#ffe4b8', 2.35);
    this.sunLight.position.set(-22, 42, 34);
    this.sunLight.castShadow = this.quality !== 'low';
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.left = -46;
    this.sunLight.shadow.camera.right = 46;
    this.sunLight.shadow.camera.top = 22;
    this.sunLight.shadow.camera.bottom = -22;
    this.sunLight.shadow.camera.near = 4;
    this.sunLight.shadow.camera.far = 135;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.applyQuality(this.quality);

    const rim = new THREE.DirectionalLight('#60a5fa', 0.95);
    rim.position.set(22, 18, -26);
    this.scene.add(rim);

    this.buildSkyAndEnvironment();
    this.vfx = new VfxManager(this.scene, this.registry);
    this.bindInputEvents();
  }

  private makeRoadTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 1024;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    const rand = seededRand(1337);

    // Warm base road gradient with dark earthy shoulders blending into grass
    const bgGrad = ctx.createLinearGradient(0, 0, 0, c.height);
    bgGrad.addColorStop(0, '#363b2a');
    bgGrad.addColorStop(0.08, '#4e463a');
    bgGrad.addColorStop(0.2, '#625648');
    bgGrad.addColorStop(0.5, '#6a5d4e');
    bgGrad.addColorStop(0.8, '#625648');
    bgGrad.addColorStop(0.92, '#4e463a');
    bgGrad.addColorStop(1, '#363b2a');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, c.width, c.height);

    // Weathered staggered stone slabs with subtle mortar shadows & top highlights
    const rows = 6;
    const cols = 16;
    const rowH = (c.height - 32) / rows;
    const colW = c.width / cols;
    for (let r = 0; r < rows; r++) {
      const y = 16 + r * rowH;
      const offset = (r % 2) * (colW * 0.5);
      for (let col = -1; col <= cols; col++) {
        const x = col * colW + offset;
        const tone = 82 + Math.floor(rand() * 26);
        const warm = Math.floor(rand() * 10);
        ctx.fillStyle = 'rgba(20, 16, 12, 0.32)';
        ctx.fillRect(x + 2, y + 2, colW - 3, rowH - 3);
        ctx.fillStyle = `rgba(${tone + 12 + warm}, ${tone + 4}, ${tone - 8}, 0.72)`;
        ctx.fillRect(x + 3, y + 3, colW - 6, rowH - 6);
        ctx.fillStyle = 'rgba(255, 240, 210, 0.08)';
        ctx.fillRect(x + 3, y + 3, colW - 6, 3);
      }
    }

    // Gilded central battle lane runner with subtle ancient rune ticks
    const midGrad = ctx.createLinearGradient(0, 108, 0, 148);
    midGrad.addColorStop(0, 'rgba(245, 158, 11, 0)');
    midGrad.addColorStop(0.5, 'rgba(245, 158, 11, 0.32)');
    midGrad.addColorStop(1, 'rgba(245, 158, 11, 0)');
    ctx.fillStyle = midGrad;
    ctx.fillRect(0, 104, c.width, 48);

    ctx.strokeStyle = 'rgba(253, 230, 138, 0.24)';
    ctx.lineWidth = 2;
    for (let x = 24; x < c.width; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 120);
      ctx.lineTo(x + 12, 128);
      ctx.lineTo(x, 136);
      ctx.lineTo(x - 12, 128);
      ctx.closePath();
      ctx.stroke();
    }

    // Subtle flank dividers & earthy grit speckles
    ctx.fillStyle = 'rgba(255, 245, 220, 0.09)';
    ctx.fillRect(0, 56, c.width, 2);
    ctx.fillRect(0, 198, c.width, 2);
    for (let i = 0; i < 420; i++) {
      ctx.fillStyle = rand() < 0.5 ? 'rgba(20, 16, 12, 0.16)' : 'rgba(240, 224, 190, 0.10)';
      ctx.fillRect(rand() * c.width, rand() * c.height, 2 + rand() * 5, 2 + rand() * 3);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.repeat.set(6, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private makeGrassTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    const rand = seededRand(4242);

    ctx.fillStyle = '#2d4029';
    ctx.fillRect(0, 0, 512, 512);

    // Broad meadow mottling
    for (let i = 0; i < 240; i++) {
      const x = rand() * 512;
      const y = rand() * 512;
      const r = 18 + rand() * 44;
      const g = ctx.createRadialGradient(x, y, 2, x, y, r);
      const bright = rand() < 0.45;
      g.addColorStop(0, bright ? 'rgba(72, 102, 54, 0.24)' : 'rgba(28, 42, 24, 0.28)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fine grass flecks & warm soil specks
    for (let i = 0; i < 900; i++) {
      const x = rand() * 512;
      const y = rand() * 512;
      ctx.fillStyle = rand() < 0.16 ? 'rgba(138, 120, 76, 0.14)' : rand() < 0.55 ? 'rgba(90, 124, 62, 0.22)' : 'rgba(22, 34, 20, 0.24)';
      ctx.fillRect(x, y, 2 + rand() * 3, 2 + rand() * 6);
    }

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(20, 14);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildSkyAndEnvironment(): void {
    // Twilight gradient sky dome shader
    const skyGeo = new THREE.SphereGeometry(280, 24, 16);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color('#192a46') },
        horizonColor: { value: new THREE.Color('#d98a5f') },
      },
      vertexShader: `
        varying vec3 vPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        varying vec3 vPos;
        void main() {
          float h = normalize(vPos).y;
          float t = clamp(pow(max(h, 0.0), 0.5), 0.0, 1.0);
          vec3 col = mix(horizonColor, topColor, t);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.scene.add(new THREE.Mesh(skyGeo, this.skyMat));

    // Sun disc + double atmospheric halo sitting proudly over the mountain skyline
    const sunOuter = new THREE.Mesh(
      new THREE.CircleGeometry(34, 32),
      new THREE.MeshBasicMaterial({ color: '#f59e0b', transparent: true, opacity: 0.12, fog: false }),
    );
    sunOuter.position.set(-28, 22, -172);
    this.scene.add(sunOuter);

    const sunHalo = new THREE.Mesh(
      new THREE.CircleGeometry(19, 28),
      new THREE.MeshBasicMaterial({ color: '#fbbf24', transparent: true, opacity: 0.22, fog: false }),
    );
    sunHalo.position.set(-28, 22, -170);
    this.scene.add(sunHalo);

    const sunDisc = new THREE.Mesh(
      new THREE.CircleGeometry(9.5, 24),
      new THREE.MeshBasicMaterial({ color: '#fef3c7', transparent: true, opacity: 0.72, fog: false }),
    );
    sunDisc.position.set(-28, 22, -168);
    this.scene.add(sunDisc);

    // Subtle translucent sunset cloud ribbons framing the upper sky
    const cloudMat = new THREE.MeshBasicMaterial({
      color: '#f8d7b2',
      transparent: true,
      opacity: 0.12,
      fog: false,
      depthWrite: false,
    });
    const cloudDefs: Array<[number, number, number, number, number]> = [
      [-64, 31, -152, 58, 4.5],
      [-8, 36, -156, 72, 5.2],
      [48, 29, -150, 62, 4.2],
      [96, 35, -158, 52, 3.8],
    ];
    for (const [cx, cy, cz, cw, ch] of cloudDefs) {
      const band = new THREE.Mesh(new THREE.PlaneGeometry(cw, ch), cloudMat);
      band.position.set(cx, cy, cz);
      this.scene.add(band);
    }

    // Wide battlefield valley seamlessly dissolving into horizon fog
    const groundMat = new THREE.MeshStandardMaterial({
      map: this.makeGrassTexture(),
      roughness: 0.94,
      metalness: 0.03,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(320, 240), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    this.scene.add(ground);

    const roadMat = new THREE.MeshStandardMaterial({
      map: this.makeRoadTexture(),
      roughness: 0.88,
      metalness: 0.06,
    });
    const road = new THREE.Mesh(new THREE.PlaneGeometry(78, 13.6), roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.y = 0.01;
    road.receiveShadow = true;
    this.scene.add(road);

    // Stone lane borders matching tighter 64m arena
    const trimMat = new THREE.MeshStandardMaterial({ color: '#7a6c56', roughness: 0.82 });
    for (const zOff of [-7.0, 7.0]) {
      const border = new THREE.Mesh(new THREE.BoxGeometry(76, 0.28, 0.48), trimMat);
      border.position.set(0, 0.1, zOff);
      border.receiveShadow = true;
      this.scene.add(border);
    }

    // Six war-brazier + faction banner posts along the north curb
    const pillarMat = new THREE.MeshStandardMaterial({ color: '#57534e', roughness: 0.85, metalness: 0.1 });
    const poleMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.55, metalness: 0.5 });
    const flameMat = new THREE.MeshBasicMaterial({ color: '#fb923c' });
    const flameGlowMat = new THREE.MeshBasicMaterial({
      color: '#f59e0b',
      transparent: true,
      opacity: 0.30,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const allyBannerMat = new THREE.MeshStandardMaterial({ color: '#2563eb', roughness: 0.72, side: THREE.DoubleSide });
    const enemyBannerMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.72, side: THREE.DoubleSide });
    for (const tx of [-24, -14, -5, 5, 14, 24]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, 2.1, 6), pillarMat);
      post.position.set(tx, 1.05, -7.5);
      post.castShadow = true;
      this.scene.add(post);
      const brazier = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.22, 0.28, 6), pillarMat);
      brazier.position.set(tx, 2.18, -7.5);
      this.scene.add(brazier);
      const flame = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 8), flameMat);
      flame.position.set(tx, 2.46, -7.5);
      this.scene.add(flame);
      const halo = new THREE.Mesh(new THREE.SphereGeometry(0.60, 8, 8), flameGlowMat);
      halo.position.set(tx, 2.46, -7.5);
      this.scene.add(halo);

      const poleX = tx + (tx < 0 ? 1.05 : -1.05);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 3.4, 5), poleMat);
      pole.position.set(poleX, 1.7, -7.5);
      this.scene.add(pole);
      const pennant = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 1.5), tx < 0 ? allyBannerMat : enemyBannerMat);
      pennant.position.set(poleX + (tx < 0 ? 0.43 : -0.43), 2.65, -7.5);
      this.scene.add(pennant);
    }

    const midLine = new THREE.Mesh(
      new THREE.RingGeometry(2.4, 2.95, 36),
      new THREE.MeshBasicMaterial({ color: '#f59e0b', transparent: true, opacity: 0.40, side: THREE.DoubleSide }),
    );
    midLine.rotation.x = -Math.PI / 2;
    midLine.position.y = 0.025;
    this.scene.add(midLine);

    // Preallocated floating dust/ember particles across the valley (zero per-frame GC)
    const count = 85;
    const positions = new Float32Array(count * 3);
    const speeds = new Float32Array(count);
    const prng = seededRand(9001);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (prng() - 0.5) * 72;
      positions[i * 3 + 1] = 0.4 + prng() * 11.6;
      positions[i * 3 + 2] = -12 + prng() * 20;
      speeds[i] = 0.35 + prng() * 0.75;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.dustMat = new THREE.PointsMaterial({
      color: '#fde68a',
      size: 0.24,
      transparent: true,
      opacity: 0.48,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.dustPoints = new THREE.Points(dustGeo, this.dustMat);
    this.dustSpeeds = speeds;
    this.scene.add(this.dustPoints);

    this.allyCastleGroup.position.set(ALLY_CASTLE_X - 2.8, 0, 0);
    this.enemyCastleGroup.position.set(ENEMY_CASTLE_X + 2.6, 0, 0);
    this.scene.add(this.allyCastleGroup, this.enemyCastleGroup);
    this.rebuildProps();
  }

  public rebuildProps(): void {
    // Clear old fortresses & reload once manifest GLBs are ready
    this.allyCastleGroup.clear();
    this.enemyCastleGroup.clear();
    this.allyOrbRing = null;
    this.enemyOrbRing1 = null;
    this.enemyOrbRing2 = null;

    const allyFort = this.registry.instantiate('fortress_ally', '#3b82f6', this.quality !== 'low');
    allyFort.root.rotation.y = Math.PI / 2;
    allyFort.root.scale.setScalar(1.32);
    this.allyCastleGroup.add(allyFort.root);

    // Subtle sacred blue halo ring hovering over ally sanctuary
    const allyRingMat = new THREE.MeshBasicMaterial({
      color: '#60a5fa',
      transparent: true,
      opacity: 0.52,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.allyOrbRing = new THREE.Mesh(new THREE.TorusGeometry(2.5, 0.08, 8, 32), allyRingMat);
    this.allyOrbRing.rotation.x = Math.PI / 2;
    this.allyOrbRing.position.set(0, 5.2, 0);
    this.allyCastleGroup.add(this.allyOrbRing);

    const enemyFort = this.registry.instantiate('fortress_enemy', '#dc2626', this.quality !== 'low');
    enemyFort.root.rotation.y = -Math.PI / 2;
    enemyFort.root.scale.setScalar(1.48);
    this.enemyCastleGroup.add(enemyFort.root);

    // Measure actual LavaCore orb center so dual crossed rune rings frame the abyssal tower crystal accurately
    this.enemyCastleGroup.updateMatrixWorld(true);
    let orbCenter = new THREE.Vector3(0, 7.2, 0);
    let foundOrb = false;
    enemyFort.root.traverse((child) => {
      const m = child as THREE.Mesh;
      if (!m.isMesh) return;
      const matName = !Array.isArray(m.material) ? (m.material?.name ?? '').toLowerCase() : '';
      if (matName.includes('lavacore') || m.parent?.name === 'AbyssCoreOrb') {
        const b = new THREE.Box3().setFromObject(m);
        if (!b.isEmpty()) {
          b.getCenter(orbCenter);
          this.enemyCastleGroup.worldToLocal(orbCenter);
          foundOrb = true;
        }
      }
    });
    if (!foundOrb) {
      const fortBox = new THREE.Box3().setFromObject(enemyFort.root);
      if (!fortBox.isEmpty()) {
        orbCenter.set(0, fortBox.max.y - 0.8, 0);
      }
    }

    const rMat1 = new THREE.MeshBasicMaterial({
      color: '#f59e0b',
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const rMat2 = new THREE.MeshBasicMaterial({
      color: '#ef4444',
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.enemyOrbRing1 = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.08, 8, 28), rMat1);
    this.enemyOrbRing1.position.copy(orbCenter);
    this.enemyOrbRing1.rotation.set(Math.PI / 3, 0.4, 0);
    this.enemyOrbRing2 = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.065, 8, 28), rMat2);
    this.enemyOrbRing2.position.copy(orbCenter);
    this.enemyOrbRing2.rotation.set(-Math.PI / 3, -0.5, 0.4);
    this.enemyCastleGroup.add(this.enemyOrbRing1, this.enemyOrbRing2);

    // Replace old flat mud-pancake mountain GLBs with two layered atmospheric mountain ranges + organic pine forest
    const oldEnv = this.scene.getObjectByName('scenic_props');
    if (oldEnv) this.scene.remove(oldEnv);
    const props = new THREE.Group();
    props.name = 'scenic_props';

    this.farMountainMat = new THREE.MeshStandardMaterial({ color: '#3b4a68', roughness: 0.96, metalness: 0.03 });
    this.midMountainMat = new THREE.MeshStandardMaterial({ color: '#2b3648', roughness: 0.94, metalness: 0.04 });

    // Far lofty mountain range (epic horizon silhouette)
    const farDefs: Array<[number, number, number, number]> = [
      [-118, -132, 30, 28], [-88, -136, 34, 34], [-58, -128, 28, 26],
      [-26, -138, 36, 38], [6, -132, 32, 30], [36, -136, 34, 36],
      [68, -128, 30, 27], [100, -134, 34, 32], [128, -126, 28, 24],
    ];
    for (const [px, pz, rad, h] of farDefs) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(rad, h, 7), this.farMountainMat);
      cone.position.set(px, h * 0.42, pz);
      cone.rotation.y = px * 0.05;
      props.add(cone);
    }

    // Mid-ground jagged ridge range for atmospheric depth layering
    const midDefs: Array<[number, number, number, number]> = [
      [-94, -76, 22, 14], [-70, -82, 26, 18], [-44, -74, 21, 15],
      [-18, -84, 28, 21], [8, -76, 23, 16], [34, -82, 26, 19],
      [58, -74, 22, 15], [84, -80, 25, 18],
    ];
    for (const [px, pz, rad, h] of midDefs) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(rad, h, 6), this.midMountainMat);
      cone.position.set(px, h * 0.36, pz);
      cone.rotation.y = px * 0.11 + 0.5;
      props.add(cone);
    }

    // Organic scattered pine forest (~26 varied clusters, never a stiff straight fence)
    const prng = seededRand(2026);
    for (let i = 0; i < 26; i++) {
      const tx = -44 + (i / 25) * 88 + (prng() - 0.5) * 4.5;
      const tz = -9.6 - prng() * 15.5;
      const s = 0.72 + prng() * 1.0;
      const p = this.registry.instantiate('pine_group', '#166534', false);
      p.root.position.set(tx, 0, tz);
      p.root.rotation.y = prng() * Math.PI * 2;
      p.root.scale.setScalar(s);
      props.add(p.root);
    }

    // Subtle low rock outcrops strictly off the road curbs for foreground & edge depth
    const rockCoords: Array<[number, number, number]> = [
      [-31, -9.2, 0.85], [-19, -9.6, 0.75], [-6, -9.0, 0.7], [8, -9.4, 0.8], [21, -9.2, 0.75], [32, -9.5, 0.85],
      [-28, 8.9, 0.68], [-12, 9.6, 0.62], [4, 9.2, 0.65], [18, 9.8, 0.66], [29, 9.0, 0.72],
    ];
    for (const [x, z, s] of rockCoords) {
      const r = this.registry.instantiate('rock_group', '#64748b', false);
      r.root.position.set(x, -0.05, z);
      r.root.rotation.y = x * 0.3;
      r.root.scale.setScalar(s);
      props.add(r.root);
    }

    this.scene.add(props);
  }

  public applyStageTheme(stage: StageDefinition): void {
    if (this.skyMat) {
      this.skyMat.uniforms.topColor.value.set(stage.skyTopColor);
      this.skyMat.uniforms.horizonColor.value.set(stage.horizonColor);
    }
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.set(stage.horizonColor).lerp(new THREE.Color('#0f172a'), 0.62);
    }
    this.sunLight.color.set(stage.ambientColor).lerp(new THREE.Color('#fff5dd'), 0.58);
    if (this.farMountainMat) {
      this.farMountainMat.color.set(stage.skyTopColor).lerp(new THREE.Color(stage.horizonColor), 0.34);
    }
    if (this.midMountainMat) {
      this.midMountainMat.color.set(stage.skyTopColor).lerp(new THREE.Color('#1e293b'), 0.48);
    }
    if (this.dustMat) {
      this.dustMat.color.set(stage.horizonColor).lerp(new THREE.Color('#fef3c7'), 0.55);
    }
  }

  public applyQuality(q: QualityTier): void {
    this.quality = q;
    const dpr = q === 'high' ? Math.min(window.devicePixelRatio, 2) : q === 'medium' ? Math.min(window.devicePixelRatio, 1.5) : 1;
    this.renderer.setPixelRatio(dpr);
    this.renderer.shadowMap.enabled = q !== 'low';
    this.sunLight.castShadow = q !== 'low';
    const shadowSize = q === 'high' ? 2048 : 1024;
    if (this.sunLight.shadow.mapSize.x !== shadowSize) {
      this.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
    }
  }

  private bindInputEvents(): void {
    const dom = this.renderer.domElement;
    dom.style.touchAction = 'none';

    dom.addEventListener('pointerdown', (e) => {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.activePointers.size === 1) {
        this.isDragging = true;
        this.pointerDownX = e.clientX;
        this.pointerMoved = false;
      } else if (this.activePointers.size === 2) {
        const pts = Array.from(this.activePointers.values());
        this.lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      }
    });

    dom.addEventListener('pointermove', (e) => {
      if (!this.activePointers.has(e.pointerId)) return;
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activePointers.size === 2) {
        const pts = Array.from(this.activePointers.values());
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (this.lastPinchDist > 0) {
          this.userZoom = Math.max(0.48, Math.min(1.55, this.userZoom * (this.lastPinchDist / Math.max(10, d))));
        }
        this.lastPinchDist = d;
        this.pointerMoved = true;
        return;
      }

      if (this.isDragging) {
        const dx = e.clientX - this.pointerDownX;
        if (Math.abs(dx) > 6) this.pointerMoved = true;
        this.pointerDownX = e.clientX;
        this.manualPanX = Math.max(-24, Math.min(24, this.manualPanX - dx * 0.075));
      }
    });

    const onUp = (e: PointerEvent) => {
      const wasClick = this.activePointers.size === 1 && !this.pointerMoved;
      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size < 2) this.lastPinchDist = 0;
      if (this.activePointers.size === 0) this.isDragging = false;

      if (wasClick && this.onTapGround) {
        const rect = dom.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
        const hit = new THREE.Vector3();
        if (this.raycaster.ray.intersectPlane(this.groundPlane, hit)) {
          this.onTapGround(hit.x, hit.z);
        }
      }
    };
    dom.addEventListener('pointerup', onUp);
    dom.addEventListener('pointercancel', onUp);
    dom.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.userZoom = Math.max(0.48, Math.min(1.55, this.userZoom + Math.sign(e.deltaY) * 0.08));
    }, { passive: false });
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.manualPanX = 0;
  }

  public isManuallyPanned(): boolean {
    return Math.abs(this.manualPanX) > 2.5;
  }

  public resetPan(): void {
    this.manualPanX = 0;
  }

  public resize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.lastWidth = w;
    this.lastHeight = h;
    const isPortrait = w < h;
    const targetFov = isPortrait ? 46 : 38;
    if (this.camera.fov !== targetFov) {
      this.camera.fov = targetFov;
    }
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private castleSmokeTimer = 0;

  public sync(engine: BattleEngine, dt: number): void {
    if (this.container.clientWidth !== this.lastWidth || this.container.clientHeight !== this.lastHeight) {
      this.resize();
    }

    // Drain simulation events immediately so SFX/shake/hitstop react on the exact frame
    const events = engine.drainEvents();
    for (const ev of events) {
      if (ev.kind === 'sfx') {
        this.audio.play(ev.sound);
      } else if (ev.kind === 'shake') {
        this.shakeAmp = Math.max(this.shakeAmp, ev.intensity);
        if (ev.intensity >= 0.5) {
          this.hitstopTimer = Math.max(this.hitstopTimer, 0.032);
        }
      } else if (ev.kind === 'projectile') {
        if (ev.y1 >= 5) {
          this.vfx.spawnSparks(ev.x1, ev.y1, ev.z1, ev.color, 4);
        }
        this.vfx.handleEvent(ev);
      } else if (ev.kind === 'damage') {
        const hitCol = ev.isCrit ? '#fde047' : ev.isBurn ? '#fb923c' : ev.damageType === 'magic' ? '#7dd3fc' : '#fff7ed';
        this.vfx.spawnHitBurst(ev.x, ev.y - 0.45, ev.z, hitCol, ev.isCrit);
        if (ev.isCrit) {
          this.shakeAmp = Math.max(this.shakeAmp, 0.16);
          if (ev.amount >= 45) {
            this.hitstopTimer = Math.max(this.hitstopTimer, 0.032);
          }
        }
        // Anti-clutter damage floaters: cap at 18, fan out multi-hit AoE crits, suppress dense minor ticks
        if (this.floaters.length < 18) {
          const isSmallNonCrit = !ev.isCrit && ev.amount < 45;
          let nearby = 0;
          let nearbyCrits = 0;
          for (const f of this.floaters) {
            const d = Math.hypot(f.x - ev.x, f.z - ev.z);
            if (d < 2.6) nearby++;
            if (f.isCrit && d < 3.4 && f.t < 0.35) nearbyCrits++;
          }
          const allow = ev.isCrit ? nearbyCrits < 3 : !isSmallNonCrit || nearby < 2;
          if (allow) {
            const color = ev.isBurn ? '#fb923c' : ev.isCrit ? '#fde047' : ev.damageType === 'magic' ? '#7dd3fc' : ev.damageType === 'true' ? '#ffffff' : ev.damageType === 'siege' ? '#fdba74' : '#f1f5f9';
            const fanX = ev.isCrit ? (nearbyCrits - 1) * 1.65 : (Math.random() - 0.5) * 1.5;
            const fanY = ev.isCrit ? nearbyCrits * 0.95 : 0;
            const fanVx = ev.isCrit ? (nearbyCrits - 1) * 1.9 : (Math.random() - 0.5) * 3.8;
            this.floaters.push({
              id: this.floaterSeq++,
              x: ev.x + fanX,
              y: ev.y + 1.05 + fanY,
              z: ev.z,
              vx: fanVx,
              vy: ev.isCrit ? 4.8 : 3.5,
              gravity: 7.4,
              text: ev.isCrit ? `⚡${ev.amount}!` : `${ev.amount}`,
              color,
              scale: ev.isCrit ? 1.48 : 0.96,
              isCrit: ev.isCrit,
              t: 0,
              dur: ev.isCrit ? 0.92 : 0.62,
            });
          }
        }
      } else if (ev.kind === 'death') {
        this.vfx.spawnDeathPop(ev.x, 0.9, ev.z, ev.team === 'ally' ? '#38bdf8' : '#f87171');
        this.vfx.spawnDust(ev.x, ev.z, 1.15);
        this.vfx.handleEvent(ev);
      } else if (ev.kind === 'heal') {
        if (this.floaters.length < 18) {
          this.floaters.push({
            id: this.floaterSeq++,
            x: ev.x, y: ev.y + 0.8, z: ev.z,
            vx: 0, vy: 2.0, gravity: 0,
            text: `+${ev.amount}`,
            color: '#4ade80',
            scale: 0.94,
            t: 0, dur: 0.68,
          });
        }
      } else if (ev.kind === 'text') {
        this.floaters.push({
          id: this.floaterSeq++,
          x: ev.x, y: ev.y + 0.4, z: ev.z,
          vx: 0, vy: 1.65, gravity: 0,
          text: ev.text, color: ev.color,
          scale: 1.15, t: 0, dur: 1.2,
        });
      } else {
        this.vfx.handleEvent(ev);
      }
    }

    // Brief hitstop freezes unit/VFX animation for 2 frames while letting camera shake punch through
    let simDt = dt;
    if (this.hitstopTimer > 0 && dt > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      simDt = 0;
    }
    this.elapsed += simDt;

    // Gentle rotating sanctuary / abyssal portal rings
    if (this.allyOrbRing) {
      this.allyOrbRing.rotation.z += simDt * 0.7;
    }
    if (this.enemyOrbRing1) {
      this.enemyOrbRing1.rotation.z += simDt * 1.1;
      this.enemyOrbRing1.rotation.y += simDt * 0.45;
    }
    if (this.enemyOrbRing2) {
      this.enemyOrbRing2.rotation.z -= simDt * 0.85;
      this.enemyOrbRing2.rotation.x += simDt * 0.35;
    }

    // Ambient valley embers / dust drift (in-place typed array mutation, zero GC)
    if (this.dustPoints && this.dustSpeeds && simDt > 0) {
      const attr = this.dustPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < this.dustSpeeds.length; i++) {
        const sp = this.dustSpeeds[i];
        arr[i * 3] += simDt * sp * 0.45;
        arr[i * 3 + 1] += simDt * sp * 0.65;
        if (arr[i * 3 + 1] > 12.2) arr[i * 3 + 1] = 0.4;
        if (arr[i * 3] > 36) arr[i * 3] = -36;
      }
      attr.needsUpdate = true;
    }

    // Castle hit shudder + sparks on HP drop, plus rising embers/smoke below 55% HP
    if (this.prevAllyCastleHp >= 0 && engine.allyCastleHp < this.prevAllyCastleHp) {
      this.allyCastleShake = 0.24;
      this.vfx.spawnSparks(ALLY_CASTLE_X - 1.2, 2.8, (Math.random() - 0.5) * 2, '#7dd3fc', 5);
    }
    if (this.prevEnemyCastleHp >= 0 && engine.enemyCastleHp < this.prevEnemyCastleHp) {
      this.enemyCastleShake = 0.24;
      this.vfx.spawnSparks(ENEMY_CASTLE_X + 1.2, 2.8, (Math.random() - 0.5) * 2, '#fb923c', 5);
    }
    this.prevAllyCastleHp = engine.allyCastleHp;
    this.prevEnemyCastleHp = engine.enemyCastleHp;

    if (this.allyCastleShake > 0) this.allyCastleShake = Math.max(0, this.allyCastleShake - dt);
    if (this.enemyCastleShake > 0) this.enemyCastleShake = Math.max(0, this.enemyCastleShake - dt);

    const allyRatio = engine.allyCastleHp / Math.max(1, engine.allyCastleMaxHp);
    const enemyRatio = engine.enemyCastleHp / Math.max(1, engine.enemyCastleMaxHp);
    const allyJitter = this.allyCastleShake > 0 ? Math.sin(performance.now() * 0.058) * (this.allyCastleShake / 0.24) : 0;
    const enemyJitter = this.enemyCastleShake > 0 ? Math.sin(performance.now() * 0.058) * (this.enemyCastleShake / 0.24) : 0;
    this.allyCastleGroup.position.x = ALLY_CASTLE_X - 2.8 + allyJitter * 0.22;
    this.enemyCastleGroup.position.x = ENEMY_CASTLE_X + 2.6 + enemyJitter * 0.22;
    this.allyCastleGroup.rotation.z = (allyRatio < 0.35 ? Math.sin(this.elapsed * 9) * 0.015 : 0) + allyJitter * 0.025;
    this.enemyCastleGroup.rotation.z = (enemyRatio < 0.35 ? Math.sin(this.elapsed * 9.5) * 0.015 : 0) + enemyJitter * 0.025;

    this.castleSmokeTimer += simDt;
    if (this.castleSmokeTimer >= 0.32) {
      this.castleSmokeTimer = 0;
      if (allyRatio < 0.55) {
        this.vfx.spawnSmoke(ALLY_CASTLE_X - 2.8, 4.8, 0, Math.random() < 0.4);
      }
      if (enemyRatio < 0.55) {
        this.vfx.spawnSmoke(ENEMY_CASTLE_X + 2.6, 5.2, 0, Math.random() < 0.45);
      }
    }

    // Closer low-angle hero camera (pulled in ~1/3 from v1.5) framing monumental citadels, units, and sunset ridges
    const aspect = Math.max(0.72, this.container.clientWidth / Math.max(1, this.container.clientHeight));
    const isPortrait = aspect < 1.0;
    const targetFov = isPortrait ? 46 : 38;
    if (this.camera.fov !== targetFov) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(targetFov * 0.5));

    const alive = engine.units.filter((u) => !u.dead);
    let frontMid = 0;
    if (alive.length > 0) {
      const allyMax = alive.filter((u) => u.team === 'ally').reduce((m, u) => Math.max(m, u.x), ALLY_CASTLE_X + 4);
      const enemyMin = alive.filter((u) => u.team === 'enemy').reduce((m, u) => Math.min(m, u.x), ENEMY_CASTLE_X - 4);
      frontMid = Math.max(-22, Math.min(22, (allyMax + enemyMin) * 0.5));
    }

    let targetX = 0;
    if (this.cameraMode === 'follow') {
      targetX = Math.max(-22, Math.min(22, frontMid + this.manualPanX));
    } else if (this.cameraMode === 'hero') {
      const best = alive
        .filter((u) => u.team === 'ally')
        .sort((a, b) => Number(b.isMythic) - Number(a.isMythic) || b.maxHp - a.maxHp)[0];
      targetX = Math.max(-24, Math.min(24, (best ? best.x : frontMid) + this.manualPanX));
    } else {
      targetX = Math.max(-18, Math.min(18, frontMid * 0.35 + this.manualPanX));
    }
    this.currentFocusX += (targetX - this.currentFocusX) * Math.min(1, dt * 4.2);

    let slant: number;
    let baseHeight: number;
    let baseDist: number;
    let lookY: number;
    let lookZ: number;
    if (this.cameraMode === 'overview') {
      const desiredSpan = isPortrait ? 44 : 56;
      slant = Math.max(24, Math.min(48, desiredSpan / (2 * tanHalf * aspect)));
      baseHeight = slant * 0.27;
      baseDist = slant * 0.96;
      lookY = 1.65;
      lookZ = isPortrait ? -0.3 : 0.4;
    } else if (this.cameraMode === 'follow') {
      const desiredSpan = isPortrait ? 28 : 36;
      slant = Math.max(16, Math.min(34, desiredSpan / (2 * tanHalf * aspect)));
      baseHeight = slant * 0.25;
      baseDist = slant * 0.96;
      lookY = 1.75;
      lookZ = isPortrait ? -0.2 : 0.3;
    } else {
      const desiredSpan = isPortrait ? 16 : 22;
      slant = Math.max(11, Math.min(22, desiredSpan / (2 * tanHalf * aspect)));
      baseHeight = slant * 0.23;
      baseDist = slant * 0.96;
      lookY = 1.6;
      lookZ = 0.0;
    }
    const dist = baseDist * this.userZoom;
    const height = baseHeight * this.userZoom;

    const shakeX = this.shakeAmp > 0.01 ? (Math.random() - 0.5) * this.shakeAmp * 1.4 : 0;
    const shakeY = this.shakeAmp > 0.01 ? (Math.random() - 0.5) * this.shakeAmp * 1.1 : 0;
    this.shakeAmp *= Math.max(0, 1 - dt * 5.2);

    this.camera.position.set(this.currentFocusX + shakeX, height + shakeY, dist);
    this.camera.lookAt(this.currentFocusX, lookY, lookZ);

    // Sync unit visuals
    const seen = new Set<number>();
    const castShadow = this.quality !== 'low';
    for (const u of engine.units) {
      seen.add(u.uid);
      let vis = this.visuals.get(u.uid);
      if (!vis) {
        vis = new UnitVisual(u, this.registry, castShadow);
        this.scene.add(vis.root);
        this.visuals.set(u.uid, vis);
      }
      vis.update(u, this.registry, castShadow, this.camera.quaternion, simDt, this.elapsed);
    }
    for (const [uid, vis] of this.visuals.entries()) {
      if (!seen.has(uid)) {
        this.scene.remove(vis.root);
        vis.dispose();
        this.visuals.delete(uid);
      }
    }

    this.vfx.syncDrops(engine.drops, simDt, this.elapsed);
    this.vfx.update(simDt);

    // Project floating damage numbers with parabolic arc spread to screen CSS pixels
    const rect = this.container.getBoundingClientRect();
    const proj: FloatingTextScreen[] = [];
    const tmp = new THREE.Vector3();
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const fl = this.floaters[i];
      fl.t += simDt;
      if (fl.t >= fl.dur) {
        this.floaters.splice(i, 1);
        continue;
      }
      const p = fl.t / fl.dur;
      const fx = fl.x + fl.vx * fl.t;
      const fy = Math.max(0.25, fl.y + fl.vy * fl.t - fl.gravity * fl.t * fl.t);
      tmp.set(fx, fy, fl.z).project(this.camera);
      if (tmp.z < 1) {
        proj.push({
          id: fl.id,
          x: (tmp.x * 0.5 + 0.5) * rect.width,
          y: (-tmp.y * 0.5 + 0.5) * rect.height,
          text: fl.text,
          color: fl.color,
          scale: fl.scale * (p < 0.14 ? 1.24 : 1.0),
          opacity: 1 - Math.pow(p, 1.9),
          isCrit: fl.isCrit,
        });
      }
    }
    this.onFloaters?.(proj);

    this.renderer.render(this.scene, this.camera);
  }

  public clearUnits(): void {
    for (const vis of this.visuals.values()) {
      this.scene.remove(vis.root);
      vis.dispose();
    }
    this.visuals.clear();
    this.vfx.clearAll();
    this.floaters = [];
    this.prevAllyCastleHp = -1;
    this.prevEnemyCastleHp = -1;
    this.allyCastleShake = 0;
    this.enemyCastleShake = 0;
    this.hitstopTimer = 0;
  }

  public dispose(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.clearUnits();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}
