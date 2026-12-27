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
  private allyCastleGroup = new THREE.Group();
  private enemyCastleGroup = new THREE.Group();
  private visuals = new Map<number, UnitVisual>();
  private floaters: FloatingWorldItem[] = [];
  private floaterSeq = 1;

  public cameraMode: CameraMode = 'overview';
  private manualPanX = 0;
  private userZoom = 1.0;
  private currentFocusX = 0;
  private shakeAmp = 0;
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
    this.scene.fog = new THREE.FogExp2('#1f2a44', 0.0062);

    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    this.lastWidth = w;
    this.lastHeight = h;
    const initialFov = w < h ? 48 : 42;
    this.camera = new THREE.PerspectiveCamera(initialFov, w / h, 0.5, 380);
    this.camera.position.set(0, 24, 56);

    this.renderer = new THREE.WebGLRenderer({ antialias: this.quality !== 'low', powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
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

    // 3-point epic twilight lighting
    const hemi = new THREE.HemisphereLight('#c7d9f8', '#42352b', 1.05);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight('#ffe4b8', 2.15);
    this.sunLight.position.set(-26, 46, 36);
    this.sunLight.castShadow = this.quality !== 'low';
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.left = -54;
    this.sunLight.shadow.camera.right = 54;
    this.sunLight.shadow.camera.top = 26;
    this.sunLight.shadow.camera.bottom = -26;
    this.sunLight.shadow.camera.near = 4;
    this.sunLight.shadow.camera.far = 135;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);
    this.applyQuality(this.quality);

    const rim = new THREE.DirectionalLight('#60a5fa', 0.72);
    rim.position.set(22, 16, -24);
    this.scene.add(rim);

    this.buildSkyAndEnvironment();
    this.vfx = new VfxManager(this.scene, this.registry);
    this.bindInputEvents();
  }

  private makeRoadTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#5a4f42';
    ctx.fillRect(0, 0, c.width, c.height);
    // Subtle worn stone slabs
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 16; col++) {
        const offset = (row % 2) * 16;
        const shade = 78 + Math.floor(Math.random() * 24);
        ctx.fillStyle = `rgb(${shade + 8}, ${shade}, ${shade - 10})`;
        ctx.fillRect((col * 32 + offset) % 512 + 2, row * 32 + 2, 28, 28);
      }
    }
    // Center gilded battle lane stripe + subtle flank lane dividers
    ctx.fillStyle = 'rgba(245, 158, 11, 0.24)';
    ctx.fillRect(0, 56, 512, 16);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.fillRect(0, 26, 512, 3);
    ctx.fillRect(0, 99, 512, 3);
    // Soft darkened curbs
    ctx.fillStyle = 'rgba(20, 16, 12, 0.48)';
    ctx.fillRect(0, 0, 512, 8);
    ctx.fillRect(0, 120, 512, 8);
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.repeat.set(7, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private makeGrassTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#31442c';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 650; i++) {
      const x = Math.random() * 256;
      const y = Math.random() * 256;
      const r = 4 + Math.random() * 14;
      ctx.fillStyle = Math.random() < 0.5 ? 'rgba(62, 88, 50, 0.28)' : 'rgba(38, 54, 34, 0.35)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(22, 16);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildSkyAndEnvironment(): void {
    // Twilight gradient sky dome shader
    const skyGeo = new THREE.SphereGeometry(260, 24, 16);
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
          float t = clamp(pow(max(h, 0.0), 0.55), 0.0, 1.0);
          vec3 col = mix(horizonColor, topColor, t);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.scene.add(new THREE.Mesh(skyGeo, this.skyMat));

    // Sun glow disc with soft outer atmospheric halo positioned off-left away from enemy tower
    const sunHalo = new THREE.Mesh(
      new THREE.CircleGeometry(24, 28),
      new THREE.MeshBasicMaterial({ color: '#fbbf24', transparent: true, opacity: 0.14, fog: false }),
    );
    sunHalo.position.set(-38, 28, -165);
    this.scene.add(sunHalo);

    const sunDisc = new THREE.Mesh(
      new THREE.CircleGeometry(12, 24),
      new THREE.MeshBasicMaterial({ color: '#fde68a', transparent: true, opacity: 0.56, fog: false }),
    );
    sunDisc.position.set(-38, 28, -162);
    this.scene.add(sunDisc);

    // Wide battlefield valley seamlessly dissolving into horizon fog
    const groundMat = new THREE.MeshStandardMaterial({
      map: this.makeGrassTexture(),
      roughness: 0.94,
      metalness: 0.03,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(360, 260), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.02;
    ground.receiveShadow = true;
    this.scene.add(ground);

    const roadMat = new THREE.MeshStandardMaterial({
      map: this.makeRoadTexture(),
      roughness: 0.88,
      metalness: 0.06,
    });
    const road = new THREE.Mesh(new THREE.PlaneGeometry(96, 15.8), roadMat);
    road.rotation.x = -Math.PI / 2;
    road.position.y = 0.01;
    road.receiveShadow = true;
    this.scene.add(road);

    // Subtle stone lane borders & center skirmish emblem
    const trimMat = new THREE.MeshStandardMaterial({ color: '#7a6c56', roughness: 0.82 });
    for (const zOff of [-8.1, 8.1]) {
      const border = new THREE.Mesh(new THREE.BoxGeometry(94, 0.28, 0.56), trimMat);
      border.position.set(0, 0.1, zOff);
      border.receiveShadow = true;
      this.scene.add(border);
    }

    // Six war-brazier + faction banner posts lining the north road curb so territory halves read clearly from afar
    const pillarMat = new THREE.MeshStandardMaterial({ color: '#57534e', roughness: 0.85, metalness: 0.1 });
    const poleMat = new THREE.MeshStandardMaterial({ color: '#475569', roughness: 0.55, metalness: 0.5 });
    const flameMat = new THREE.MeshBasicMaterial({ color: '#fb923c' });
    const flameGlowMat = new THREE.MeshBasicMaterial({
      color: '#f59e0b',
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const allyBannerMat = new THREE.MeshStandardMaterial({ color: '#2563eb', roughness: 0.72, side: THREE.DoubleSide });
    const enemyBannerMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.72, side: THREE.DoubleSide });
    for (const tx of [-30, -18, -6, 6, 18, 30]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 2.2, 6), pillarMat);
      post.position.set(tx, 1.1, -8.6);
      post.castShadow = true;
      this.scene.add(post);
      const brazier = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.24, 0.3, 6), pillarMat);
      brazier.position.set(tx, 2.28, -8.6);
      this.scene.add(brazier);
      const flame = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 8), flameMat);
      flame.position.set(tx, 2.58, -8.6);
      this.scene.add(flame);
      const halo = new THREE.Mesh(new THREE.SphereGeometry(0.62, 8, 8), flameGlowMat);
      halo.position.set(tx, 2.58, -8.6);
      this.scene.add(halo);

      const poleX = tx + (tx < 0 ? 1.15 : -1.15);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 3.6, 5), poleMat);
      pole.position.set(poleX, 1.8, -8.6);
      this.scene.add(pole);
      const pennant = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.6), tx < 0 ? allyBannerMat : enemyBannerMat);
      pennant.position.set(poleX + (tx < 0 ? 0.45 : -0.45), 2.75, -8.6);
      this.scene.add(pennant);
    }

    const midLine = new THREE.Mesh(
      new THREE.RingGeometry(2.8, 3.35, 36),
      new THREE.MeshBasicMaterial({ color: '#f59e0b', transparent: true, opacity: 0.36, side: THREE.DoubleSide }),
    );
    midLine.rotation.x = -Math.PI / 2;
    midLine.position.y = 0.025;
    this.scene.add(midLine);

    this.allyCastleGroup.position.set(ALLY_CASTLE_X - 3.2, 0, 0);
    this.enemyCastleGroup.position.set(ENEMY_CASTLE_X + 3.0, 0, 0);
    this.scene.add(this.allyCastleGroup, this.enemyCastleGroup);
    this.rebuildProps();
  }

  public rebuildProps(): void {
    // Clear old fortresses & reload once manifest GLBs are ready
    this.allyCastleGroup.clear();
    this.enemyCastleGroup.clear();
    const allyFort = this.registry.instantiate('fortress_ally', '#3b82f6', this.quality !== 'low');
    allyFort.root.rotation.y = Math.PI / 2;
    allyFort.root.scale.setScalar(1.35);
    this.allyCastleGroup.add(allyFort.root);

    const enemyFort = this.registry.instantiate('fortress_enemy', '#dc2626', this.quality !== 'low');
    enemyFort.root.rotation.y = -Math.PI / 2;
    enemyFort.root.scale.setScalar(1.52);
    this.enemyCastleGroup.add(enemyFort.root);

    // Distant scenic silhouettes kept strictly off the battle road and out of foreground camera sightlines
    const oldEnv = this.scene.getObjectByName('scenic_props');
    if (oldEnv) this.scene.remove(oldEnv);
    const props = new THREE.Group();
    props.name = 'scenic_props';

    // Wide distant cool-blue mountain ridge silhouette framing the epic twilight horizon
    const peakMat = new THREE.MeshStandardMaterial({ color: '#364156', roughness: 0.96, metalness: 0.04 });
    const peakDefs: [number, number, number, number][] = [
      [-92, -98, 26, 18], [-64, -104, 24, 21], [-36, -100, 27, 17],
      [-10, -108, 28, 22], [18, -102, 25, 19], [46, -106, 26, 21],
      [72, -100, 24, 18], [92, -96, 22, 16],
    ];
    for (const [px, pz, rad, h] of peakDefs) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(rad, h, 6), peakMat);
      cone.position.set(px, h * 0.42, pz);
      cone.rotation.y = px * 0.07;
      props.add(cone);
    }

    const mtnCoords = [
      [-76, -64, 1.7], [-38, -70, 1.85], [0, -72, 1.75], [38, -68, 1.8], [76, -62, 1.65],
    ];
    for (const [x, z, s] of mtnCoords) {
      const m = this.registry.instantiate('mountain', '#475569', false);
      m.root.position.set(x, -0.5, z);
      m.root.scale.set(s * 2.8, s * 0.36, s * 1.6);
      props.add(m.root);
    }

    // Wide pine treeline cleanly behind the northern road curb
    const pineCoords = [
      [-44, -14.2, 1.15], [-36, -16.5, 1.25], [-28, -14.8, 1.1], [-20, -17.2, 1.2],
      [-12, -15.0, 1.05], [-3, -18.0, 1.25], [6, -15.4, 1.15], [14, -17.6, 1.1],
      [22, -14.8, 1.2], [30, -16.8, 1.1], [38, -15.2, 1.2], [44, -14.0, 1.05],
    ];
    for (const [x, z, s] of pineCoords) {
      const p = this.registry.instantiate('pine_group', '#166534', false);
      p.root.position.set(x, 0, z);
      p.root.scale.setScalar(s);
      props.add(p.root);
    }

    // Subtle decorative pebbles strictly outside road curbs (|z| >= 9.6)
    const rockCoords = [
      [-36, -10.2], [-22, -9.8], [-8, -10.4], [8, -10.0], [22, -9.9], [36, -10.3],
      [-34, 10.2], [-14, 10.4], [14, 10.2], [34, 10.0],
    ];
    for (const [x, z] of rockCoords) {
      const r = this.registry.instantiate('rock_group', '#64748b', false);
      r.root.position.set(x, 0, z);
      r.root.scale.setScalar(1.1);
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
    this.sunLight.color.set(stage.ambientColor).lerp(new THREE.Color('#fff5dd'), 0.6);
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
          this.userZoom = Math.max(0.45, Math.min(1.65, this.userZoom * (this.lastPinchDist / Math.max(10, d))));
        }
        this.lastPinchDist = d;
        this.pointerMoved = true;
        return;
      }

      if (this.isDragging) {
        const dx = e.clientX - this.pointerDownX;
        if (Math.abs(dx) > 6) this.pointerMoved = true;
        this.pointerDownX = e.clientX;
        this.manualPanX = Math.max(-34, Math.min(34, this.manualPanX - dx * 0.085));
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
      this.userZoom = Math.max(0.45, Math.min(1.65, this.userZoom + Math.sign(e.deltaY) * 0.08));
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
    const targetFov = isPortrait ? 48 : 42;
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
    this.elapsed += dt;

    // Drain simulation events into VFX, SFX, shake, and floating text
    const events = engine.drainEvents();
    for (const ev of events) {
      if (ev.kind === 'sfx') {
        this.audio.play(ev.sound);
      } else if (ev.kind === 'shake') {
        this.shakeAmp = Math.max(this.shakeAmp, ev.intensity);
      } else if (ev.kind === 'damage') {
        const hitCol = ev.isCrit ? '#fde047' : ev.isBurn ? '#fb923c' : ev.damageType === 'magic' ? '#7dd3fc' : '#fff7ed';
        this.vfx.spawnHitBurst(ev.x, ev.y - 0.45, ev.z, hitCol, ev.isCrit);
        if (ev.isCrit) {
          this.shakeAmp = Math.max(this.shakeAmp, 0.14);
        }
        if (this.floaters.length < 48) {
          const color = ev.isBurn ? '#fb923c' : ev.isCrit ? '#fde047' : ev.damageType === 'magic' ? '#7dd3fc' : ev.damageType === 'true' ? '#ffffff' : ev.damageType === 'siege' ? '#fdba74' : '#f1f5f9';
          this.floaters.push({
            id: this.floaterSeq++,
            x: ev.x + (Math.random() - 0.5) * 0.45,
            y: ev.y,
            z: ev.z,
            vx: (Math.random() - 0.5) * 3.4,
            vy: ev.isCrit ? 4.4 : 3.2,
            gravity: 7.5,
            text: ev.isCrit ? `${ev.amount}!` : `${ev.amount}`,
            color,
            scale: ev.isCrit ? 1.46 : 0.96,
            isCrit: ev.isCrit,
            t: 0,
            dur: ev.isCrit ? 0.9 : 0.64,
          });
        }
      } else if (ev.kind === 'death') {
        this.vfx.spawnDeathPop(ev.x, 0.9, ev.z, ev.team === 'ally' ? '#38bdf8' : '#f87171');
        this.vfx.spawnDust(ev.x, ev.z, 1.15);
        this.vfx.handleEvent(ev);
      } else if (ev.kind === 'heal') {
        if (this.floaters.length < 48) {
          this.floaters.push({
            id: this.floaterSeq++,
            x: ev.x, y: ev.y, z: ev.z,
            vx: 0, vy: 1.9, gravity: 0,
            text: `+${ev.amount}`,
            color: '#4ade80',
            scale: 0.92,
            t: 0, dur: 0.68,
          });
        }
      } else if (ev.kind === 'text') {
        this.floaters.push({
          id: this.floaterSeq++,
          x: ev.x, y: ev.y, z: ev.z,
          vx: 0, vy: 1.65, gravity: 0,
          text: ev.text, color: ev.color,
          scale: 1.15, t: 0, dur: 1.2,
        });
      } else {
        this.vfx.handleEvent(ev);
      }
    }

    // Castle hit shudder + sparks on HP drop, plus rising embers/smoke below 55% HP
    if (this.prevAllyCastleHp >= 0 && engine.allyCastleHp < this.prevAllyCastleHp) {
      this.allyCastleShake = 0.24;
      this.vfx.spawnSparks(ALLY_CASTLE_X - 1.5, 2.8, (Math.random() - 0.5) * 2, '#7dd3fc', 5);
    }
    if (this.prevEnemyCastleHp >= 0 && engine.enemyCastleHp < this.prevEnemyCastleHp) {
      this.enemyCastleShake = 0.24;
      this.vfx.spawnSparks(ENEMY_CASTLE_X + 1.5, 2.8, (Math.random() - 0.5) * 2, '#fb923c', 5);
    }
    this.prevAllyCastleHp = engine.allyCastleHp;
    this.prevEnemyCastleHp = engine.enemyCastleHp;

    if (this.allyCastleShake > 0) this.allyCastleShake = Math.max(0, this.allyCastleShake - dt);
    if (this.enemyCastleShake > 0) this.enemyCastleShake = Math.max(0, this.enemyCastleShake - dt);

    const allyRatio = engine.allyCastleHp / Math.max(1, engine.allyCastleMaxHp);
    const enemyRatio = engine.enemyCastleHp / Math.max(1, engine.enemyCastleMaxHp);
    const allyJitter = this.allyCastleShake > 0 ? Math.sin(this.elapsed * 58) * (this.allyCastleShake / 0.24) : 0;
    const enemyJitter = this.enemyCastleShake > 0 ? Math.sin(this.elapsed * 58) * (this.enemyCastleShake / 0.24) : 0;
    this.allyCastleGroup.position.x = ALLY_CASTLE_X - 3.2 + allyJitter * 0.22;
    this.enemyCastleGroup.position.x = ENEMY_CASTLE_X + 3.0 + enemyJitter * 0.22;
    this.allyCastleGroup.rotation.z = (allyRatio < 0.35 ? Math.sin(this.elapsed * 9) * 0.015 : 0) + allyJitter * 0.025;
    this.enemyCastleGroup.rotation.z = (enemyRatio < 0.35 ? Math.sin(this.elapsed * 9.5) * 0.015 : 0) + enemyJitter * 0.025;

    this.castleSmokeTimer += dt;
    if (this.castleSmokeTimer >= 0.32) {
      this.castleSmokeTimer = 0;
      if (allyRatio < 0.55) {
        this.vfx.spawnSmoke(ALLY_CASTLE_X - 3.2, 4.8, 0, Math.random() < 0.4);
      }
      if (enemyRatio < 0.55) {
        this.vfx.spawnSmoke(ENEMY_CASTLE_X + 3.0, 5.2, 0, Math.random() < 0.45);
      }
    }

    // Aspect-adaptive grand-battlefield camera framing
    const aspect = Math.max(0.72, this.container.clientWidth / Math.max(1, this.container.clientHeight));
    const isPortrait = aspect < 1.0;
    const targetFov = isPortrait ? 48 : 42;
    if (this.camera.fov !== targetFov) {
      this.camera.fov = targetFov;
      this.camera.updateProjectionMatrix();
    }
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(targetFov * 0.5));

    let targetX = 0;
    if (this.cameraMode === 'follow') {
      const alive = engine.units.filter((u) => !u.dead);
      if (alive.length > 0) {
        const allyMax = alive.filter((u) => u.team === 'ally').reduce((m, u) => Math.max(m, u.x), ALLY_CASTLE_X + 6);
        const enemyMin = alive.filter((u) => u.team === 'enemy').reduce((m, u) => Math.min(m, u.x), ENEMY_CASTLE_X - 6);
        targetX = Math.max(-26, Math.min(26, (allyMax + enemyMin) * 0.5));
      }
      targetX = Math.max(-30, Math.min(30, targetX + this.manualPanX));
    } else if (this.cameraMode === 'hero') {
      const best = engine.units
        .filter((u) => u.team === 'ally' && !u.dead)
        .sort((a, b) => Number(b.isMythic) - Number(a.isMythic) || b.maxHp - a.maxHp)[0];
      targetX = best ? best.x : 0;
      targetX = Math.max(-32, Math.min(32, targetX + this.manualPanX));
    } else {
      targetX = Math.max(-30, Math.min(30, this.manualPanX));
    }
    this.currentFocusX += (targetX - this.currentFocusX) * Math.min(1, dt * 4.2);

    let slant: number;
    let baseHeight: number;
    let baseDist: number;
    let lookY: number;
    let lookZ: number;
    if (this.cameraMode === 'overview') {
      const desiredSpan = isPortrait ? 78 : 94;
      slant = Math.max(40, Math.min(78, desiredSpan / (2 * tanHalf * aspect)));
      baseHeight = slant * 0.4;
      baseDist = slant * 0.91;
      lookY = 0.6;
      lookZ = isPortrait ? 0.2 : 1.5;
    } else if (this.cameraMode === 'follow') {
      const desiredSpan = isPortrait ? 46 : 54;
      slant = Math.max(26, Math.min(48, desiredSpan / (2 * tanHalf * aspect)));
      baseHeight = slant * 0.39;
      baseDist = slant * 0.92;
      lookY = 1.0;
      lookZ = isPortrait ? 0.0 : 0.9;
    } else {
      const desiredSpan = isPortrait ? 22 : 26;
      slant = Math.max(15, Math.min(26, desiredSpan / (2 * tanHalf * aspect)));
      baseHeight = slant * 0.34;
      baseDist = slant * 0.94;
      lookY = 1.4;
      lookZ = 0.2;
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
      vis.update(u, this.registry, castShadow, this.camera.quaternion, dt, this.elapsed);
    }
    for (const [uid, vis] of this.visuals.entries()) {
      if (!seen.has(uid)) {
        this.scene.remove(vis.root);
        vis.dispose();
        this.visuals.delete(uid);
      }
    }

    this.vfx.syncDrops(engine.drops, dt, this.elapsed);
    this.vfx.update(dt);

    // Project floating damage numbers with parabolic arc spread to screen CSS pixels
    const rect = this.container.getBoundingClientRect();
    const proj: FloatingTextScreen[] = [];
    const tmp = new THREE.Vector3();
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const fl = this.floaters[i];
      fl.t += dt;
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
