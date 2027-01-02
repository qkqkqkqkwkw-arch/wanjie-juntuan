import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { ALLY_CASTLE_X, BattleEngine, ENEMY_CASTLE_X } from '../core/battleEngine';
import { BattleTheme, CameraMode, DamageNumberMode, QualityTier, StageDefinition, UnitInstance } from '../core/types';
import { ModelRegistry } from './ModelRegistry';
import { UnitVisual } from './UnitVisual';
import { VfxManager } from './VfxManager';
import { AudioManager } from './AudioManager';
import { isInstancedLegionUnit, LegionInstancedRenderer } from './LegionInstancedRenderer';

export interface FloatingTextScreen {
  id: number;
  x: number;
  y: number;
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
  private legionRenderer: LegionInstancedRenderer;
  public audio: AudioManager;

  private envTarget: THREE.WebGLRenderTarget | null = null;
  private composer: EffectComposer | null = null;
  private composerTarget: THREE.WebGLRenderTarget | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private fxaaPass: ShaderPass | null = null;
  private isSoftwareGl = false;
  private maxAniso = 1;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimCyan: THREE.DirectionalLight;
  private rimViolet: THREE.DirectionalLight;

  // Dual Theme Environments
  private battleTheme: BattleTheme = 'epic';
  private damageMode: DamageNumberMode = 'minimal';
  private epicEnvGroup = new THREE.Group();
  private scifiEnvGroup = new THREE.Group();
  private epicSkyMat: THREE.ShaderMaterial | null = null;
  private scifiSkyMat: THREE.ShaderMaterial | null = null;
  private epicFlags: THREE.Mesh[] = [];
  private epicFlames: THREE.Mesh[] = [];

  // Sci-fi dynamic props
  private allyCastleScifi = new THREE.Group();
  private enemyCastleScifi = new THREE.Group();
  private allyCastleEpic = new THREE.Group();
  private enemyCastleEpic = new THREE.Group();
  private allyOrbRing1: THREE.Mesh | null = null;
  private enemyOrbRing1: THREE.Mesh | null = null;
  private hadFloaters = false;
  private lastInstancedCount = -1;
  private midReactorRing: THREE.Mesh | null = null;
  private midBannerGroup = new THREE.Group();
  private midBannerRingMat: THREE.MeshBasicMaterial | null = null;
  private midBannerOrbMat: THREE.MeshBasicMaterial | null = null;
  private midBannerClothMat: THREE.MeshStandardMaterial | null = null;
  private midBannerCloth: THREE.Mesh | null = null;
  private lastBannerOwner: string = '';
  private obeliskCrystals: THREE.Mesh[] = [];
  private monoliths: THREE.Mesh[] = [];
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
  private quality: QualityTier = 'high';
  private shadowFrameCounter = 0;
  private dirtyPausedFrames = 4;
  private dustSpawnTimer = 0;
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
      battleTheme?: BattleTheme;
      damageNumbers?: DamageNumberMode;
      onTapGround?: (wx: number, wz: number) => void;
      onFloaters?: (items: FloatingTextScreen[]) => void;
    },
  ) {
    this.container = container;
    this.registry = registry;
    this.audio = audio;
    this.quality = opts?.quality ?? 'high';
    this.battleTheme = opts?.battleTheme ?? 'epic';
    this.damageMode = opts?.damageNumbers ?? 'minimal';
    this.onTapGround = opts?.onTapGround;
    this.onFloaters = opts?.onFloaters;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2('#d9c8a9', 0.0020);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.lastWidth = w;
    this.lastHeight = h;
    this.camera = new THREE.PerspectiveCamera(w < h ? 42 : 36, w / h, 0.5, 560);
    this.camera.position.set(0, 42, 48);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.98;
    this.renderer.shadowMap.enabled = this.quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy?.() || 1);
    try {
      const gl = this.renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      const gpuStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
      this.isSoftwareGl = /swiftshader|llvmpipe|software|mesa/i.test(gpuStr);
    } catch {
      this.isSoftwareGl = false;
    }
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.setSize(w, h);
    container.appendChild(this.renderer.domElement);

    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const roomEnv = new RoomEnvironment();
      this.envTarget = pmrem.fromScene(roomEnv, 0.04);
      this.scene.environment = this.envTarget.texture;
      this.scene.environmentIntensity = 0.56;
      roomEnv.dispose();
      pmrem.dispose();
    } catch {
      // Optional IBL
    }

    this.initComposer(w, h);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.container);
    }

    this.hemiLight = new THREE.HemisphereLight('#cde0ff', '#3b3c32', 0.62);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#ffebd2', 2.15);
    this.sunLight.position.set(-38, 62, 48);
    this.sunLight.castShadow = this.quality !== 'low';
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.left = -54;
    this.sunLight.shadow.camera.right = 54;
    this.sunLight.shadow.camera.top = 32;
    this.sunLight.shadow.camera.bottom = -32;
    this.sunLight.shadow.camera.near = 6;
    this.sunLight.shadow.camera.far = 210;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.03;
    this.sunLight.target.position.set(0, 0, 0);
    this.scene.add(this.sunLight.target);
    this.scene.add(this.sunLight);

    this.rimCyan = new THREE.DirectionalLight('#93c5fd', 0.68);
    this.rimCyan.position.set(36, 26, -38);
    this.scene.add(this.rimCyan);

    this.rimViolet = new THREE.DirectionalLight('#fde68a', 0.42);
    this.rimViolet.position.set(-40, 22, -32);
    this.scene.add(this.rimViolet);

    this.legionRenderer = new LegionInstancedRenderer();
    this.scene.add(this.legionRenderer.group);

    this.scene.add(this.epicEnvGroup);
    this.scene.add(this.scifiEnvGroup);
    this.buildEpicEnvironment();
    this.buildScifiEnvironment();
    this.buildMidfieldBanner();
    this.scene.add(this.midBannerGroup);
    this.setBattleTheme(this.battleTheme);

    this.applyQuality(this.quality);
    this.vfx = new VfxManager(this.scene, this.registry);
    this.bindInputEvents();
  }

  private buildMidfieldBanner(): void {
    const ringGeo = new THREE.RingGeometry(11.4, 12.2, 64);
    ringGeo.rotateX(-Math.PI / 2);
    this.midBannerRingMat = new THREE.MeshBasicMaterial({
      color: '#facc15',
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, this.midBannerRingMat);
    ring.position.y = 0.04;
    this.midBannerGroup.add(ring);

    const innerRingGeo = new THREE.RingGeometry(2.3, 2.75, 40);
    innerRingGeo.rotateX(-Math.PI / 2);
    const innerRing = new THREE.Mesh(innerRingGeo, this.midBannerRingMat);
    innerRing.position.y = 0.05;
    this.midBannerGroup.add(innerRing);

    const stoneMat = new THREE.MeshStandardMaterial({ color: '#57534e', roughness: 0.85, metalness: 0.14 });
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.9, 0.55, 8), stoneMat);
    plinth.position.y = 0.27;
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    this.midBannerGroup.add(plinth);

    const poleMat = new THREE.MeshStandardMaterial({ color: '#d4a942', roughness: 0.28, metalness: 0.82 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 7.2, 8), poleMat);
    pole.position.y = 3.6;
    pole.castShadow = true;
    this.midBannerGroup.add(pole);

    this.midBannerOrbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#facc15').multiplyScalar(1.3), toneMapped: false });
    const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 1), this.midBannerOrbMat);
    orb.position.y = 7.45;
    this.midBannerGroup.add(orb);

    this.midBannerClothMat = new THREE.MeshStandardMaterial({
      color: '#facc15',
      roughness: 0.62,
      metalness: 0.18,
      emissive: '#a16207',
      emissiveIntensity: 0.35,
      side: THREE.DoubleSide,
    });
    const clothGeo = new THREE.PlaneGeometry(3.2, 1.65, 4, 1);
    clothGeo.translate(1.6, 0, 0);
    this.midBannerCloth = new THREE.Mesh(clothGeo, this.midBannerClothMat);
    this.midBannerCloth.position.set(0.1, 6.2, 0);
    this.midBannerGroup.add(this.midBannerCloth);
  }

  private markDirty(frames = 4): void {
    this.dirtyPausedFrames = Math.max(this.dirtyPausedFrames, frames);
    this.renderer.shadowMap.needsUpdate = true;
  }

  private initComposer(w: number, h: number): void {
    try {
      const useMsaa = !this.isSoftwareGl && this.quality !== 'low';
      const target = new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
        type: THREE.HalfFloatType,
        samples: useMsaa ? 4 : 0,
      });
      const composer = new EffectComposer(this.renderer, target);
      const renderPass = new RenderPass(this.scene, this.camera);
      const bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, Math.round(w * 0.5)), Math.max(1, Math.round(h * 0.5))),
        0.18,
        0.26,
        1.14,
      );
      const outputPass = new OutputPass();
      const fxaaPass = new ShaderPass(FXAAShader);
      const dpr = this.computeClampedDpr(this.quality, w, h);
      fxaaPass.material.uniforms['resolution'].value.set(1 / Math.max(1, w * dpr), 1 / Math.max(1, h * dpr));
      fxaaPass.enabled = this.quality !== 'low';

      composer.addPass(renderPass);
      composer.addPass(bloomPass);
      composer.addPass(outputPass);
      composer.addPass(fxaaPass);
      this.composerTarget = target;
      this.composer = composer;
      this.bloomPass = bloomPass;
      this.fxaaPass = fxaaPass;
    } catch {
      this.composer = null;
      this.bloomPass = null;
      this.fxaaPass = null;
    }
  }

  public setDamageNumberMode(mode: DamageNumberMode): void {
    this.damageMode = mode;
    if (mode === 'off') {
      this.floaters = [];
      this.onFloaters?.([]);
    }
  }

  public setBattleTheme(theme: BattleTheme): void {
    this.battleTheme = theme;
    const isEpic = theme === 'epic';
    this.epicEnvGroup.visible = isEpic;
    this.scifiEnvGroup.visible = !isEpic;

    if (isEpic) {
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.color.set('#c9ba9c');
        this.scene.fog.density = 0.0030;
      }
      this.hemiLight.color.set('#cde0ff');
      this.hemiLight.groundColor.set('#3b3c32');
      this.hemiLight.intensity = 0.62;
      this.sunLight.color.set('#ffebd2');
      this.sunLight.intensity = 2.15;
      this.rimCyan.color.set('#93c5fd');
      this.rimCyan.intensity = 0.62;
      this.rimViolet.color.set('#fed7aa');
      this.rimViolet.intensity = 0.44;
      this.scene.environmentIntensity = 0.54;
      if (this.bloomPass) this.bloomPass.strength = 0.14;
    } else {
      if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.color.set('#1e3a6e');
        this.scene.fog.density = 0.0024;
      }
      this.hemiLight.color.set('#93c5fd');
      this.hemiLight.groundColor.set('#1e293b');
      this.hemiLight.intensity = 0.62;
      this.sunLight.color.set('#e0f2fe');
      this.sunLight.intensity = 1.85;
      this.rimCyan.color.set('#38bdf8');
      this.rimCyan.intensity = 0.90;
      this.rimViolet.color.set('#c084fc');
      this.rimViolet.intensity = 0.55;
      this.scene.environmentIntensity = 0.58;
      if (this.bloomPass) this.bloomPass.strength = 0.24;
    }
    this.markDirty();
  }

  private makeEpicPlainTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 2048;
    c.height = 1024;
    const ctx = c.getContext('2d')!;
    const rand = seededRand(1337);

    // Rich sunlit emerald-olive highland meadow base
    const bg = ctx.createLinearGradient(0, 0, 0, c.height);
    bg.addColorStop(0, '#2c4223');
    bg.addColorStop(0.18, '#3f5b2d');
    bg.addColorStop(0.35, '#4f6934');
    bg.addColorStop(0.65, '#4f6934');
    bg.addColorStop(0.82, '#3f5b2d');
    bg.addColorStop(1, '#2c4223');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, c.width, c.height);

    // Soft organic moss & sunlit grass patches across the meadow
    for (let i = 0; i < 900; i++) {
      const px = rand() * c.width;
      const py = rand() * c.height;
      const rx = 24 + rand() * 88;
      const ry = 14 + rand() * 44;
      ctx.fillStyle = rand() > 0.48 ? 'rgba(104, 126, 54, 0.22)' : 'rgba(38, 56, 26, 0.26)';
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, (rand() - 0.5) * 1.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // Irregular wavy organic trampled earth battleground corridor (no straight bowling lanes!)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(0, c.height * 0.22);
    for (let x = 0; x <= c.width; x += 32) {
      const n = Math.sin(x * 0.008) * 18 + Math.sin(x * 0.023 + 1.4) * 11 + Math.cos(x * 0.047) * 6;
      ctx.lineTo(x, c.height * 0.25 + n);
    }
    for (let x = c.width; x >= 0; x -= 32) {
      const n = Math.sin(x * 0.009 + 2.2) * 18 + Math.sin(x * 0.021 + 0.3) * 11 + Math.cos(x * 0.051) * 6;
      ctx.lineTo(x, c.height * 0.75 + n);
    }
    ctx.closePath();
    const roadGrad = ctx.createLinearGradient(0, c.height * 0.22, 0, c.height * 0.78);
    roadGrad.addColorStop(0, '#6e653a');
    roadGrad.addColorStop(0.14, '#8d754e');
    roadGrad.addColorStop(0.5, '#a4895d');
    roadGrad.addColorStop(0.86, '#8d754e');
    roadGrad.addColorStop(1, '#6e653a');
    ctx.fillStyle = roadGrad;
    ctx.fill();
    ctx.restore();

    // Multi-tone trampled mud, ochre dust, and hoof-churned earth patches (organic!)
    for (let i = 0; i < 1100; i++) {
      const px = rand() * c.width;
      const py = c.height * (0.20 + rand() * 0.60);
      const rx = 14 + rand() * 72;
      const ry = 8 + rand() * 28;
      const tone = rand();
      ctx.fillStyle = tone < 0.35
        ? 'rgba(116, 90, 56, 0.22)'
        : tone < 0.72
          ? 'rgba(176, 148, 102, 0.18)'
          : 'rgba(84, 68, 42, 0.18)';
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, (rand() - 0.5) * 0.9, 0, Math.PI * 2);
      ctx.fill();
    }

    // Center hoof-churned skirmish dirt depression
    const clashGrad = ctx.createRadialGradient(c.width * 0.5, c.height * 0.5, 20, c.width * 0.5, c.height * 0.5, 320);
    clashGrad.addColorStop(0, 'rgba(92, 72, 46, 0.34)');
    clashGrad.addColorStop(0.65, 'rgba(116, 90, 58, 0.14)');
    clashGrad.addColorStop(1, 'rgba(116, 90, 58, 0)');
    ctx.fillStyle = clashGrad;
    ctx.fillRect(c.width * 0.5 - 340, c.height * 0.5 - 340, 680, 680);

    // Feathered grass tufts encroaching naturally along the earth banks
    for (let i = 0; i < 700; i++) {
      const side = rand() > 0.5 ? 0.25 : 0.75;
      const px = rand() * c.width;
      const py = c.height * (side + (rand() - 0.5) * 0.11);
      ctx.fillStyle = rand() > 0.5 ? 'rgba(66, 90, 42, 0.42)' : 'rgba(94, 114, 52, 0.36)';
      ctx.beginPath();
      ctx.ellipse(px, py, 6 + rand() * 18, 3 + rand() * 7, (rand() - 0.5) * 0.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // Fine pebble, dirt grain & dry grass grit
    for (let i = 0; i < 6500; i++) {
      const px = rand() * c.width;
      const py = rand() * c.height;
      const s = 1.5 + rand() * 2.8;
      ctx.fillStyle = rand() > 0.52 ? 'rgba(220, 202, 162, 0.20)' : 'rgba(42, 34, 24, 0.22)';
      ctx.beginPath();
      ctx.arc(px, py, s * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle weathered stone battle-ring (no boxy grid pavers!)
    ctx.save();
    ctx.translate(c.width * 0.5, c.height * 0.5);
    ctx.setLineDash([28, 14]);
    ctx.strokeStyle = 'rgba(218, 202, 168, 0.30)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(0, 0, 148, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(130, 118, 92, 0.26)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 132, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Feather all 4 outer edges to alpha=0 so battleground dissolves seamlessly into the meadow
    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    const vyFade = ctx.createLinearGradient(0, 0, 0, c.height);
    vyFade.addColorStop(0, 'rgba(0,0,0,0)');
    vyFade.addColorStop(0.14, 'rgba(0,0,0,1)');
    vyFade.addColorStop(0.86, 'rgba(0,0,0,1)');
    vyFade.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = vyFade;
    ctx.fillRect(0, 0, c.width, c.height);
    const hxFade = ctx.createLinearGradient(0, 0, c.width, 0);
    hxFade.addColorStop(0, 'rgba(0,0,0,0)');
    hxFade.addColorStop(0.05, 'rgba(0,0,0,1)');
    hxFade.addColorStop(0.95, 'rgba(0,0,0,1)');
    hxFade.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = hxFade;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.restore();

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAniso;
    return tex;
  }

  private makeValleyMeadowTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    const rand = seededRand(5151);
    ctx.fillStyle = '#334c26';
    ctx.fillRect(0, 0, 512, 512);
    // Seamless wrap-around organic meadow mottling
    for (let i = 0; i < 480; i++) {
      const px = rand() * 512;
      const py = rand() * 512;
      const rx = 16 + rand() * 44;
      const ry = 10 + rand() * 28;
      const col = rand() > 0.45 ? 'rgba(72, 102, 46, 0.16)' : 'rgba(34, 52, 24, 0.20)';
      ctx.fillStyle = col;
      for (const ox of [-512, 0, 512]) {
        for (const oy of [-512, 0, 512]) {
          if (px + ox > -rx && px + ox < 512 + rx && py + oy > -ry && py + oy < 512 + ry) {
            ctx.beginPath();
            ctx.ellipse(px + ox, py + oy, rx, ry, (rand() - 0.5) * 1.4, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
    }
    // Fine wild grass blades & moss flecks
    for (let i = 0; i < 3200; i++) {
      const px = rand() * 512;
      const py = rand() * 512;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(104, 128, 58, 0.20)' : 'rgba(26, 40, 18, 0.20)';
      ctx.fillRect(px, py, 2 + rand() * 3, 2 + rand() * 4);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(6, 5);
    tex.anisotropy = this.maxAniso;
    return tex;
  }

  private makeEpicBumpTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    const rand = seededRand(9021);
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, c.width, c.height);
    for (let i = 0; i < 4200; i++) {
      const v = Math.floor(85 + rand() * 88);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      const r = 1 + rand() * 4;
      ctx.beginPath();
      ctx.ellipse(rand() * c.width, rand() * c.height, r * 1.4, r, rand() * 1.5, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 1);
    return tex;
  }

  private makeHeraldicFlagTexture(isAlly: boolean): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = isAlly ? '#1d4ed8' : '#991b1b';
    ctx.fillRect(0, 0, 128, 64);
    ctx.fillStyle = isAlly ? '#2563eb' : '#b91c1c';
    ctx.fillRect(0, 0, 128, 32);
    // Gold heraldic border & stripe
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, 122, 58);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(0, 27, 128, 10);
    // Emblem diamond
    ctx.beginPath();
    ctx.moveTo(48, 14);
    ctx.lineTo(66, 32);
    ctx.lineTo(48, 50);
    ctx.lineTo(30, 32);
    ctx.closePath();
    ctx.fillStyle = isAlly ? '#e0f2fe' : '#fecaca';
    ctx.fill();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildEpicCitadel(team: 'ally' | 'enemy'): THREE.Group {
    const g = new THREE.Group();
    const isAlly = team === 'ally';
    const stoneMat = new THREE.MeshStandardMaterial({
      color: isAlly ? '#cbd5e1' : '#322b36',
      roughness: 0.72,
      metalness: isAlly ? 0.12 : 0.25,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: isAlly ? '#1d4ed8' : '#7f1d1d',
      roughness: 0.48,
      metalness: 0.35,
    });
    const goldMat = new THREE.MeshStandardMaterial({
      color: isAlly ? '#eab308' : '#ea580c',
      roughness: 0.32,
      metalness: 0.78,
      emissive: isAlly ? '#713f12' : '#9a3412',
      emissiveIntensity: isAlly ? 0.2 : 0.9,
    });
    const flagMat = new THREE.MeshStandardMaterial({
      map: this.makeHeraldicFlagTexture(isAlly),
      roughness: 0.82,
      side: THREE.DoubleSide,
    });

    // Wide fortified curtain wall spanning Z so 44m army hits an authentic grand fortress front!
    const wall = new THREE.Mesh(new THREE.BoxGeometry(3.4, 5.8, 42.0), stoneMat);
    wall.position.set(0, 2.9, 0);
    wall.castShadow = true;
    wall.receiveShadow = true;
    g.add(wall);

    // Battlement crenelations along wall top
    for (let z = -19.2; z <= 19.2; z += 2.4) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.15, 1.25), stoneMat);
      m.position.set(isAlly ? 1.2 : -1.2, 6.25, z);
      m.castShadow = true;
      g.add(m);
    }

    // Grand dark arched gate facing the war-plain
    const gate = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 4.2, 6.6),
      new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.85, metalness: 0.35 }),
    );
    gate.position.set(isAlly ? 1.35 : -1.35, 2.1, 0);
    g.add(gate);

    // 4 flanking bastion towers with conical roofs & heraldic banners
    for (const [tz, txOff, h, r] of [
      [-20.0, 0.2, 10.2, 2.8],
      [20.0, 0.2, 10.2, 2.8],
      [-8.8, -1.8, 11.4, 2.4],
      [8.8, -1.8, 11.4, 2.4],
    ]) {
      const tw = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.92, r, h, 8), stoneMat);
      tw.position.set(isAlly ? txOff - 0.6 : -txOff + 0.6, h * 0.5, tz);
      tw.castShadow = true;
      tw.receiveShadow = true;
      g.add(tw);

      const roof = new THREE.Mesh(new THREE.ConeGeometry(r * 1.18, 4.8, 8), trimMat);
      roof.position.set(tw.position.x, h + 2.3, tz);
      roof.castShadow = true;
      g.add(roof);

      const spire = new THREE.Mesh(new THREE.ConeGeometry(0.30, 1.5, 6), goldMat);
      spire.position.set(tw.position.x, h + 5.2, tz);
      g.add(spire);

      const flag = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 1.45), flagMat);
      flag.position.set(tw.position.x + (isAlly ? 1.5 : -1.5), h + 4.4, tz);
      g.add(flag);
      this.epicFlags.push(flag);
    }

    // Towering Central Royal Keep / Dread Citadel
    const keep = new THREE.Mesh(new THREE.BoxGeometry(7.6, 15.2, 11.2), stoneMat);
    keep.position.set(isAlly ? -4.4 : 4.4, 7.6, 0);
    keep.castShadow = true;
    keep.receiveShadow = true;
    g.add(keep);

    const kRoof = new THREE.Mesh(new THREE.ConeGeometry(6.8, 5.8, 4), trimMat);
    kRoof.position.set(keep.position.x, 18.0, 0);
    kRoof.rotation.y = Math.PI / 4;
    kRoof.castShadow = true;
    g.add(kRoof);

    const orb = new THREE.Mesh(new THREE.OctahedronGeometry(1.3, 0), goldMat);
    orb.position.set(keep.position.x, 22.0, 0);
    g.add(orb);

    return g;
  }

  private buildContinuousRidge(
    width: number,
    height: number,
    zPos: number,
    segments: number,
    freq1: number,
    freq2: number,
    seed: number,
    mat: THREE.MeshStandardMaterial,
  ): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(width, height, segments, 4);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const rowNorm = (vy + height * 0.5) / height;
      const ridge =
        Math.sin(vx * freq1 + seed) * 0.55 +
        Math.sin(vx * freq2 + seed * 1.9) * 0.3 +
        Math.cos(vx * freq1 * 2.1 - seed) * 0.15;
      const hOffset = Math.max(0.08, 0.52 + ridge * 0.48) * rowNorm * height * 0.85;
      pos.setY(i, hOffset - height * 0.18);
      pos.setZ(i, Math.sin(vx * 0.05 + seed) * 3.5);
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, -1.5, zPos);
    return mesh;
  }

  private buildEpicEnvironment(): void {
    // Sunlit golden-hour sky dome
    this.epicSkyMat = new THREE.ShaderMaterial({
      uniforms: {
        topColor: { value: new THREE.Color('#1d4b8c') },
        horizonColor: { value: new THREE.Color('#f0c88c') },
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform float uTime;
        varying vec3 vWorldPos;
        void main() {
          vec3 d = normalize(vWorldPos);
          float h = clamp(d.y * 1.45 + 0.12, 0.0, 1.0);
          vec3 col = mix(horizonColor, topColor, pow(h, 0.62));
          float cloud = sin(d.x * 9.0 + uTime * 0.03) * sin(d.z * 7.0 - uTime * 0.02);
          col += smoothstep(0.35, 0.85, cloud) * 0.06 * (1.0 - h);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
    });
    this.epicEnvGroup.add(new THREE.Mesh(new THREE.SphereGeometry(320, 24, 16), this.epicSkyMat));

    // Seamless textured highland meadow carpet + alpha-feathered 146×40m warfield plain (ZERO hard edge seam!)
    const bumpTex = this.makeEpicBumpTexture();
    const valleyMat = new THREE.MeshStandardMaterial({
      map: this.makeValleyMeadowTexture(),
      bumpMap: bumpTex,
      bumpScale: 0.14,
      roughness: 0.94,
      metalness: 0.0,
    });
    const valley = new THREE.Mesh(new THREE.PlaneGeometry(540, 420), valleyMat);
    valley.rotation.x = -Math.PI / 2;
    valley.position.y = 0.0;
    valley.receiveShadow = true;
    this.epicEnvGroup.add(valley);

    const plainMat = new THREE.MeshStandardMaterial({
      map: this.makeEpicPlainTexture(),
      bumpMap: bumpTex,
      bumpScale: 0.18,
      transparent: true,
      depthWrite: false,
      roughness: 0.90,
      metalness: 0.02,
    });
    const plain = new THREE.Mesh(new THREE.PlaneGeometry(188, 58), plainMat);
    plain.rotation.x = -Math.PI / 2;
    plain.position.y = 0.015;
    plain.receiveShadow = true;
    this.epicEnvGroup.add(plain);

    // Soft radial contact shadow decal helper for grounded props
    const propShadowCanvas = document.createElement('canvas');
    propShadowCanvas.width = 64;
    propShadowCanvas.height = 64;
    const psCtx = propShadowCanvas.getContext('2d')!;
    const psGrad = psCtx.createRadialGradient(32, 32, 4, 32, 32, 30);
    psGrad.addColorStop(0, 'rgba(10,14,10,0.46)');
    psGrad.addColorStop(0.55, 'rgba(10,14,10,0.20)');
    psGrad.addColorStop(1, 'rgba(10,14,10,0)');
    psCtx.fillStyle = psGrad;
    psCtx.fillRect(0, 0, 64, 64);
    const propShadowTex = new THREE.CanvasTexture(propShadowCanvas);
    const propShadowMat = new THREE.MeshBasicMaterial({ map: propShadowTex, transparent: true, depthWrite: false });
    const propShadowGeo = new THREE.PlaneGeometry(2.6, 2.6);
    propShadowGeo.rotateX(-Math.PI / 2);

    // Quantized-position smooth normal helper so non-indexed IcosahedronGeometry renders organically
    const smoothNonIndexedNormals = (geo: THREE.BufferGeometry) => {
      const pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
      if (!pos || pos.count < 3) return;
      const accum = new Float32Array(pos.count * 3);
      const ax = new THREE.Vector3();
      const bx = new THREE.Vector3();
      const cx = new THREE.Vector3();
      const ab = new THREE.Vector3();
      const ac = new THREE.Vector3();
      const fn = new THREE.Vector3();
      const invEps = 500; // eps = 0.002
      const buckets = new Map<string, number[]>();
      for (let i = 0; i < pos.count; i++) {
        const key = `${Math.round(pos.getX(i) * invEps)},${Math.round(pos.getY(i) * invEps)},${Math.round(pos.getZ(i) * invEps)}`;
        let list = buckets.get(key);
        if (!list) { list = []; buckets.set(key, list); }
        list.push(i);
      }
      for (let t = 0; t < Math.floor(pos.count / 3); t++) {
        const i0 = t * 3;
        const i1 = t * 3 + 1;
        const i2 = t * 3 + 2;
        ax.fromBufferAttribute(pos, i0);
        bx.fromBufferAttribute(pos, i1);
        cx.fromBufferAttribute(pos, i2);
        ab.subVectors(bx, ax);
        ac.subVectors(cx, ax);
        fn.crossVectors(ab, ac);
        accum[i0 * 3] += fn.x; accum[i0 * 3 + 1] += fn.y; accum[i0 * 3 + 2] += fn.z;
        accum[i1 * 3] += fn.x; accum[i1 * 3 + 1] += fn.y; accum[i1 * 3 + 2] += fn.z;
        accum[i2 * 3] += fn.x; accum[i2 * 3 + 1] += fn.y; accum[i2 * 3 + 2] += fn.z;
      }
      const out = new Float32Array(pos.count * 3);
      for (const list of buckets.values()) {
        let sx = 0, sy = 0, sz = 0;
        for (const vi of list) {
          sx += accum[vi * 3];
          sy += accum[vi * 3 + 1];
          sz += accum[vi * 3 + 2];
        }
        const len = Math.hypot(sx, sy, sz) || 1;
        for (const vi of list) {
          out[vi * 3] = sx / len;
          out[vi * 3 + 1] = sy / len;
          out[vi * 3 + 2] = sz / len;
        }
      }
      geo.setAttribute('normal', new THREE.BufferAttribute(out, 3));
    };

    // Cached warm additive radial glow sprite for brazier flames
    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = 64;
    glowCanvas.height = 64;
    const gCtx = glowCanvas.getContext('2d')!;
    const gGrad = gCtx.createRadialGradient(32, 32, 2, 32, 32, 30);
    gGrad.addColorStop(0, 'rgba(255,214,140,0.92)');
    gGrad.addColorStop(0.35, 'rgba(251,146,60,0.55)');
    gGrad.addColorStop(0.75, 'rgba(234,88,12,0.16)');
    gGrad.addColorStop(1, 'rgba(234,88,12,0)');
    gCtx.fillStyle = gGrad;
    gCtx.fillRect(0, 0, 64, 64);
    const flameGlowTex = new THREE.CanvasTexture(glowCanvas);
    const flameGlowMat = new THREE.SpriteMaterial({
      map: flameGlowTex,
      color: '#fb923c',
      transparent: true,
      opacity: 0.50,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    // Grounded stone braziers, thick X-frame siege barricades, mossy shrubs & heraldic banners
    const stonePillarMat = new THREE.MeshStandardMaterial({ color: '#78716c', roughness: 0.88, metalness: 0.06 });
    const ironMat = new THREE.MeshStandardMaterial({ color: '#27272a', roughness: 0.42, metalness: 0.78 });
    const emberMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ea580c').multiplyScalar(1.35), toneMapped: false });
    const flameOuterMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#f97316').multiplyScalar(1.45), toneMapped: false });
    const flameInnerMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fef08a').multiplyScalar(1.5), toneMapped: false });
    const woodMat = new THREE.MeshStandardMaterial({ color: '#563c24', roughness: 0.90 });
    const stakeTipMat = new THREE.MeshStandardMaterial({ color: '#7d5a38', roughness: 0.86 });
    const allyBannerMat = new THREE.MeshStandardMaterial({ map: this.makeHeraldicFlagTexture(true), roughness: 0.82, side: THREE.DoubleSide });
    const enemyBannerMat = new THREE.MeshStandardMaterial({ map: this.makeHeraldicFlagTexture(false), roughness: 0.82, side: THREE.DoubleSide });
    const rockMat = new THREE.MeshStandardMaterial({ color: '#5b584f', roughness: 0.92, metalness: 0.04, bumpMap: bumpTex, bumpScale: 0.22 });
    const shrubDarkMat = new THREE.MeshStandardMaterial({ color: '#284524', roughness: 0.90 });
    const shrubLightMat = new THREE.MeshStandardMaterial({ color: '#3b5d2e', roughness: 0.88 });
    const prng = seededRand(8088);

    const addSiegeStakeCluster = (sx: number, sz: number, faceDir: number) => {
      const grp = new THREE.Group();
      const beam = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.24, 0.24), woodMat);
      beam.position.set(0, 0.56, 0);
      beam.castShadow = true;
      beam.receiveShadow = true;
      grp.add(beam);
      for (const ox of [-1.25, 0, 1.25]) {
        const sA = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 1.75, 6), stakeTipMat);
        sA.position.set(ox, 0.62, -faceDir * 0.14);
        sA.rotation.x = faceDir * 0.58;
        sA.rotation.z = (prng() - 0.5) * 0.12;
        sA.castShadow = true;
        grp.add(sA);
        const sB = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 1.65, 6), woodMat);
        sB.position.set(ox + 0.14, 0.58, faceDir * 0.12);
        sB.rotation.x = -faceDir * 0.54;
        sB.rotation.z = (prng() - 0.5) * 0.12;
        sB.castShadow = true;
        grp.add(sB);
      }
      const sh = new THREE.Mesh(propShadowGeo, propShadowMat);
      sh.scale.set(1.75, 1, 0.86);
      sh.position.y = 0.02;
      grp.add(sh);
      grp.position.set(sx, 0, sz);
      grp.rotation.y = (prng() - 0.5) * 0.32;
      this.epicEnvGroup.add(grp);
    };

    const addMossyShrub = (sx: number, sz: number, sc: number) => {
      const grp = new THREE.Group();
      const gMain = new THREE.IcosahedronGeometry(0.75 * sc, 1);
      smoothNonIndexedNormals(gMain);
      const main = new THREE.Mesh(gMain, shrubDarkMat);
      main.scale.set(1.25, 0.58, 1.0);
      main.position.y = 0.20 * sc;
      main.castShadow = true;
      main.receiveShadow = true;
      const gL1 = new THREE.IcosahedronGeometry(0.55 * sc, 1);
      smoothNonIndexedNormals(gL1);
      const lobe1 = new THREE.Mesh(gL1, shrubLightMat);
      lobe1.scale.set(1.15, 0.52, 0.95);
      lobe1.position.set(0.45 * sc, 0.15 * sc, 0.18 * sc);
      lobe1.castShadow = true;
      const gL2 = new THREE.IcosahedronGeometry(0.48 * sc, 1);
      smoothNonIndexedNormals(gL2);
      const lobe2 = new THREE.Mesh(gL2, shrubDarkMat);
      lobe2.scale.set(1.1, 0.48, 0.9);
      lobe2.position.set(-0.42 * sc, 0.12 * sc, -0.15 * sc);
      grp.add(main, lobe1, lobe2);
      grp.position.set(sx, -0.02, sz);
      this.epicEnvGroup.add(grp);
    };

    for (const zSide of [-25.8, 25.8]) {
      const faceInward = zSide < 0 ? 1 : -1;
      for (let bx = -64; bx <= 64; bx += 16) {
        const bxJit = bx + (prng() - 0.5) * 4.4;
        const bzJit = zSide + (prng() - 0.5) * 2.2;

        // Grounded stone plinth sunk into ground + soft contact shadow
        const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.34, 1.62), stonePillarMat);
        plinth.position.set(bxJit, 0.06, bzJit);
        plinth.rotation.y = (prng() - 0.5) * 0.16;
        plinth.receiveShadow = true;
        this.epicEnvGroup.add(plinth);

        const pShadow = new THREE.Mesh(propShadowGeo, propShadowMat);
        pShadow.position.set(bxJit, 0.02, bzJit);
        this.epicEnvGroup.add(pShadow);

        // Weathered stone parapet pillar + wide cap + forged iron brazier bowl
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.16, 1.25, 1.16), stonePillarMat);
        pillar.position.set(bxJit, 0.72, bzJit);
        pillar.rotation.y = plinth.rotation.y;
        pillar.castShadow = true;
        pillar.receiveShadow = true;
        this.epicEnvGroup.add(pillar);

        const cap = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.22, 1.38), stonePillarMat);
        cap.position.set(bxJit, 1.42, bzJit);
        cap.rotation.y = plinth.rotation.y;
        cap.castShadow = true;
        this.epicEnvGroup.add(cap);

        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.60, 0.28, 0.36, 10), ironMat);
        bowl.position.set(bxJit, 1.70, bzJit);
        bowl.castShadow = true;
        this.epicEnvGroup.add(bowl);

        const ember = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.42, 0.12, 10), emberMat);
        ember.position.set(bxJit, 1.86, bzJit);
        this.epicEnvGroup.add(ember);

        const flameGrp = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.72, 7), flameOuterMat);
        flameGrp.position.set(bxJit, 2.22, bzJit);
        const flameCore = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.48, 6), flameInnerMat);
        flameCore.position.set(0, -0.06, 0);
        flameGrp.add(flameCore);
        this.epicEnvGroup.add(flameGrp);
        this.epicFlames.push(flameGrp);

        // Warm additive radial glow halo around flame
        const flameGlow = new THREE.Sprite(flameGlowMat);
        flameGlow.position.set(bxJit, 2.34, bzJit);
        flameGlow.scale.set(2.4, 2.4, 1);
        this.epicEnvGroup.add(flameGlow);

        if (prng() < 0.65) {
          addMossyShrub(bxJit + (prng() > 0.5 ? 1.35 : -1.35), bzJit - faceInward * 0.6, 0.6 + prng() * 0.35);
        }

        // Between braziers: rugged organic X-frame barricades (skip ~20% for natural breaks) & mossy shrubs
        if (bx < 64) {
          if (prng() > 0.2) {
            addSiegeStakeCluster(bx + 8 + (prng() - 0.5) * 3.2, zSide + faceInward * 0.25 + (prng() - 0.5) * 1.6, faceInward);
          }
          addMossyShrub(bx + 3.6 + (prng() - 0.5) * 2.2, zSide - faceInward * (0.9 + prng() * 1.1), 0.75 + prng() * 0.55);
          addMossyShrub(bx + 12.2 + (prng() - 0.5) * 2.2, zSide - faceInward * (0.8 + prng() * 1.1), 0.65 + prng() * 0.5);
        }

        // Heraldic border war banner pole with gold finial
        if (Math.abs(bx) > 8 && Math.abs(bx) % 32 === 16) {
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 5.4, 8), woodMat);
          pole.position.set(bxJit + 4.8, 2.6, bzJit - faceInward * 0.95);
          this.epicEnvGroup.add(pole);

          const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 1.15), bx < 0 ? allyBannerMat : enemyBannerMat);
          flag.position.set(pole.position.x + 1.15, 4.65, pole.position.z);
          this.epicEnvGroup.add(flag);
          this.epicFlags.push(flag);
        }
      }
    }

    // Surrounding verdant highland ridges
    const farHillMat = new THREE.MeshStandardMaterial({ color: '#395547', roughness: 0.9, metalness: 0.04 });
    const midHillMat = new THREE.MeshStandardMaterial({ color: '#456137', roughness: 0.88, metalness: 0.02 });
    this.epicEnvGroup.add(this.buildContinuousRidge(380, 44, -120, 42, 0.036, 0.09, 2.4, farHillMat));
    this.epicEnvGroup.add(this.buildContinuousRidge(320, 26, -70, 32, 0.048, 0.12, 6.1, midHillMat));

    // Clustered 3-tier layered conifer pine trees + extra shrubs along north slope
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#463222', roughness: 0.92 });
    const leafDark = new THREE.MeshStandardMaterial({ color: '#213c20', roughness: 0.88 });
    const leafMid = new THREE.MeshStandardMaterial({ color: '#2e4e28', roughness: 0.86 });
    const leafTop = new THREE.MeshStandardMaterial({ color: '#3a5d2e', roughness: 0.86 });

    const addPine = (tx: number, tz: number, h: number) => {
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.30, h * 0.34, 7), trunkMat);
      tr.position.set(tx, h * 0.15, tz);
      const t1 = new THREE.Mesh(new THREE.ConeGeometry(h * 0.28, h * 0.38, 8), leafDark);
      t1.position.set(tx, h * 0.42, tz);
      t1.rotation.y = prng() * Math.PI;
      t1.castShadow = true;
      const t2 = new THREE.Mesh(new THREE.ConeGeometry(h * 0.22, h * 0.34, 8), leafMid);
      t2.position.set(tx, h * 0.66, tz);
      t2.rotation.y = prng() * Math.PI;
      t2.castShadow = true;
      const t3 = new THREE.Mesh(new THREE.ConeGeometry(h * 0.15, h * 0.28, 8), leafTop);
      t3.position.set(tx, h * 0.86, tz);
      t3.rotation.y = prng() * Math.PI;
      this.epicEnvGroup.add(tr, t1, t2, t3);
    };

    for (let c = 0; c < 14; c++) {
      const cx = -104 + prng() * 208;
      const cz = -32 - prng() * 30;
      const count = 3 + Math.floor(prng() * 3);
      for (let k = 0; k < count; k++) {
        addPine(cx + (prng() - 0.5) * 9.5, cz + (prng() - 0.5) * 5.5, 4.2 + prng() * 4.0);
      }
      addMossyShrub(cx + (prng() - 0.5) * 7, cz + 2.8, 0.9 + prng() * 0.7);
    }

    // Smooth subdivided vertex-noisy boulders sunk gently into meadow with contact shadows
    for (let i = 0; i < 26; i++) {
      const r = 0.65 + prng() * 1.1;
      const bGeo = new THREE.IcosahedronGeometry(r, 2);
      const pos = bGeo.attributes.position as THREE.BufferAttribute;
      for (let vi = 0; vi < pos.count; vi++) {
        const vx = pos.getX(vi);
        const vy = pos.getY(vi);
        const vz = pos.getZ(vi);
        const n = 0.86 + 0.24 * Math.sin(vx * 3.1 + i) * Math.cos(vz * 2.7 - i * 0.7) + 0.08 * Math.sin(vy * 4.2 + i);
        pos.setXYZ(vi, vx * n, vy * n, vz * n);
      }
      smoothNonIndexedNormals(bGeo);
      const b = new THREE.Mesh(bGeo, rockMat);
      const sx = -92 + prng() * 184;
      const side = i % 3 === 0 ? 28.5 + prng() * 5.0 : -28.5 - prng() * 14;
      const syScale = 0.45 + prng() * 0.35;
      b.position.set(sx, r * syScale * 0.22 - 0.05, side);
      b.scale.set(1.2 + prng() * 0.6, syScale, 0.95 + prng() * 0.55);
      b.rotation.set(prng() * 0.3, prng() * Math.PI, prng() * 0.3);
      b.castShadow = true;
      b.receiveShadow = true;
      this.epicEnvGroup.add(b);

      const bs = new THREE.Mesh(propShadowGeo, propShadowMat);
      bs.position.set(sx, 0.018, side);
      bs.scale.setScalar(r * 1.35);
      this.epicEnvGroup.add(bs);
    }

    // Subtle sunlit atmospheric dust motes drifting across the epic warfield
    const eDustCount = 85;
    const ePos = new Float32Array(eDustCount * 3);
    for (let i = 0; i < eDustCount; i++) {
      ePos[i * 3] = (prng() - 0.5) * 164;
      ePos[i * 3 + 1] = 0.8 + prng() * 12;
      ePos[i * 3 + 2] = -26 + prng() * 52;
    }
    const eDustGeo = new THREE.BufferGeometry();
    eDustGeo.setAttribute('position', new THREE.BufferAttribute(ePos, 3));
    const eDustMat = new THREE.PointsMaterial({
      color: '#fde68a',
      size: 0.22,
      transparent: true,
      opacity: 0.36,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.epicEnvGroup.add(new THREE.Points(eDustGeo, eDustMat));

    this.allyCastleEpic = this.buildEpicCitadel('ally');
    this.allyCastleEpic.position.set(ALLY_CASTLE_X - 2.6, 0, 0);
    this.enemyCastleEpic = this.buildEpicCitadel('enemy');
    this.enemyCastleEpic.position.set(ENEMY_CASTLE_X + 2.6, 0, 0);
    this.epicEnvGroup.add(this.allyCastleEpic, this.enemyCastleEpic);
  }

  private makeTitaniumRoadTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 2048;
    c.height = 1024;
    const ctx = c.getContext('2d')!;
    const bgGrad = ctx.createLinearGradient(0, 0, 0, c.height);
    bgGrad.addColorStop(0, '#0f172a');
    bgGrad.addColorStop(0.22, '#1e2c44');
    bgGrad.addColorStop(0.5, '#2b3e5c');
    bgGrad.addColorStop(0.78, '#1e2c44');
    bgGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, c.width, c.height);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 4;
    for (let x = 0; x < c.width; x += 128) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, c.height);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(56, 189, 248, 0.72)';
    ctx.fillRect(0, c.height * 0.06, c.width, 6);
    ctx.fillRect(0, c.height * 0.94 - 6, c.width, 6);
    ctx.fillStyle = 'rgba(251, 191, 36, 0.42)';
    ctx.fillRect(0, c.height * 0.5 - 3, c.width, 6);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAniso;
    return tex;
  }

  private makeCrystalSeaTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    const bg = ctx.createLinearGradient(0, 0, 512, 512);
    bg.addColorStop(0, '#07112b');
    bg.addColorStop(0.5, '#0c214a');
    bg.addColorStop(1, '#07112b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
    ctx.lineWidth = 2;
    for (let i = -512; i <= 1024; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 512, 512);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(i, 512);
      ctx.lineTo(i + 512, 0);
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(22, 18);
    return tex;
  }

  private buildScifiEnvironment(): void {
    this.scifiSkyMat = new THREE.ShaderMaterial({
      uniforms: {
        topColor: { value: new THREE.Color('#0f172a') },
        horizonColor: { value: new THREE.Color('#1d4ed8') },
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform float uTime;
        varying vec3 vWorldPos;
        void main() {
          vec3 d = normalize(vWorldPos);
          float h = clamp(d.y * 1.4 + 0.12, 0.0, 1.0);
          vec3 col = mix(horizonColor, topColor, pow(h, 0.65));
          float aur = sin(d.x * 7.0 + uTime * 0.2) * cos(d.z * 5.0 - uTime * 0.15);
          col += smoothstep(0.4, 0.9, aur) * vec3(0.12, 0.36, 0.56) * h;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
    });
    this.scifiEnvGroup.add(new THREE.Mesh(new THREE.SphereGeometry(320, 24, 16), this.scifiSkyMat));

    const seaMat = new THREE.MeshStandardMaterial({
      map: this.makeCrystalSeaTexture(),
      emissive: '#0c4a6e',
      emissiveIntensity: 0.22,
      roughness: 0.36,
      metalness: 0.48,
    });
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(460, 360), seaMat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = -0.35;
    sea.receiveShadow = true;
    this.scifiEnvGroup.add(sea);

    const roadMat = new THREE.MeshStandardMaterial({
      map: this.makeTitaniumRoadTexture(),
      roughness: 0.34,
      metalness: 0.46,
    });
    const road = new THREE.Mesh(new THREE.PlaneGeometry(182, 50.0), roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.y = 0.02;
    road.receiveShadow = true;
    this.scifiEnvGroup.add(road);

    const curbMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.28, metalness: 0.8 });
    const railNeonMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#38bdf8').multiplyScalar(1.4), toneMapped: false });
    for (const zOff of [-25.2, 25.2]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(182, 0.48, 0.8), curbMat);
      curb.position.set(0, 0.05, zOff);
      curb.receiveShadow = true;
      this.scifiEnvGroup.add(curb);

      const rail = new THREE.Mesh(new THREE.BoxGeometry(182, 0.12, 0.18), railNeonMat);
      rail.position.set(0, 0.35, zOff + (zOff < 0 ? 0.35 : -0.35));
      this.scifiEnvGroup.add(rail);
    }

    this.midReactorRing = new THREE.Mesh(
      new THREE.RingGeometry(7.5, 8.3, 48),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color('#38bdf8').multiplyScalar(1.45),
        transparent: true,
        opacity: 0.62,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.midReactorRing.rotation.x = -Math.PI / 2;
    this.midReactorRing.position.y = 0.05;
    this.scifiEnvGroup.add(this.midReactorRing);

    const pylonMat = new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.26, metalness: 0.82 });
    const allyCrysMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#38bdf8').multiplyScalar(1.45), toneMapped: false });
    const enemyCrysMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#f43f5e').multiplyScalar(1.45), toneMapped: false });
    this.obeliskCrystals = [];
    for (const tx of [-60, -40, -20, 0, 20, 40, 60]) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.56, 2.2, 6), pylonMat);
      base.position.set(tx, 1.1, -26.5);
      this.scifiEnvGroup.add(base);
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.56, 0), tx <= 0 ? allyCrysMat : enemyCrysMat);
      crystal.scale.set(0.75, 1.5, 0.75);
      crystal.position.set(tx, 3.25, -26.5);
      this.scifiEnvGroup.add(crystal);
      this.obeliskCrystals.push(crystal);
    }

    const farRidgeMat = new THREE.MeshStandardMaterial({ color: '#1e3a6e', roughness: 0.62, metalness: 0.34, emissive: '#0f2557', emissiveIntensity: 0.14 });
    this.scifiEnvGroup.add(this.buildContinuousRidge(420, 44, -125, 36, 0.04, 0.11, 1.2, farRidgeMat));

    const monoBodyMat = new THREE.MeshStandardMaterial({ color: '#93c5fd', metalness: 0.78, roughness: 0.22, emissive: '#0284c7', emissiveIntensity: 0.42 });
    this.monoliths = [];
    const prng = seededRand(4096);
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(1.4, 0), monoBodyMat);
      m.scale.set(0.75, 3.2 + prng() * 2.5, 0.75);
      m.position.set(-110 + (i / 11) * 220, 6.5 + prng() * 8.0, -42 - prng() * 34);
      this.scifiEnvGroup.add(m);
      this.monoliths.push(m);
    }

    const dustCount = 90;
    const positions = new Float32Array(dustCount * 3);
    const speeds = new Float32Array(dustCount);
    for (let i = 0; i < dustCount; i++) {
      positions[i * 3] = (prng() - 0.5) * 164;
      positions[i * 3 + 1] = 0.8 + prng() * 14;
      positions[i * 3 + 2] = -28 + prng() * 56;
      speeds[i] = 0.4 + prng() * 0.7;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.dustMat = new THREE.PointsMaterial({ color: '#bae6fd', size: 0.28, transparent: true, opacity: 0.62, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.dustPoints = new THREE.Points(dustGeo, this.dustMat);
    this.dustSpeeds = speeds;
    this.scifiEnvGroup.add(this.dustPoints);

    this.allyCastleScifi.position.set(ALLY_CASTLE_X - 3.6, 0, 0);
    this.enemyCastleScifi.position.set(ENEMY_CASTLE_X + 3.6, 0, 0);
    this.scifiEnvGroup.add(this.allyCastleScifi, this.enemyCastleScifi);
    this.rebuildProps();
  }

  public rebuildProps(): void {
    this.markDirty();
    this.allyCastleScifi.clear();
    this.enemyCastleScifi.clear();
    this.allyOrbRing1 = null;
    this.enemyOrbRing1 = null;

    const allyFort = this.registry.instantiate('fortress_ally', '#38bdf8', this.quality !== 'low');
    allyFort.root.rotation.y = Math.PI / 2;
    allyFort.root.scale.setScalar(2.4);
    this.allyCastleScifi.add(allyFort.root);

    const aRing1 = new THREE.Mesh(
      new THREE.TorusGeometry(4.4, 0.12, 8, 36),
      new THREE.MeshBasicMaterial({ color: new THREE.Color('#38bdf8').multiplyScalar(1.45), transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    );
    aRing1.rotation.x = Math.PI / 2;
    aRing1.position.set(0, 8.2, 0);
    this.allyOrbRing1 = aRing1;
    this.allyCastleScifi.add(aRing1);

    const enemyFort = this.registry.instantiate('fortress_enemy', '#f43f5e', this.quality !== 'low');
    enemyFort.root.rotation.y = -Math.PI / 2;
    enemyFort.root.scale.setScalar(2.5);
    this.enemyCastleScifi.add(enemyFort.root);

    const rMat1 = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fb923c').multiplyScalar(1.5), transparent: true, opacity: 0.74, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.enemyOrbRing1 = new THREE.Mesh(new THREE.TorusGeometry(3.1, 0.12, 8, 32), rMat1);
    this.enemyOrbRing1.position.set(0, 12.6, 0);
    this.enemyOrbRing1.rotation.set(Math.PI / 3, 0.4, 0);
    this.enemyCastleScifi.add(this.enemyOrbRing1);
  }

  public applyStageTheme(stage: StageDefinition): void {
    this.markDirty();
    if (this.scifiSkyMat) {
      this.scifiSkyMat.uniforms.topColor.value.set(stage.skyTopColor);
      this.scifiSkyMat.uniforms.horizonColor.value.set(stage.horizonColor);
    }
    if (this.epicSkyMat) {
      this.epicSkyMat.uniforms.topColor.value.set(stage.skyTopColor).lerp(new THREE.Color('#1e4b8f'), 0.42);
      this.epicSkyMat.uniforms.horizonColor.value.set(stage.horizonColor).lerp(new THREE.Color('#f0c88c'), 0.48);
    }
  }

  private computeClampedDpr(q: QualityTier, w: number, h: number): number {
    const raw = window.devicePixelRatio || 1;
    let dpr = q === 'high' ? Math.max(2, Math.min(raw, 3)) : q === 'medium' ? Math.min(Math.max(raw, 1.5), 2.0) : Math.min(raw, 1.25);
    if (w > 0 && h > 0) {
      const capW = 3840 / w;
      const capH = 2160 / h;
      dpr = Math.max(1, Math.min(dpr, capW, capH));
    }
    return dpr;
  }

  public applyQuality(q: QualityTier): void {
    this.quality = q;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const dpr = this.computeClampedDpr(q, w, h);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(w, h);
      if (this.bloomPass) {
        this.bloomPass.setSize(Math.max(1, Math.round(w * 0.5)), Math.max(1, Math.round(h * 0.5)));
      }
      if (this.fxaaPass) {
        this.fxaaPass.material.uniforms['resolution'].value.set(1 / Math.max(1, w * dpr), 1 / Math.max(1, h * dpr));
        this.fxaaPass.enabled = q !== 'low';
      }
    }
    if (this.bloomPass) this.bloomPass.enabled = q !== 'low';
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
    this.markDirty();
  }

  private bindInputEvents(): void {
    const dom = this.renderer.domElement;
    dom.style.touchAction = 'none';

    dom.addEventListener('pointerdown', (e) => {
      this.activePointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      if (this.activePointers.size === 1) {
        this.isDragging = true;
        this.pointerDownX = e.offsetX;
        this.pointerMoved = false;
      } else if (this.activePointers.size === 2) {
        const pts = Array.from(this.activePointers.values());
        this.lastPinchDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      }
    });

    dom.addEventListener('pointermove', (e) => {
      if (!this.activePointers.has(e.pointerId)) return;
      this.activePointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });

      if (this.activePointers.size === 2) {
        const pts = Array.from(this.activePointers.values());
        const d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (this.lastPinchDist > 0) {
          this.userZoom = Math.max(0.45, Math.min(1.65, this.userZoom * (this.lastPinchDist / Math.max(10, d))));
          this.markDirty(2);
        }
        this.lastPinchDist = d;
        this.pointerMoved = true;
        return;
      }

      if (this.isDragging) {
        const dx = e.offsetX - this.pointerDownX;
        if (Math.abs(dx) > 6) this.pointerMoved = true;
        this.pointerDownX = e.offsetX;
        this.manualPanX = Math.max(-64, Math.min(64, this.manualPanX - dx * 0.11));
        this.markDirty(2);
      }
    });

    const onUp = (e: PointerEvent) => {
      const wasClick = this.activePointers.size === 1 && !this.pointerMoved;
      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size < 2) this.lastPinchDist = 0;
      if (this.activePointers.size === 0) this.isDragging = false;

      if (wasClick && this.onTapGround) {
        const cw = Math.max(1, dom.clientWidth);
        const ch = Math.max(1, dom.clientHeight);
        const nx = (e.offsetX / cw) * 2 - 1;
        const ny = -(e.offsetY / ch) * 2 + 1;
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
      this.userZoom = Math.max(0.45, Math.min(1.65, this.userZoom + Math.sign(e.deltaY) * 0.08));
      this.markDirty(2);
    }, { passive: false });
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.manualPanX = 0;
    this.markDirty();
  }

  public isManuallyPanned(): boolean {
    return Math.abs(this.manualPanX) > 2.5;
  }

  public resetPan(): void {
    this.manualPanX = 0;
    this.markDirty();
  }

  public resize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.lastWidth = w;
    this.lastHeight = h;
    const isPortrait = w < h;
    const targetFov = isPortrait ? 42 : 36;
    if (this.camera.fov !== targetFov) this.camera.fov = targetFov;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const dpr = this.computeClampedDpr(this.quality, w, h);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(w, h);
      if (this.bloomPass) {
        this.bloomPass.setSize(Math.max(1, Math.round(w * 0.5)), Math.max(1, Math.round(h * 0.5)));
      }
      if (this.fxaaPass) {
        this.fxaaPass.material.uniforms['resolution'].value.set(1 / Math.max(1, w * dpr), 1 / Math.max(1, h * dpr));
      }
    }
    this.markDirty();
  }

  private castleSmokeTimer = 0;

  public sync(engine: BattleEngine, dt: number): void {
    if (this.container.clientWidth !== this.lastWidth || this.container.clientHeight !== this.lastHeight) {
      this.resize();
    }

    const events = engine.drainEvents();
    let slashCount = 0;
    for (const ev of events) {
      if (ev.kind === 'sfx') {
        const pan = ev.x !== undefined ? Math.max(-0.85, Math.min(0.85, ev.x / 62)) : 0;
        this.audio.play(ev.sound, false, pan);
      } else if (ev.kind === 'shake') {
        this.shakeAmp = Math.max(this.shakeAmp, ev.intensity);
        if (ev.intensity >= 0.55) this.hitstopTimer = Math.max(this.hitstopTimer, 0.025);
      } else if (ev.kind === 'slash') {
        // Throttle slash ribbons slightly in 300-man brawls so visual clarity stays razor sharp
        if (slashCount < 14) {
          this.vfx.handleEvent(ev);
          slashCount++;
        }
      } else if (ev.kind === 'projectile') {
        this.vfx.handleEvent(ev);
      } else if (ev.kind === 'damage') {
        if (ev.isCrit || Math.random() < 0.28) {
          this.vfx.spawnHitBurst(ev.x, ev.y - 0.35, ev.z, ev.isCrit ? '#fde047' : '#fff7ed', ev.isCrit);
        }
        if (this.damageMode !== 'off') {
          const isMinimal = this.damageMode === 'minimal';
          const cap = isMinimal ? 4 : 10;
          const allow = isMinimal ? (ev.amount >= 90 || (ev.isCrit && ev.amount >= 55)) : (ev.isCrit || ev.amount >= 30);
          if (allow && this.floaters.length < cap) {
            this.floaters.push({
              id: this.floaterSeq++,
              x: ev.x + (Math.random() - 0.5) * 2.4,
              y: ev.y + 0.9 + Math.random() * 0.6,
              z: ev.z,
              vx: (Math.random() - 0.5) * 2.6,
              vy: ev.isCrit ? 3.8 : 2.8,
              gravity: 7.0,
              text: `${ev.amount}`,
              color: ev.isCrit ? '#fde047' : ev.damageType === 'magic' ? '#7dd3fc' : '#f8fafc',
              scale: ev.isCrit ? 1.0 : 0.86,
              isCrit: ev.isCrit,
              t: 0,
              dur: ev.isCrit ? 0.62 : 0.45,
            });
          }
        }
      } else if (ev.kind === 'death') {
        if (Math.random() < 0.35) {
          this.vfx.spawnDeathPop(ev.x, 0.7, ev.z, ev.team === 'ally' ? '#60a5fa' : '#f43f5e');
        }
      } else if (ev.kind === 'rally') {
        this.vfx.handleEvent({ kind: 'shockwave', x: 0, z: 0, color: ev.orderType === 'charge' ? '#f59e0b' : '#38bdf8', radius: 14 });
      } else {
        this.vfx.handleEvent(ev);
      }
    }

    let simDt = dt;
    if (this.hitstopTimer > 0 && dt > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      simDt = 0;
    }
    this.elapsed += simDt;
    const combatActive = dt > 0 && engine.status === 'playing';
    this.audio.syncAmbience(combatActive, combatActive ? Math.min(1, engine.units.length / 180) : 0);

    if (this.midBannerCloth) {
      this.midBannerCloth.rotation.y = Math.sin(this.elapsed * 4.2) * 0.24;
    }
    if (engine.bannerOwner !== this.lastBannerOwner) {
      this.lastBannerOwner = engine.bannerOwner;
      const hex = engine.bannerOwner === 'ally' ? '#38bdf8' : engine.bannerOwner === 'enemy' ? '#f43f5e' : '#facc15';
      this.midBannerRingMat?.color.set(hex);
      this.midBannerOrbMat?.color.set(hex).multiplyScalar(1.3);
      this.midBannerClothMat?.color.set(hex);
      this.midBannerClothMat?.emissive.set(hex);
      this.markDirty(2);
    }

    if (this.epicSkyMat) this.epicSkyMat.uniforms.uTime.value = this.elapsed;
    if (this.scifiSkyMat) this.scifiSkyMat.uniforms.uTime.value = this.elapsed;

    // Animate flags & brazier flames in Epic mode
    if (this.battleTheme === 'epic') {
      for (let i = 0; i < this.epicFlags.length; i++) {
        this.epicFlags[i].rotation.y = Math.sin(this.elapsed * 3.8 + i * 0.9) * 0.22;
      }
      for (let i = 0; i < this.epicFlames.length; i++) {
        const sc = 0.88 + Math.sin(this.elapsed * 14 + i * 1.7) * 0.16;
        this.epicFlames[i].scale.set(sc, 0.9 + Math.sin(this.elapsed * 18 + i) * 0.2, sc);
      }
    } else {
      if (this.allyOrbRing1) this.allyOrbRing1.rotation.z += simDt * 0.65;
      if (this.enemyOrbRing1) {
        this.enemyOrbRing1.rotation.z += simDt * 1.1;
        this.enemyOrbRing1.rotation.y += simDt * 0.42;
      }
      if (this.midReactorRing) this.midReactorRing.rotation.z += simDt * 0.3;
      for (let i = 0; i < this.obeliskCrystals.length; i++) {
        const c = this.obeliskCrystals[i];
        c.rotation.y += simDt * 1.2;
        c.position.y = 3.25 + Math.sin(this.elapsed * 2.2 + i) * 0.18;
      }
      for (let i = 0; i < this.monoliths.length; i++) {
        this.monoliths[i].rotation.y += simDt * 0.24;
      }
      if (this.dustPoints && this.dustSpeeds && simDt > 0) {
        const attr = this.dustPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
        const arr = attr.array as Float32Array;
        for (let i = 0; i < this.dustSpeeds.length; i++) {
          const sp = this.dustSpeeds[i];
          arr[i * 3] += simDt * sp * 0.4;
          arr[i * 3 + 1] += simDt * sp * 0.6;
          if (arr[i * 3 + 1] > 14.5) arr[i * 3 + 1] = 0.8;
          if (arr[i * 3] > 82) arr[i * 3] = -82;
        }
        attr.needsUpdate = true;
      }
    }

    // Castle hit shudder
    if (this.prevAllyCastleHp >= 0 && engine.allyCastleHp < this.prevAllyCastleHp) this.allyCastleShake = 0.2;
    if (this.prevEnemyCastleHp >= 0 && engine.enemyCastleHp < this.prevEnemyCastleHp) this.enemyCastleShake = 0.2;
    this.prevAllyCastleHp = engine.allyCastleHp;
    this.prevEnemyCastleHp = engine.enemyCastleHp;
    if (this.allyCastleShake > 0) this.allyCastleShake = Math.max(0, this.allyCastleShake - dt);
    if (this.enemyCastleShake > 0) this.enemyCastleShake = Math.max(0, this.enemyCastleShake - dt);
    const aj = this.allyCastleShake > 0 ? Math.sin(performance.now() * 0.06) * 0.18 : 0;
    const ej = this.enemyCastleShake > 0 ? Math.sin(performance.now() * 0.06) * 0.18 : 0;
    this.allyCastleEpic.position.x = ALLY_CASTLE_X - 2.6 + aj;
    this.enemyCastleEpic.position.x = ENEMY_CASTLE_X + 2.6 + ej;
    this.allyCastleScifi.position.x = ALLY_CASTLE_X - 3.6 + aj;
    this.enemyCastleScifi.position.x = ENEMY_CASTLE_X + 3.6 + ej;

    this.castleSmokeTimer += simDt;
    if (this.castleSmokeTimer >= 0.42) {
      this.castleSmokeTimer = 0;
      if (engine.allyCastleHp / Math.max(1, engine.allyCastleMaxHp) < 0.55) {
        this.vfx.spawnSmoke(ALLY_CASTLE_X - 2.8, 7.5, 0, Math.random() < 0.4);
      }
      if (engine.enemyCastleHp / Math.max(1, engine.enemyCastleMaxHp) < 0.55) {
        this.vfx.spawnSmoke(ENEMY_CASTLE_X + 2.8, 7.5, 0, Math.random() < 0.45);
      }
    }

    // ========= 42°–45° Grand Tactical Warfield Camera =========
    const aspect = Math.max(0.72, this.container.clientWidth / Math.max(1, this.container.clientHeight));
    const isPortrait = aspect < 1.0;
    const targetFov = isPortrait ? 42 : 36;
    if (this.camera.fov !== targetFov) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(targetFov * 0.5));

    const alive = engine.units.filter((u) => !u.dead);
    let frontMid = 0;
    if (alive.length > 0) {
      const allyMax = alive.filter((u) => u.team === 'ally').reduce((m, u) => Math.max(m, u.x), ALLY_CASTLE_X + 10);
      const enemyMin = alive.filter((u) => u.team === 'enemy').reduce((m, u) => Math.min(m, u.x), ENEMY_CASTLE_X - 10);
      frontMid = Math.max(-56, Math.min(56, (allyMax + enemyMin) * 0.5));
    }

    let targetX = 0;
    if (this.cameraMode === 'follow') {
      targetX = Math.max(-58, Math.min(58, frontMid + this.manualPanX));
    } else if (this.cameraMode === 'hero') {
      targetX = Math.max(-48, Math.min(48, frontMid * 0.45 + this.manualPanX));
    } else {
      targetX = Math.max(-56, Math.min(56, frontMid * 0.65 + this.manualPanX));
    }
    if (dt === 0) {
      this.currentFocusX = targetX;
    } else {
      this.currentFocusX += (targetX - this.currentFocusX) * Math.min(1, dt * 4.5);
    }

    let slant: number;
    let baseHeight: number;
    let baseDist: number;
    let lookY: number;
    if (this.cameraMode === 'overview') {
      // Classic 42° Total-War oblique overview showing sweeping 44m depth + massive horizontal span
      const desiredSpan = isPortrait ? 64 : 88;
      slant = Math.max(46, Math.min(82, desiredSpan / (2 * tanHalf * aspect)));
      baseHeight = slant * 0.66;
      baseDist = slant * 0.75;
      lookY = 1.2;
    } else if (this.cameraMode === 'follow') {
      // Closer 33° heroic charge angle
      const desiredSpan = isPortrait ? 34 : 44;
      slant = Math.max(24, Math.min(48, desiredSpan / (2 * tanHalf * aspect)));
      baseHeight = slant * 0.54;
      baseDist = slant * 0.84;
      lookY = 1.4;
    } else {
      // High 55° strategic bird's-eye view
      const desiredSpan = isPortrait ? 80 : 116;
      slant = Math.max(58, Math.min(96, desiredSpan / (2 * tanHalf * aspect)));
      baseHeight = slant * 0.82;
      baseDist = slant * 0.57;
      lookY = 0.8;
    }
    const dist = baseDist * this.userZoom;
    const height = baseHeight * this.userZoom;

    const shakeX = this.shakeAmp > 0.01 ? (Math.random() - 0.5) * this.shakeAmp * 1.3 : 0;
    const shakeY = this.shakeAmp > 0.01 ? (Math.random() - 0.5) * this.shakeAmp * 1.0 : 0;
    this.shakeAmp *= Math.max(0, 1 - dt * 5.2);

    this.camera.position.set(this.currentFocusX + shakeX, height + shakeY, dist);
    this.camera.lookAt(this.currentFocusX, lookY, 0);

    // Track tight shadow frustum to camera focus for ~2x crisper texel density
    if (this.quality !== 'low' && Math.abs(this.sunLight.target.position.x - this.currentFocusX) > 1.5) {
      this.sunLight.target.position.set(this.currentFocusX, 0, 0);
      this.sunLight.position.set(this.currentFocusX - 38, 62, 48);
      this.sunLight.target.updateMatrixWorld();
      this.renderer.shadowMap.needsUpdate = true;
    }

    // ========= Hybrid Rendering: Instanced Regiments + Skinned GLB Titans =========
    const instancedUnits: UnitInstance[] = [];
    const unitLookup = new Map<number, UnitInstance>();
    for (const u of engine.units) unitLookup.set(u.uid, u);
    const isEpicTheme = this.battleTheme === 'epic';

    const seenTitans = new Set<number>();
    const castShadow = this.quality !== 'low';
    let visualsChanged = false;

    this.dustSpawnTimer += simDt;
    const emitDust = this.dustSpawnTimer >= 0.14;
    if (emitDust) this.dustSpawnTimer = 0;
    let dustCount = 0;

    for (const u of engine.units) {
      if (isInstancedLegionUnit(u.modelId)) {
        instancedUnits.push(u);
        if (emitDust && u.isCharging && !u.dead && dustCount < 6) {
          this.vfx.spawnChargeDust(u.x, u.z, u.facing);
          dustCount++;
        }
        continue;
      }
      seenTitans.add(u.uid);
      let vis = this.visuals.get(u.uid);
      if (!vis) {
        vis = new UnitVisual(u, this.registry, castShadow);
        this.scene.add(vis.root);
        this.visuals.set(u.uid, vis);
        visualsChanged = true;
      }
      const tgt = u.targetUid !== null ? unitLookup.get(u.targetUid) : undefined;
      vis.update(
        u,
        this.registry,
        castShadow,
        this.camera.quaternion,
        simDt,
        this.elapsed,
        tgt && !tgt.dead ? { x: tgt.x, z: tgt.z } : null,
        isEpicTheme,
      );
    }
    for (const [uid, vis] of this.visuals.entries()) {
      if (!seenTitans.has(uid)) {
        this.scene.remove(vis.root);
        vis.dispose();
        this.visuals.delete(uid);
        visualsChanged = true;
      }
    }
    const instancedCountChanged = instancedUnits.length !== this.lastInstancedCount;
    if (visualsChanged || instancedCountChanged) this.markDirty(2);

    // When paused and nothing changed (no camera move, resize, theme swap, new GLB or unit count change),
    // stay truly idle (0% CPU/GPU) so battery stays cool and headless/mobile capture never starves.
    if (
      dt === 0 &&
      !visualsChanged &&
      !instancedCountChanged &&
      this.dirtyPausedFrames <= 0 &&
      this.shakeAmp <= 0.01 &&
      events.length === 0
    ) {
      return;
    }

    this.lastInstancedCount = instancedUnits.length;
    this.legionRenderer.sync(
      instancedUnits,
      simDt,
      this.elapsed,
      engine.chargeOrderActiveTimer > 0,
      engine.shieldWallActiveTimer > 0,
      castShadow,
      unitLookup,
    );

    this.vfx.syncDrops(engine.drops, simDt, this.elapsed);
    this.vfx.update(simDt);

    // Project clean small floating damage numbers
    if (this.damageMode !== 'off' && this.floaters.length > 0) {
      const cw = this.container.clientWidth;
      const ch = this.container.clientHeight;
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
            x: (tmp.x * 0.5 + 0.5) * cw,
            y: (-tmp.y * 0.5 + 0.5) * ch,
            text: fl.text,
            color: fl.color,
            scale: fl.scale,
            opacity: 1 - Math.pow(p, 1.8),
            isCrit: fl.isCrit,
          });
        }
      }
      this.hadFloaters = proj.length > 0;
      this.onFloaters?.(proj);
    } else if (this.hadFloaters) {
      this.hadFloaters = false;
      this.onFloaters?.([]);
    }

    const wasDirtyPaused = dt === 0 && this.dirtyPausedFrames > 0;
    if (wasDirtyPaused) this.dirtyPausedFrames--;
    if (this.quality !== 'low') {
      if (dt > 0) {
        this.shadowFrameCounter++;
        if (this.shadowFrameCounter % 2 === 1 || visualsChanged || instancedCountChanged) {
          this.renderer.shadowMap.needsUpdate = true;
        }
      } else if (visualsChanged || instancedCountChanged || wasDirtyPaused) {
        this.renderer.shadowMap.needsUpdate = true;
      }
    }

    if (this.quality !== 'low' && this.composer) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  public clearUnits(): void {
    this.audio.syncAmbience(false, 0);
    for (const vis of this.visuals.values()) {
      this.scene.remove(vis.root);
      vis.dispose();
    }
    this.visuals.clear();
    this.legionRenderer.clear();
    this.vfx.clearAll();
    this.floaters = [];
    this.prevAllyCastleHp = -1;
    this.prevEnemyCastleHp = -1;
    this.allyCastleShake = 0;
    this.enemyCastleShake = 0;
    this.hitstopTimer = 0;
    this.markDirty();
  }

  public dispose(): void {
    this.audio.syncAmbience(false, 0);
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.clearUnits();
    this.legionRenderer.dispose();
    this.bloomPass?.dispose();
    this.fxaaPass?.dispose();
    this.bloomPass = null;
    this.fxaaPass = null;
    this.composerTarget?.dispose();
    this.envTarget?.dispose();
    this.composer = null;
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}
