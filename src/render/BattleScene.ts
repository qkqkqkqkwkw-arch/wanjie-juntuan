import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ALLY_CASTLE_X, BattleEngine, ENEMY_CASTLE_X } from '../core/battleEngine';
import { CameraMode, QualityTier, StageDefinition } from '../core/types';
import { ModelRegistry } from './ModelRegistry';
import { UnitVisual } from './UnitVisual';
import { VfxManager } from './VfxManager';
import { AudioManager } from './AudioManager';

export interface FloatingTextScreen {
  id: number;
  x: number; // local CSS px
  y: number; // local CSS px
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

  private envTarget: THREE.WebGLRenderTarget | null = null;
  private composer: EffectComposer | null = null;
  private composerTarget: THREE.WebGLRenderTarget | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private maxAniso = 1;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private skyMat: THREE.ShaderMaterial | null = null;
  private farRidgeMat: THREE.MeshStandardMaterial | null = null;
  private midRidgeMat: THREE.MeshStandardMaterial | null = null;
  private crystalSeaMat: THREE.MeshStandardMaterial | null = null;
  private allyCastleGroup = new THREE.Group();
  private enemyCastleGroup = new THREE.Group();
  private allyOrbRing1: THREE.Mesh | null = null;
  private allyOrbRing2: THREE.Mesh | null = null;
  private enemyOrbRing1: THREE.Mesh | null = null;
  private enemyOrbRing2: THREE.Mesh | null = null;
  private obeliskCrystals: THREE.Mesh[] = [];
  private monoliths: THREE.Mesh[] = [];
  private midReactorRing: THREE.Mesh | null = null;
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
  private lastPausedRenderMs = 0;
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
    this.quality = opts?.quality ?? 'high';
    this.onTapGround = opts?.onTapGround;
    this.onFloaters = opts?.onFloaters;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2('#38bdf8', 0.0028);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.lastWidth = w;
    this.lastHeight = h;
    const initialFov = w < h ? 46 : 38;
    this.camera = new THREE.PerspectiveCamera(initialFov, w / h, 0.5, 520);
    this.camera.position.set(0, 11, 34);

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

    // Bake balanced studio IBL so metallic armor, titanium bridges, gold trim, and crystals gleam without washing out!
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const roomEnv = new RoomEnvironment();
      this.envTarget = pmrem.fromScene(roomEnv, 0.04);
      this.scene.environment = this.envTarget.texture;
      this.scene.environmentIntensity = 0.58;
      roomEnv.dispose();
      pmrem.dispose();
    } catch {
      // Non-fatal fallback if PMREM unavailable
    }

    // Initialize HDR selective Bloom postprocessing pipeline (with WebGL2 MSAA fallback)
    this.initComposer(w, h);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.container);
    }

    // Crisp cinematic 4-point lighting (rich jewel contrast, zero white-out)
    this.hemiLight = new THREE.HemisphereLight('#93c5fd', '#1e293b', 0.62);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight('#fff1d6', 1.85);
    this.sunLight.position.set(-28, 48, 38);
    this.sunLight.castShadow = this.quality !== 'low';
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.left = -60;
    this.sunLight.shadow.camera.right = 60;
    this.sunLight.shadow.camera.top = 24;
    this.sunLight.shadow.camera.bottom = -24;
    this.sunLight.shadow.camera.near = 4;
    this.sunLight.shadow.camera.far = 160;
    this.sunLight.shadow.bias = -0.0004;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);

    const rimCyan = new THREE.DirectionalLight('#38bdf8', 0.90);
    rimCyan.position.set(30, 22, -32);
    this.scene.add(rimCyan);

    const rimViolet = new THREE.DirectionalLight('#c084fc', 0.55);
    rimViolet.position.set(-34, 18, -28);
    this.scene.add(rimViolet);

    this.applyQuality(this.quality);
    this.buildSkyAndEnvironment();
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
        0.24,
        0.28,
        1.10,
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

  private makeTitaniumRoadTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 2048;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    const rand = seededRand(2026);

    // Brushed dark-slate-titanium skybridge so silver/gold heroes, dragons, and glowing VFX pop dramatically!
    const bgGrad = ctx.createLinearGradient(0, 0, 0, c.height);
    bgGrad.addColorStop(0, '#0f172a');
    bgGrad.addColorStop(0.08, '#1e293b');
    bgGrad.addColorStop(0.18, '#283952');
    bgGrad.addColorStop(0.5, '#334866');
    bgGrad.addColorStop(0.82, '#283952');
    bgGrad.addColorStop(0.92, '#1e293b');
    bgGrad.addColorStop(1, '#0f172a');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, c.width, c.height);

    // Beveled modular dark-titanium decking panels
    const rows = 4;
    const cols = 16;
    const rowH = (c.height - 64) / rows;
    const colW = c.width / cols;
    for (let r = 0; r < rows; r++) {
      const y = 32 + r * rowH;
      const offset = (r % 2) * (colW * 0.5);
      for (let col = -1; col <= cols; col++) {
        const x = col * colW + offset;
        const shade = 48 + Math.floor(rand() * 20);
        ctx.fillStyle = 'rgba(2, 6, 23, 0.42)';
        ctx.fillRect(x + 2, y + 2, colW - 4, rowH - 4);
        ctx.fillStyle = `rgba(${shade - 6}, ${shade + 8}, ${shade + 28}, 0.88)`;
        ctx.fillRect(x + 4, y + 4, colW - 8, rowH - 8);
        ctx.fillStyle = 'rgba(148, 197, 255, 0.16)';
        ctx.fillRect(x + 4, y + 4, colW - 8, 3);
        ctx.fillStyle = 'rgba(2, 6, 23, 0.28)';
        ctx.fillRect(x + 4, y + rowH - 8, colW - 8, 3);
      }
    }

    // Luminous cyan-gold central Astral conduit track
    const midGrad = ctx.createLinearGradient(0, 212, 0, 300);
    midGrad.addColorStop(0, 'rgba(56, 189, 248, 0)');
    midGrad.addColorStop(0.35, 'rgba(56, 189, 248, 0.34)');
    midGrad.addColorStop(0.5, 'rgba(253, 224, 71, 0.58)');
    midGrad.addColorStop(0.65, 'rgba(56, 189, 248, 0.34)');
    midGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = midGrad;
    ctx.fillRect(0, 212, c.width, 88);

    // Repeating geometric chevron directional glyphs along center lane
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.56)';
    ctx.lineWidth = 4;
    for (let x = 64; x < c.width; x += 128) {
      ctx.beginPath();
      ctx.moveTo(x - 26, 228);
      ctx.lineTo(x + 12, 256);
      ctx.lineTo(x - 26, 284);
      ctx.stroke();
    }

    // Crisp side neon lane strips
    ctx.fillStyle = 'rgba(56, 189, 248, 0.90)';
    ctx.fillRect(0, 44, c.width, 8);
    ctx.fillRect(0, c.height - 52, c.width, 8);
    ctx.fillStyle = 'rgba(125, 211, 252, 0.32)';
    ctx.fillRect(0, 128, c.width, 3);
    ctx.fillRect(0, c.height - 131, c.width, 3);

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.repeat.set(7, 1);
    tex.anisotropy = this.maxAniso;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private makeCrystalSeaTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    const rand = seededRand(7777);

    // Uniform deep sapphire-indigo base so UV repeats show ZERO seams!
    ctx.fillStyle = '#0d2247';
    ctx.fillRect(0, 0, 512, 512);

    // Exact-periodic glowing sci-fi isometric diamond-grid lattice (divides 512 evenly -> zero seam!)
    const step = 64;
    for (let x = 0; x < 512; x += step) {
      for (let y = 0; y < 512; y += step) {
        const lit = rand();
        if (lit > 0.78) {
          ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
          ctx.beginPath();
          ctx.moveTo(x + step * 0.5, y);
          ctx.lineTo(x + step, y + step * 0.5);
          ctx.lineTo(x + step * 0.5, y + step);
          ctx.lineTo(x, y + step * 0.5);
          ctx.closePath();
          ctx.fill();
        } else if (lit > 0.58) {
          ctx.fillStyle = 'rgba(99, 102, 241, 0.12)';
          ctx.fillRect(x + 4, y + 4, step - 8, step - 8);
        }
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x + 0.5, y + 0.5, step, step);
        ctx.strokeStyle = 'rgba(125, 211, 252, 0.14)';
        ctx.beginPath();
        ctx.moveTo(x + step * 0.5, y);
        ctx.lineTo(x + step, y + step * 0.5);
        ctx.lineTo(x + step * 0.5, y + step);
        ctx.lineTo(x, y + step * 0.5);
        ctx.closePath();
        ctx.stroke();
      }
    }

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(22, 18);
    tex.anisotropy = this.maxAniso;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildContinuousRidge(
    width: number,
    depth: number,
    zPos: number,
    baseHeight: number,
    freq1: number,
    freq2: number,
    seed: number,
    mat: THREE.MeshStandardMaterial,
  ): THREE.Mesh {
    const segX = 72;
    const segZ = 8;
    const geo = new THREE.PlaneGeometry(width, depth, segX, segZ);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const ridgeEnv = 1 - Math.abs(z / (depth * 0.5));
      const h =
        (Math.sin(x * freq1 + seed) * 0.5 + 0.5) * baseHeight * 0.65 +
        (Math.sin(x * freq2 + seed * 2.1) * 0.5 + 0.5) * baseHeight * 0.35 +
        Math.cos(x * 0.08 - seed) * baseHeight * 0.18;
      pos.setY(i, Math.max(0, h * Math.max(0, ridgeEnv)));
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, -0.5, zPos);
    return mesh;
  }

  private buildSkyAndEnvironment(): void {
    // Luminous Aurora + Starfield Sky Dome Shader
    const skyGeo = new THREE.SphereGeometry(360, 32, 20);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color('#1d4ed8') },
        horizonColor: { value: new THREE.Color('#7dd3fc') },
        uTime: { value: 0 },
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
        uniform float uTime;
        varying vec3 vPos;
        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        void main() {
          vec3 dir = normalize(vPos);
          float h = clamp(dir.y, 0.0, 1.0);
          vec3 zenith = topColor * 0.85;
          vec3 mid = mix(horizonColor, topColor, 0.52);
          vec3 col = h < 0.35 ? mix(horizonColor, mid, h / 0.35) : mix(mid, zenith, (h - 0.35) / 0.65);

          // Flowing soft aurora ribbons
          float wave1 = sin(dir.x * 4.2 + uTime * 0.16) * 0.08 + cos(dir.z * 3.1 - uTime * 0.11) * 0.05;
          float band1 = exp(-pow((h - (0.28 + wave1)) * 9.0, 2.0));
          float band2 = exp(-pow((h - (0.42 - wave1 * 0.7)) * 11.0, 2.0));
          col += vec3(0.22, 0.90, 0.96) * band1 * 0.28;
          col += vec3(0.75, 0.42, 1.0) * band2 * 0.22;

          // Subtle twinkling upper-sky stars
          vec2 cell = floor(dir.xz / max(0.18, h + 0.1) * 42.0);
          float st = step(0.992, hash(cell));
          float twinkle = 0.55 + 0.45 * sin(uTime * 2.4 + hash(cell + 7.1) * 6.28);
          col += vec3(0.95, 0.98, 1.0) * st * twinkle * smoothstep(0.18, 0.65, h) * 0.85;

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.scene.add(new THREE.Mesh(skyGeo, this.skyMat));

    // Distant radiant ringed planet framing the Astral sky
    const planetGroup = new THREE.Group();
    planetGroup.position.set(42, 46, -210);
    const planet = new THREE.Mesh(
      new THREE.SphereGeometry(20, 28, 20),
      new THREE.MeshStandardMaterial({
        color: '#bae6fd',
        emissive: '#38bdf8',
        emissiveIntensity: 0.45,
        roughness: 0.35,
        metalness: 0.25,
        fog: false,
      }),
    );
    const pRing = new THREE.Mesh(
      new THREE.TorusGeometry(30, 1.8, 6, 48),
      new THREE.MeshBasicMaterial({
        color: '#fde68a',
        transparent: true,
        opacity: 0.45,
        fog: false,
        toneMapped: false,
      }),
    );
    pRing.rotation.set(Math.PI * 0.39, 0.22, 0.16);
    pRing.scale.set(1, 0.35, 1);
    planetGroup.add(planet, pRing);
    this.scene.add(planetGroup);

    // Sun halo glow on left horizon
    const sunCore = new THREE.Mesh(
      new THREE.CircleGeometry(11, 28),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color('#fef3c7').multiplyScalar(1.35),
        transparent: true,
        opacity: 0.85,
        fog: false,
        toneMapped: false,
      }),
    );
    sunCore.position.set(-54, 34, -220);
    this.scene.add(sunCore);

    // Luminous Crystalline Energy Sea Floor (replaces dark muddy grass)
    this.crystalSeaMat = new THREE.MeshStandardMaterial({
      map: this.makeCrystalSeaTexture(),
      emissive: '#0c4a6e',
      emissiveIntensity: 0.22,
      roughness: 0.36,
      metalness: 0.48,
    });
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(420, 320), this.crystalSeaMat);
    sea.rotation.x = -Math.PI / 2;
    sea.position.y = -0.35;
    sea.receiveShadow = true;
    this.scene.add(sea);

    // Continuous pearl-titanium Astral Skybridge causeway covering full 96m battle lane
    const roadMat = new THREE.MeshStandardMaterial({
      map: this.makeTitaniumRoadTexture(),
      roughness: 0.32,
      metalness: 0.45,
    });
    const road = new THREE.Mesh(new THREE.PlaneGeometry(114, 13.6), roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.y = 0.02;
    road.receiveShadow = true;
    this.scene.add(road);

    // Elevated metallic bridge edge curbs & HDR neon trim rails
    const curbMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.28, metalness: 0.80 });
    const railNeonMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#38bdf8').multiplyScalar(1.4),
      toneMapped: false,
    });
    for (const zOff of [-7.1, 7.1]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(114, 0.38, 0.65), curbMat);
      curb.position.set(0, 0.02, zOff);
      curb.receiveShadow = true;
      this.scene.add(curb);

      const rail = new THREE.Mesh(new THREE.BoxGeometry(114, 0.09, 0.14), railNeonMat);
      rail.position.set(0, 0.24, zOff + (zOff < 0 ? 0.25 : -0.25));
      this.scene.add(rail);
    }

    // Center astral reactor ring
    this.midReactorRing = new THREE.Mesh(
      new THREE.RingGeometry(2.8, 3.35, 42),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color('#38bdf8').multiplyScalar(1.45),
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.midReactorRing.rotation.x = -Math.PI / 2;
    this.midReactorRing.position.y = 0.04;
    this.scene.add(this.midReactorRing);

    // Eight modern rotating crystal obelisk pylons along the north skybridge rail
    const pylonMat = new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.26, metalness: 0.82 });
    const allyCrysMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#38bdf8').multiplyScalar(1.5), toneMapped: false });
    const enemyCrysMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#f43f5e').multiplyScalar(1.5), toneMapped: false });
    this.obeliskCrystals = [];
    for (const tx of [-40, -28, -16, -5, 5, 16, 28, 40]) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.50, 1.8, 6), pylonMat);
      base.position.set(tx, 0.9, -7.8);
      base.castShadow = true;
      this.scene.add(base);

      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.46, 0),
        tx < 0 ? allyCrysMat : enemyCrysMat,
      );
      crystal.scale.set(0.75, 1.45, 0.75);
      crystal.position.set(tx, 2.75, -7.8);
      this.scene.add(crystal);
      this.obeliskCrystals.push(crystal);
    }

    // Continuous smooth distant mountain ridges (replaces ugly 7-sided cones)
    this.farRidgeMat = new THREE.MeshStandardMaterial({
      color: '#1e3a6e',
      roughness: 0.62,
      metalness: 0.34,
      emissive: '#0f2557',
      emissiveIntensity: 0.16,
    });
    this.midRidgeMat = new THREE.MeshStandardMaterial({
      color: '#162a52',
      roughness: 0.56,
      metalness: 0.40,
      emissive: '#0c1b3b',
      emissiveIntensity: 0.12,
    });
    this.scene.add(this.buildContinuousRidge(340, 42, -135, 36, 0.042, 0.11, 1.2, this.farRidgeMat));
    this.scene.add(this.buildContinuousRidge(280, 30, -82, 20, 0.055, 0.14, 3.8, this.midRidgeMat));

    // Twelve floating luminous crystal monoliths across the horizon vista
    const monoBodyMat = new THREE.MeshStandardMaterial({
      color: '#93c5fd',
      metalness: 0.78,
      roughness: 0.22,
      emissive: '#0284c7',
      emissiveIntensity: 0.42,
    });
    this.monoliths = [];
    const prng = seededRand(4096);
    for (let i = 0; i < 12; i++) {
      const mx = -82 + (i / 11) * 164 + (prng() - 0.5) * 6;
      const mz = -26 - prng() * 34;
      const my = 4.5 + prng() * 7.5;
      const mh = 3.2 + prng() * 5.2;
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(1.15, 0), monoBodyMat);
      m.scale.set(0.75, mh * 0.48, 0.75);
      m.position.set(mx, my, mz);
      this.scene.add(m);
      this.monoliths.push(m);
    }

    // Floating luminescent star-motes drifting over the skybridge
    const count = 95;
    const positions = new Float32Array(count * 3);
    const speeds = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = (prng() - 0.5) * 110;
      positions[i * 3 + 1] = 0.6 + prng() * 13;
      positions[i * 3 + 2] = -14 + prng() * 24;
      speeds[i] = 0.35 + prng() * 0.7;
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    this.dustMat = new THREE.PointsMaterial({
      color: '#bae6fd',
      size: 0.28,
      transparent: true,
      opacity: 0.62,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.dustPoints = new THREE.Points(dustGeo, this.dustMat);
    this.dustSpeeds = speeds;
    this.scene.add(this.dustPoints);

    this.allyCastleGroup.position.set(ALLY_CASTLE_X - 3.2, 0, 0);
    this.enemyCastleGroup.position.set(ENEMY_CASTLE_X + 3.2, 0, 0);
    this.scene.add(this.allyCastleGroup, this.enemyCastleGroup);
    this.rebuildProps();
  }

  public rebuildProps(): void {
    this.markDirty();
    this.allyCastleGroup.clear();
    this.enemyCastleGroup.clear();
    this.allyOrbRing1 = null;
    this.allyOrbRing2 = null;
    this.enemyOrbRing1 = null;
    this.enemyOrbRing2 = null;

    const allyFort = this.registry.instantiate('fortress_ally', '#38bdf8', this.quality !== 'low');
    allyFort.root.rotation.y = Math.PI / 2;
    allyFort.root.scale.setScalar(1.38);
    this.allyCastleGroup.add(allyFort.root);

    // Dual rotating holographic cyan/gold rings framing Ally Astral Citadel
    const aRing1 = new THREE.Mesh(
      new THREE.TorusGeometry(2.6, 0.08, 8, 36),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color('#38bdf8').multiplyScalar(1.5),
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    aRing1.rotation.x = Math.PI / 2;
    aRing1.position.set(0, 5.1, 0);
    const aRing2 = new THREE.Mesh(
      new THREE.TorusGeometry(1.9, 0.06, 8, 32),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color('#fde047').multiplyScalar(1.4),
        transparent: true,
        opacity: 0.68,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    aRing2.position.set(0, 5.4, 0);
    aRing2.rotation.set(Math.PI / 3, 0.3, 0);
    this.allyOrbRing1 = aRing1;
    this.allyOrbRing2 = aRing2;
    this.allyCastleGroup.add(aRing1, aRing2);

    const enemyFort = this.registry.instantiate('fortress_enemy', '#f43f5e', this.quality !== 'low');
    enemyFort.root.rotation.y = -Math.PI / 2;
    enemyFort.root.scale.setScalar(1.46);
    this.enemyCastleGroup.add(enemyFort.root);

    this.enemyCastleGroup.updateMatrixWorld(true);
    let orbCenter = new THREE.Vector3(0, 7.6, 0);
    let foundOrb = false;
    enemyFort.root.traverse((child) => {
      const m = child as THREE.Mesh;
      if (!m.isMesh) return;
      const matName = !Array.isArray(m.material) ? (m.material?.name ?? '').toLowerCase() : '';
      if (matName.includes('lavacore') || m.parent?.name === 'AbyssCoreOrb' || m.name === 'AbyssCoreOrb') {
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
      color: new THREE.Color('#fb923c').multiplyScalar(1.6),
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    const rMat2 = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#f43f5e').multiplyScalar(1.6),
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.enemyOrbRing1 = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.085, 8, 32), rMat1);
    this.enemyOrbRing1.position.copy(orbCenter);
    this.enemyOrbRing1.rotation.set(Math.PI / 3, 0.4, 0);
    this.enemyOrbRing2 = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.07, 8, 32), rMat2);
    this.enemyOrbRing2.position.copy(orbCenter);
    this.enemyOrbRing2.rotation.set(-Math.PI / 3, -0.5, 0.4);
    this.enemyCastleGroup.add(this.enemyOrbRing1, this.enemyOrbRing2);
  }

  public applyStageTheme(stage: StageDefinition): void {
    this.markDirty();
    if (this.skyMat) {
      this.skyMat.uniforms.topColor.value.set(stage.skyTopColor);
      this.skyMat.uniforms.horizonColor.value.set(stage.horizonColor);
    }
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.set(stage.horizonColor).lerp(new THREE.Color(stage.skyTopColor), 0.35);
    }
    this.sunLight.color.set(stage.ambientColor).lerp(new THREE.Color('#ffffff'), 0.25);
    if (this.farRidgeMat) {
      this.farRidgeMat.color.set(stage.skyTopColor).lerp(new THREE.Color('#0f172a'), 0.45);
      this.farRidgeMat.emissive.set(stage.skyTopColor).lerp(new THREE.Color('#020617'), 0.55);
    }
    if (this.midRidgeMat) {
      this.midRidgeMat.color.set(stage.skyTopColor).lerp(new THREE.Color('#0f172a'), 0.38);
      this.midRidgeMat.emissive.set(stage.skyTopColor).lerp(new THREE.Color('#020617'), 0.62);
    }
    if (this.crystalSeaMat) {
      this.crystalSeaMat.emissive.set(stage.skyTopColor).lerp(new THREE.Color('#0c4a6e'), 0.40);
    }
    if (this.dustMat) {
      this.dustMat.color.set(stage.horizonColor).lerp(new THREE.Color('#bae6fd'), 0.42);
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
    if (this.bloomPass) {
      this.bloomPass.enabled = q !== 'low';
    }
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
          this.userZoom = Math.max(0.48, Math.min(1.6, this.userZoom * (this.lastPinchDist / Math.max(10, d))));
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
        this.manualPanX = Math.max(-38, Math.min(38, this.manualPanX - dx * 0.085));
        this.markDirty(2);
      }
    });

    const onUp = (e: PointerEvent) => {
      const wasClick = this.activePointers.size === 1 && !this.pointerMoved;
      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size < 2) this.lastPinchDist = 0;
      if (this.activePointers.size === 0) this.isDragging = false;

      if (wasClick && this.onTapGround) {
        // Use local un-rotated offsetX/clientWidth so CSS virtual 90° landscape lock stays pixel-accurate!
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
      this.userZoom = Math.max(0.48, Math.min(1.6, this.userZoom + Math.sign(e.deltaY) * 0.08));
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
    const targetFov = isPortrait ? 46 : 38;
    if (this.camera.fov !== targetFov) {
      this.camera.fov = targetFov;
    }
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
        this.vfx.spawnDeathPop(ev.x, 0.9, ev.z, ev.team === 'ally' ? '#38bdf8' : '#f43f5e');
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

    let simDt = dt;
    if (this.hitstopTimer > 0 && dt > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      simDt = 0;
    }
    this.elapsed += simDt;

    if (this.skyMat) {
      this.skyMat.uniforms.uTime.value = this.elapsed;
    }

    // Animate holographic rings, obelisk crystals, and floating monoliths
    if (this.allyOrbRing1) this.allyOrbRing1.rotation.z += simDt * 0.65;
    if (this.allyOrbRing2) {
      this.allyOrbRing2.rotation.z -= simDt * 0.85;
      this.allyOrbRing2.rotation.y += simDt * 0.42;
    }
    if (this.enemyOrbRing1) {
      this.enemyOrbRing1.rotation.z += simDt * 1.15;
      this.enemyOrbRing1.rotation.y += simDt * 0.48;
    }
    if (this.enemyOrbRing2) {
      this.enemyOrbRing2.rotation.z -= simDt * 0.9;
      this.enemyOrbRing2.rotation.x += simDt * 0.36;
    }
    if (this.midReactorRing) {
      this.midReactorRing.rotation.z += simDt * 0.35;
    }
    for (let i = 0; i < this.obeliskCrystals.length; i++) {
      const c = this.obeliskCrystals[i];
      c.rotation.y += simDt * 1.3;
      c.position.y = 2.75 + Math.sin(this.elapsed * 2.4 + i) * 0.16;
    }
    for (let i = 0; i < this.monoliths.length; i++) {
      const m = this.monoliths[i];
      m.rotation.y += simDt * 0.25;
      m.position.y += Math.sin(this.elapsed * 0.8 + i * 1.3) * simDt * 0.18;
    }

    if (this.dustPoints && this.dustSpeeds && simDt > 0) {
      const attr = this.dustPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < this.dustSpeeds.length; i++) {
        const sp = this.dustSpeeds[i];
        arr[i * 3] += simDt * sp * 0.45;
        arr[i * 3 + 1] += simDt * sp * 0.65;
        if (arr[i * 3 + 1] > 13.6) arr[i * 3 + 1] = 0.6;
        if (arr[i * 3] > 55) arr[i * 3] = -55;
      }
      attr.needsUpdate = true;
    }

    // Castle hit shudder + sparks
    if (this.prevAllyCastleHp >= 0 && engine.allyCastleHp < this.prevAllyCastleHp) {
      this.allyCastleShake = 0.24;
      this.vfx.spawnSparks(ALLY_CASTLE_X - 1.2, 3.0, (Math.random() - 0.5) * 2, '#7dd3fc', 5);
    }
    if (this.prevEnemyCastleHp >= 0 && engine.enemyCastleHp < this.prevEnemyCastleHp) {
      this.enemyCastleShake = 0.24;
      this.vfx.spawnSparks(ENEMY_CASTLE_X + 1.2, 3.0, (Math.random() - 0.5) * 2, '#fb923c', 5);
    }
    this.prevAllyCastleHp = engine.allyCastleHp;
    this.prevEnemyCastleHp = engine.enemyCastleHp;

    if (this.allyCastleShake > 0) this.allyCastleShake = Math.max(0, this.allyCastleShake - dt);
    if (this.enemyCastleShake > 0) this.enemyCastleShake = Math.max(0, this.enemyCastleShake - dt);

    const allyRatio = engine.allyCastleHp / Math.max(1, engine.allyCastleMaxHp);
    const enemyRatio = engine.enemyCastleHp / Math.max(1, engine.enemyCastleMaxHp);
    const allyJitter = this.allyCastleShake > 0 ? Math.sin(performance.now() * 0.058) * (this.allyCastleShake / 0.24) : 0;
    const enemyJitter = this.enemyCastleShake > 0 ? Math.sin(performance.now() * 0.058) * (this.enemyCastleShake / 0.24) : 0;
    this.allyCastleGroup.position.x = ALLY_CASTLE_X - 3.2 + allyJitter * 0.22;
    this.enemyCastleGroup.position.x = ENEMY_CASTLE_X + 3.2 + enemyJitter * 0.22;
    this.allyCastleGroup.rotation.z = (allyRatio < 0.35 ? Math.sin(this.elapsed * 9) * 0.015 : 0) + allyJitter * 0.025;
    this.enemyCastleGroup.rotation.z = (enemyRatio < 0.35 ? Math.sin(this.elapsed * 9.5) * 0.015 : 0) + enemyJitter * 0.025;

    this.castleSmokeTimer += simDt;
    if (this.castleSmokeTimer >= 0.32) {
      this.castleSmokeTimer = 0;
      if (allyRatio < 0.55) {
        this.vfx.spawnSmoke(ALLY_CASTLE_X - 3.2, 5.0, 0, Math.random() < 0.4);
      }
      if (enemyRatio < 0.55) {
        this.vfx.spawnSmoke(ENEMY_CASTLE_X + 3.2, 5.4, 0, Math.random() < 0.45);
      }
    }

    // Dynamic hero-scale camera smoothly tracking frontline across 96m skybridge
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
      const allyMax = alive.filter((u) => u.team === 'ally').reduce((m, u) => Math.max(m, u.x), ALLY_CASTLE_X + 5);
      const enemyMin = alive.filter((u) => u.team === 'enemy').reduce((m, u) => Math.min(m, u.x), ENEMY_CASTLE_X - 5);
      frontMid = Math.max(-36, Math.min(36, (allyMax + enemyMin) * 0.5));
    }

    let targetX = 0;
    if (this.cameraMode === 'follow') {
      targetX = Math.max(-36, Math.min(36, frontMid + this.manualPanX));
    } else if (this.cameraMode === 'hero') {
      const best = alive
        .filter((u) => u.team === 'ally')
        .sort((a, b) => Number(b.isMythic) - Number(a.isMythic) || b.maxHp - a.maxHp)[0];
      targetX = Math.max(-38, Math.min(38, (best ? best.x : frontMid) + this.manualPanX));
    } else {
      targetX = Math.max(-34, Math.min(34, frontMid * 0.72 + this.manualPanX));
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
    let visualsChanged = false;
    for (const u of engine.units) {
      seen.add(u.uid);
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
      if (!seen.has(uid)) {
        this.scene.remove(vis.root);
        vis.dispose();
        this.visuals.delete(uid);
        visualsChanged = true;
      }
    }
    if (visualsChanged) {
      this.markDirty(2);
    }

    this.vfx.syncDrops(engine.drops, simDt, this.elapsed);
    this.vfx.update(simDt);

    // Project floating damage numbers using local clientWidth/clientHeight (safe under CSS 90° rotate!)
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
          scale: fl.scale * (p < 0.14 ? 1.24 : 1.0),
          opacity: 1 - Math.pow(p, 1.9),
          isCrit: fl.isCrit,
        });
      }
    }
    this.onFloaters?.(proj);

    // When paused and camera has settled, throttle redundant full-resolution renders to save GPU/battery
    if (dt === 0 && Math.abs(targetX - this.currentFocusX) < 0.02 && this.shakeAmp <= 0.01 && this.dirtyPausedFrames <= 0) {
      const nowMs = performance.now();
      if (nowMs - this.lastPausedRenderMs < 200) return;
    }
    this.lastPausedRenderMs = performance.now();
    if (dt === 0 && this.dirtyPausedFrames > 0) {
      this.dirtyPausedFrames--;
    }
    if (this.quality !== 'low' && dt > 0) {
      this.shadowFrameCounter++;
      if (this.shadowFrameCounter % 2 === 1 || visualsChanged) {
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
