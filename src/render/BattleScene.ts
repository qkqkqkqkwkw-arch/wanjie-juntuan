import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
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
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.maxAniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy?.() || 1);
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

    this.hemiLight = new THREE.HemisphereLight('#d6e6ff', '#4a4332', 0.68);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff1d0', 2.0);
    this.sunLight.position.set(-42, 68, 52);
    this.sunLight.castShadow = this.quality !== 'low';
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.left = -74;
    this.sunLight.shadow.camera.right = 74;
    this.sunLight.shadow.camera.top = 34;
    this.sunLight.shadow.camera.bottom = -34;
    this.sunLight.shadow.camera.near = 6;
    this.sunLight.shadow.camera.far = 210;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.025;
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
    this.setBattleTheme(this.battleTheme);

    this.applyQuality(this.quality);
    this.vfx = new VfxManager(this.scene, this.registry);
    this.bindInputEvents();
  }

  private markDirty(frames = 4): void {
    this.dirtyPausedFrames = Math.max(this.dirtyPausedFrames, frames);
    this.renderer.shadowMap.needsUpdate = true;
  }

  private initComposer(w: number, h: number): void {
    try {
      const target = new THREE.WebGLRenderTarget(Math.max(1, w), Math.max(1, h), {
        type: THREE.HalfFloatType,
        samples: 0,
      });
      const composer = new EffectComposer(this.renderer, target);
      const renderPass = new RenderPass(this.scene, this.camera);
      const bloomPass = new UnrealBloomPass(
        new THREE.Vector2(Math.max(1, Math.round(w * 0.5)), Math.max(1, Math.round(h * 0.5))),
        0.22,
        0.28,
        1.12,
      );
      const outputPass = new OutputPass();
      composer.addPass(renderPass);
      composer.addPass(bloomPass);
      composer.addPass(outputPass);
      this.composerTarget = target;
      this.composer = composer;
      this.bloomPass = bloomPass;
    } catch {
      this.composer = null;
      this.bloomPass = null;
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
        this.scene.fog.color.set('#d8c8a8');
        this.scene.fog.density = 0.0020;
      }
      this.hemiLight.color.set('#d6e6ff');
      this.hemiLight.groundColor.set('#5a4e36');
      this.hemiLight.intensity = 0.72;
      this.sunLight.color.set('#fff1d0');
      this.sunLight.intensity = 2.05;
      this.rimCyan.color.set('#93c5fd');
      this.rimCyan.intensity = 0.65;
      this.rimViolet.color.set('#fed7aa');
      this.rimViolet.intensity = 0.42;
      this.scene.environmentIntensity = 0.56;
      if (this.bloomPass) this.bloomPass.strength = 0.16;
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

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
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

    // Wide fortified curtain wall spanning Z so 29m army hits an authentic castle front!
    const wall = new THREE.Mesh(new THREE.BoxGeometry(3.4, 5.4, 24.0), stoneMat);
    wall.position.set(0, 2.7, 0);
    wall.castShadow = true;
    wall.receiveShadow = true;
    g.add(wall);

    // Battlement crenelations along wall top
    for (let z = -10.8; z <= 10.8; z += 2.4) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.95, 1.15, 1.25), stoneMat);
      m.position.set(isAlly ? 1.2 : -1.2, 5.85, z);
      m.castShadow = true;
      g.add(m);
    }

    // Grand dark arched gate facing the war-plain
    const gate = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 3.8, 5.6),
      new THREE.MeshStandardMaterial({ color: '#111827', roughness: 0.85, metalness: 0.35 }),
    );
    gate.position.set(isAlly ? 1.35 : -1.35, 1.9, 0);
    g.add(gate);

    // 4 flanking bastion towers with conical roofs & heraldic banners
    for (const [tz, txOff, h, r] of [
      [-11.8, 0.2, 9.2, 2.6],
      [11.8, 0.2, 9.2, 2.6],
      [-5.2, -1.8, 10.6, 2.2],
      [5.2, -1.8, 10.6, 2.2],
    ]) {
      const tw = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.92, r, h, 8), stoneMat);
      tw.position.set(isAlly ? txOff - 0.6 : -txOff + 0.6, h * 0.5, tz);
      tw.castShadow = true;
      tw.receiveShadow = true;
      g.add(tw);

      const roof = new THREE.Mesh(new THREE.ConeGeometry(r * 1.18, 4.4, 8), trimMat);
      roof.position.set(tw.position.x, h + 2.1, tz);
      roof.castShadow = true;
      g.add(roof);

      const spire = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.4, 6), goldMat);
      spire.position.set(tw.position.x, h + 4.8, tz);
      g.add(spire);

      const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 1.35), flagMat);
      flag.position.set(tw.position.x + (isAlly ? 1.4 : -1.4), h + 4.1, tz);
      g.add(flag);
      this.epicFlags.push(flag);
    }

    // Towering Central Royal Keep / Dread Citadel
    const keep = new THREE.Mesh(new THREE.BoxGeometry(6.8, 13.5, 8.8), stoneMat);
    keep.position.set(isAlly ? -4.2 : 4.2, 6.75, 0);
    keep.castShadow = true;
    keep.receiveShadow = true;
    g.add(keep);

    const kRoof = new THREE.Mesh(new THREE.ConeGeometry(5.6, 5.2, 4), trimMat);
    kRoof.position.set(keep.position.x, 16.0, 0);
    kRoof.rotation.y = Math.PI / 4;
    kRoof.castShadow = true;
    g.add(kRoof);

    const orb = new THREE.Mesh(new THREE.OctahedronGeometry(1.15, 0), goldMat);
    orb.position.set(keep.position.x, 19.6, 0);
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

    // Huge surrounding highland meadow carpet + 142×34.5m organic war-plain with subtle bump grain
    const valleyMat = new THREE.MeshStandardMaterial({ color: '#314925', roughness: 0.94, metalness: 0.0 });
    const valley = new THREE.Mesh(new THREE.PlaneGeometry(460, 360), valleyMat);
    valley.rotation.x = -Math.PI / 2;
    valley.position.y = -0.18;
    valley.receiveShadow = true;
    this.epicEnvGroup.add(valley);

    const plainMat = new THREE.MeshStandardMaterial({
      map: this.makeEpicPlainTexture(),
      bumpMap: this.makeEpicBumpTexture(),
      bumpScale: 0.16,
      roughness: 0.90,
      metalness: 0.03,
    });
    const plain = new THREE.Mesh(new THREE.PlaneGeometry(142, 34.5), plainMat);
    plain.rotation.x = -Math.PI / 2;
    plain.position.y = 0.0;
    plain.receiveShadow = true;
    this.epicEnvGroup.add(plain);

    // Authentic weathered stone parapet pillars + iron bowl braziers + heraldic banners + low stone curbs
    const stonePillarMat = new THREE.MeshStandardMaterial({ color: '#78716c', roughness: 0.86, metalness: 0.08 });
    const ironMat = new THREE.MeshStandardMaterial({ color: '#27272a', roughness: 0.42, metalness: 0.78 });
    const emberMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ea580c').multiplyScalar(1.35), toneMapped: false });
    const flameOuterMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#f97316').multiplyScalar(1.45), toneMapped: false });
    const flameInnerMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fef08a').multiplyScalar(1.5), toneMapped: false });
    const woodMat = new THREE.MeshStandardMaterial({ color: '#5c4028', roughness: 0.88 });
    const allyBannerMat = new THREE.MeshStandardMaterial({ map: this.makeHeraldicFlagTexture(true), roughness: 0.82, side: THREE.DoubleSide });
    const enemyBannerMat = new THREE.MeshStandardMaterial({ map: this.makeHeraldicFlagTexture(false), roughness: 0.82, side: THREE.DoubleSide });
    const rockMat = new THREE.MeshStandardMaterial({ color: '#6b675e', roughness: 0.92, metalness: 0.04 });

    for (const zSide of [-17.6, 17.6]) {
      for (let bx = -48; bx <= 48; bx += 16) {
        // Low weathered stone curb block segment instead of rigid fence rail
        const curb = new THREE.Mesh(new THREE.BoxGeometry(14.8, 0.56, 0.92), stonePillarMat);
        curb.position.set(bx, 0.24, zSide + (zSide < 0 ? 0.5 : -0.5));
        curb.castShadow = true;
        curb.receiveShadow = true;
        this.epicEnvGroup.add(curb);

        // Weathered stone parapet pillar + wide cap + forged iron brazier bowl
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.22, 1.35, 1.22), stonePillarMat);
        pillar.position.set(bx, 0.68, zSide);
        pillar.castShadow = true;
        pillar.receiveShadow = true;
        this.epicEnvGroup.add(pillar);

        const cap = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.24, 1.42), stonePillarMat);
        cap.position.set(bx, 1.42, zSide);
        cap.castShadow = true;
        this.epicEnvGroup.add(cap);

        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.30, 0.36, 8), ironMat);
        bowl.position.set(bx, 1.72, zSide);
        bowl.castShadow = true;
        this.epicEnvGroup.add(bowl);

        const ember = new THREE.Mesh(new THREE.CylinderGeometry(0.50, 0.44, 0.12, 8), emberMat);
        ember.position.set(bx, 1.88, zSide);
        this.epicEnvGroup.add(ember);

        const flameGrp = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.72, 6), flameOuterMat);
        flameGrp.position.set(bx, 2.24, zSide);
        const flameCore = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.48, 5), flameInnerMat);
        flameCore.position.set(0, -0.06, 0);
        flameGrp.add(flameCore);
        this.epicEnvGroup.add(flameGrp);
        this.epicFlames.push(flameGrp);

        // Heraldic border war banner pole with gold finial
        if (Math.abs(bx) > 8 && Math.abs(bx) % 32 === 16) {
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 5.4, 6), woodMat);
          pole.position.set(bx + 4.8, 2.7, zSide + (zSide < 0 ? -0.9 : 0.9));
          this.epicEnvGroup.add(pole);

          const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 1.15), bx < 0 ? allyBannerMat : enemyBannerMat);
          flag.position.set(bx + 5.95, 4.75, pole.position.z);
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

    // Clustered 3-tier layered conifer pine trees + scattered highland boulders along north slope
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#463222', roughness: 0.92 });
    const leafDark = new THREE.MeshStandardMaterial({ color: '#213c20', roughness: 0.88 });
    const leafMid = new THREE.MeshStandardMaterial({ color: '#2e4e28', roughness: 0.86 });
    const leafTop = new THREE.MeshStandardMaterial({ color: '#3a5d2e', roughness: 0.86 });
    const prng = seededRand(8088);

    const addPine = (tx: number, tz: number, h: number) => {
      const tr = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.30, h * 0.34, 5), trunkMat);
      tr.position.set(tx, h * 0.17, tz);
      const t1 = new THREE.Mesh(new THREE.ConeGeometry(h * 0.28, h * 0.38, 7), leafDark);
      t1.position.set(tx, h * 0.44, tz);
      t1.rotation.y = prng() * Math.PI;
      t1.castShadow = true;
      const t2 = new THREE.Mesh(new THREE.ConeGeometry(h * 0.22, h * 0.34, 7), leafMid);
      t2.position.set(tx, h * 0.68, tz);
      t2.rotation.y = prng() * Math.PI;
      t2.castShadow = true;
      const t3 = new THREE.Mesh(new THREE.ConeGeometry(h * 0.15, h * 0.28, 7), leafTop);
      t3.position.set(tx, h * 0.88, tz);
      t3.rotation.y = prng() * Math.PI;
      this.epicEnvGroup.add(tr, t1, t2, t3);
    };

    for (let c = 0; c < 14; c++) {
      const cx = -86 + prng() * 172;
      const cz = -24 - prng() * 28;
      const count = 3 + Math.floor(prng() * 3);
      for (let k = 0; k < count; k++) {
        addPine(cx + (prng() - 0.5) * 9.5, cz + (prng() - 0.5) * 5.5, 4.2 + prng() * 4.0);
      }
    }

    for (let i = 0; i < 28; i++) {
      const b = new THREE.Mesh(new THREE.DodecahedronGeometry(0.65 + prng() * 1.15, 0), rockMat);
      const side = i % 3 === 0 ? 19.8 + prng() * 4 : -19.8 - prng() * 14;
      b.position.set(-72 + prng() * 144, 0.2, side);
      b.scale.set(1.2 + prng() * 0.7, 0.55 + prng() * 0.45, 0.9 + prng() * 0.6);
      b.rotation.set(prng() * 0.5, prng() * Math.PI, prng() * 0.5);
      b.castShadow = true;
      b.receiveShadow = true;
      this.epicEnvGroup.add(b);
    }

    // Subtle sunlit atmospheric dust motes drifting across the epic warfield
    const eDustCount = 85;
    const ePos = new Float32Array(eDustCount * 3);
    for (let i = 0; i < eDustCount; i++) {
      ePos[i * 3] = (prng() - 0.5) * 124;
      ePos[i * 3 + 1] = 0.8 + prng() * 12;
      ePos[i * 3 + 2] = -18 + prng() * 36;
    }
    const eDustGeo = new THREE.BufferGeometry();
    eDustGeo.setAttribute('position', new THREE.BufferAttribute(ePos, 3));
    const eDustMat = new THREE.PointsMaterial({
      color: '#fde68a',
      size: 0.24,
      transparent: true,
      opacity: 0.42,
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
    const road = new THREE.Mesh(new THREE.PlaneGeometry(142, 34.5), roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.y = 0.02;
    road.receiveShadow = true;
    this.scifiEnvGroup.add(road);

    const curbMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.28, metalness: 0.8 });
    const railNeonMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#38bdf8').multiplyScalar(1.4), toneMapped: false });
    for (const zOff of [-17.5, 17.5]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(142, 0.48, 0.8), curbMat);
      curb.position.set(0, 0.05, zOff);
      curb.receiveShadow = true;
      this.scifiEnvGroup.add(curb);

      const rail = new THREE.Mesh(new THREE.BoxGeometry(142, 0.12, 0.18), railNeonMat);
      rail.position.set(0, 0.35, zOff + (zOff < 0 ? 0.35 : -0.35));
      this.scifiEnvGroup.add(rail);
    }

    this.midReactorRing = new THREE.Mesh(
      new THREE.RingGeometry(5.6, 6.25, 48),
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
    for (const tx of [-44, -26, -8, 8, 26, 44]) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.56, 2.2, 6), pylonMat);
      base.position.set(tx, 1.1, -18.5);
      this.scifiEnvGroup.add(base);
      const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.56, 0), tx < 0 ? allyCrysMat : enemyCrysMat);
      crystal.scale.set(0.75, 1.5, 0.75);
      crystal.position.set(tx, 3.25, -18.5);
      this.scifiEnvGroup.add(crystal);
      this.obeliskCrystals.push(crystal);
    }

    const farRidgeMat = new THREE.MeshStandardMaterial({ color: '#1e3a6e', roughness: 0.62, metalness: 0.34, emissive: '#0f2557', emissiveIntensity: 0.14 });
    this.scifiEnvGroup.add(this.buildContinuousRidge(380, 44, -125, 36, 0.04, 0.11, 1.2, farRidgeMat));

    const monoBodyMat = new THREE.MeshStandardMaterial({ color: '#93c5fd', metalness: 0.78, roughness: 0.22, emissive: '#0284c7', emissiveIntensity: 0.42 });
    this.monoliths = [];
    const prng = seededRand(4096);
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(1.4, 0), monoBodyMat);
      m.scale.set(0.75, 3.2 + prng() * 2.5, 0.75);
      m.position.set(-90 + (i / 11) * 180, 6.5 + prng() * 8.0, -34 - prng() * 34);
      this.scifiEnvGroup.add(m);
      this.monoliths.push(m);
    }

    const dustCount = 90;
    const positions = new Float32Array(dustCount * 3);
    const speeds = new Float32Array(dustCount);
    for (let i = 0; i < dustCount; i++) {
      positions[i * 3] = (prng() - 0.5) * 130;
      positions[i * 3 + 1] = 0.8 + prng() * 14;
      positions[i * 3 + 2] = -20 + prng() * 40;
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
        this.manualPanX = Math.max(-48, Math.min(48, this.manualPanX - dx * 0.11));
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
        this.audio.play(ev.sound);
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
          if (arr[i * 3] > 65) arr[i * 3] = -65;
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
      frontMid = Math.max(-42, Math.min(42, (allyMax + enemyMin) * 0.5));
    }

    let targetX = 0;
    if (this.cameraMode === 'follow') {
      targetX = Math.max(-44, Math.min(44, frontMid + this.manualPanX));
    } else if (this.cameraMode === 'hero') {
      targetX = Math.max(-36, Math.min(36, frontMid * 0.45 + this.manualPanX));
    } else {
      targetX = Math.max(-42, Math.min(42, frontMid * 0.65 + this.manualPanX));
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
      // Classic 42° Total-War oblique overview showing full 29m depth + massive horizontal span
      const desiredSpan = isPortrait ? 54 : 74;
      slant = Math.max(38, Math.min(68, desiredSpan / (2 * tanHalf * aspect)));
      baseHeight = slant * 0.67;
      baseDist = slant * 0.74;
      lookY = 1.2;
    } else if (this.cameraMode === 'follow') {
      // Closer 33° heroic charge angle
      const desiredSpan = isPortrait ? 32 : 40;
      slant = Math.max(22, Math.min(44, desiredSpan / (2 * tanHalf * aspect)));
      baseHeight = slant * 0.54;
      baseDist = slant * 0.84;
      lookY = 1.4;
    } else {
      // High 55° strategic bird's-eye view
      const desiredSpan = isPortrait ? 68 : 98;
      slant = Math.max(48, Math.min(82, desiredSpan / (2 * tanHalf * aspect)));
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

    // ========= Hybrid Rendering: Instanced Regiments + Skinned GLB Titans =========
    const instancedUnits: UnitInstance[] = [];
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
      vis.update(u, this.registry, castShadow, this.camera.quaternion, simDt, this.elapsed);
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
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.clearUnits();
    this.legionRenderer.dispose();
    this.bloomPass?.dispose();
    this.composerTarget?.dispose();
    this.envTarget?.dispose();
    this.composer = null;
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode) {
      this.renderer.domElement.parentNode.removeChild(this.renderer.domElement);
    }
  }
}
