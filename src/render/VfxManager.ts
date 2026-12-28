import * as THREE from 'three';
import { BattleEvent, LootDrop } from '../core/types';
import { ModelRegistry } from './ModelRegistry';

interface ProjectileItem {
  mesh: THREE.Mesh;
  x1: number; y1: number; z1: number;
  x2: number; y2: number; z2: number;
  arc: number;
  color: string;
  t: number;
  dur: number;
}

interface TimedMesh {
  obj: THREE.Object3D;
  t: number;
  dur: number;
  update: (progress: number) => void;
}

interface DropVisual {
  id: number;
  group: THREE.Group;
  phase: number;
}

export class VfxManager {
  private scene: THREE.Scene;
  private registry: ModelRegistry;
  private projectiles: ProjectileItem[] = [];
  private effects: TimedMesh[] = [];
  private drops = new Map<number, DropVisual>();

  private sphereGeo = new THREE.SphereGeometry(0.24, 10, 10);
  private sparkGeo = new THREE.OctahedronGeometry(0.11, 0);
  private arrowGeo = new THREE.CylinderGeometry(0.055, 0.09, 1.35, 6);
  private arrowTipGeo = new THREE.ConeGeometry(0.11, 0.36, 6);
  private ringGeo = new THREE.RingGeometry(0.65, 1.0, 28);
  private pillarGeo = new THREE.CylinderGeometry(0.45, 1.15, 16, 16, 1, true);
  private slashGeo = new THREE.PlaneGeometry(2.35, 2.35);
  private breathGeo = new THREE.ConeGeometry(1.5, 1.0, 12, 1, true);
  private projMatCache = new Map<string, THREE.MeshBasicMaterial>();
  private arrowTipMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fffbeb').multiplyScalar(1.35), toneMapped: false });
  private softDustTex: THREE.CanvasTexture;
  private slashTex: THREE.CanvasTexture;

  constructor(scene: THREE.Scene, registry: ModelRegistry) {
    this.scene = scene;
    this.registry = registry;
    this.arrowGeo.rotateZ(-Math.PI / 2);
    this.arrowTipGeo.rotateZ(-Math.PI / 2);
    this.ringGeo.rotateX(-Math.PI / 2);
    this.breathGeo.rotateZ(Math.PI / 2);
    this.softDustTex = this.createSoftDustTexture();
    this.slashTex = this.createSlashCrescentTexture();
  }

  private createSoftDustTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    const g = ctx.createRadialGradient(32, 32, 2, 32, 32, 30);
    g.addColorStop(0, 'rgba(255,255,255,0.88)');
    g.addColorStop(0.38, 'rgba(255,255,255,0.48)');
    g.addColorStop(0.72, 'rgba(255,255,255,0.14)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }

  private createSlashCrescentTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 128, 128);
    // Feathered tapered crescent arc along the right half (+X facing)
    const steps = 40;
    for (let i = 0; i < steps; i++) {
      const t = i / (steps - 1);
      const ang = -Math.PI * 0.44 + t * Math.PI * 0.88;
      const taper = Math.sin(t * Math.PI);
      const cx = 56 + Math.cos(ang) * 44;
      const cy = 64 + Math.sin(ang) * 44;
      const rad = 2 + taper * 12;
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      grad.addColorStop(0, `rgba(255,255,255,${(0.95 * taper).toFixed(3)})`);
      grad.addColorStop(0.45, `rgba(255,255,255,${(0.45 * taper).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, rad, 0, Math.PI * 2);
      ctx.fill();
    }
    return new THREE.CanvasTexture(c);
  }

  private getProjMat(hex: string): THREE.MeshBasicMaterial {
    let m = this.projMatCache.get(hex);
    if (!m) {
      m = new THREE.MeshBasicMaterial({ color: this.hdrColor(hex, 1.45), toneMapped: false });
      this.projMatCache.set(hex, m);
    }
    return m;
  }

  private hdrColor(hex: string, mult = 1.55): THREE.Color {
    return new THREE.Color(hex).multiplyScalar(mult);
  }

  public spawnChargeDust(x: number, z: number, facing: number): void {
    if (this.effects.length > 130) return;
    const mat = new THREE.SpriteMaterial({
      map: this.softDustTex,
      color: '#d8c5a0',
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    const puff = new THREE.Sprite(mat);
    const sx = x - facing * 0.72 + (Math.random() - 0.5) * 0.35;
    const sz = z + (Math.random() - 0.5) * 0.65;
    puff.position.set(sx, 0.30, sz);
    const s0 = 0.85 + Math.random() * 0.55;
    puff.scale.set(s0, s0 * 0.75, 1);
    this.scene.add(puff);
    this.effects.push({
      obj: puff,
      t: 0,
      dur: 0.58,
      update: (p) => {
        puff.position.set(sx - facing * p * 0.65, 0.30 + p * 0.85, sz);
        const sc = s0 * (1 + p * 1.55);
        puff.scale.set(sc, sc * 0.82, 1);
        mat.opacity = Math.pow(1 - p, 1.35) * 0.36;
      },
    });
  }

  public spawnSparks(x: number, y: number, z: number, color: string, count = 6): void {
    if (this.effects.length > 120) return;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.position.set(x, y, z);
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.5;
      const spd = 2.4 + Math.random() * 2.8;
      const vx = Math.cos(ang) * spd;
      const vz = Math.sin(ang) * spd;
      const vy = 2.5 + Math.random() * 2.6;
      this.scene.add(mesh);
      this.effects.push({
        obj: mesh,
        t: 0,
        dur: 0.34,
        update: (p) => {
          const t = p * 0.34;
          mesh.position.set(x + vx * t, Math.max(0.05, y + vy * t - 6.5 * t * t), z + vz * t);
          mesh.scale.setScalar(1 - p * 0.7);
          mat.opacity = 1 - p;
        },
      });
    }
  }

  public spawnHitBurst(x: number, y: number, z: number, color: string, isCrit = false): void {
    if (this.effects.length > 120) return;
    const flashMat = new THREE.SpriteMaterial({
      map: this.softDustTex,
      color: isCrit ? '#fef08a' : '#fff7ed',
      transparent: true,
      opacity: isCrit ? 0.92 : 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const flash = new THREE.Sprite(flashMat);
    flash.position.set(x, y, z);
    const startS = isCrit ? 1.55 : 0.95;
    flash.scale.set(startS, startS, 1);
    this.scene.add(flash);
    this.effects.push({
      obj: flash,
      t: 0,
      dur: isCrit ? 0.24 : 0.16,
      update: (p) => {
        const sc = startS * (1 + p * (isCrit ? 1.5 : 1.0));
        flash.scale.set(sc, sc, 1);
        flashMat.opacity = (1 - p) * (isCrit ? 0.92 : 0.72);
      },
    });
    if (isCrit) {
      const ringMat = new THREE.MeshBasicMaterial({
        color: '#fde047',
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(this.ringGeo, ringMat);
      ring.position.set(x, 0.16, z);
      this.scene.add(ring);
      this.effects.push({
        obj: ring,
        t: 0,
        dur: 0.30,
        update: (p) => {
          ring.scale.setScalar(0.5 + p * 2.4);
          ringMat.opacity = (1 - p) * 0.78;
        },
      });
    }
    this.spawnSparks(x, y, z, color, isCrit ? 6 : 3);
  }

  public spawnDust(x: number, z: number, scale = 1): void {
    if (this.effects.length > 120) return;
    const mat = new THREE.SpriteMaterial({
      map: this.softDustTex,
      color: '#cbb996',
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const puff = new THREE.Sprite(mat);
    puff.position.set(x, 0.26, z);
    const s0 = 1.15 * scale;
    puff.scale.set(s0, s0 * 0.7, 1);
    this.scene.add(puff);
    this.effects.push({
      obj: puff,
      t: 0,
      dur: 0.52,
      update: (p) => {
        puff.position.y = 0.26 + p * 0.75;
        const sc = s0 * (1 + p * 1.45);
        puff.scale.set(sc, sc * 0.75, 1);
        mat.opacity = Math.pow(1 - p, 1.3) * 0.42;
      },
    });
  }

  public spawnDeathPop(x: number, y: number, z: number, color: string): void {
    if (this.effects.length > 110) return;
    this.spawnDust(x, z, 0.85);
    this.spawnSparks(x, y, z, color, 4);
  }

  public spawnSmoke(x: number, y: number, z: number, isEmber = false): void {
    if (this.effects.length > 100) return;
    const sx = x + (Math.random() - 0.5) * 1.8;
    const sz = z + (Math.random() - 0.5) * 1.8;
    const driftX = (Math.random() - 0.5) * 0.9;
    if (isEmber) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#fb923c',
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      const startScale = 1.1;
      mesh.position.set(sx, y, sz);
      mesh.scale.setScalar(startScale);
      this.scene.add(mesh);
      this.effects.push({
        obj: mesh,
        t: 0,
        dur: 0.9,
        update: (p) => {
          mesh.position.set(sx + driftX * p, y + p * 3.8, sz);
          mesh.scale.setScalar(startScale * (1 - p * 0.6));
          mat.opacity = (1 - p) * 0.85;
        },
      });
      return;
    }
    const mat = new THREE.SpriteMaterial({
      map: this.softDustTex,
      color: '#475569',
      transparent: true,
      opacity: 0.40,
      depthWrite: false,
    });
    const puff = new THREE.Sprite(mat);
    const startScale = 1.9 + Math.random() * 1.2;
    puff.position.set(sx, y, sz);
    puff.scale.set(startScale, startScale, 1);
    this.scene.add(puff);
    this.effects.push({
      obj: puff,
      t: 0,
      dur: 1.5,
      update: (p) => {
        puff.position.set(sx + driftX * p, y + p * 4.8, sz);
        const sc = startScale * (1 + p * 1.1);
        puff.scale.set(sc, sc, 1);
        mat.opacity = Math.pow(1 - p, 1.25) * 0.40;
      },
    });
  }

  public spawnSlashArc(x: number, y: number, z: number, facing: number, color: string, scale = 1): void {
    this.handleEvent({ kind: 'slash', x, y, z, facing, color, scale });
  }

  public handleEvent(ev: BattleEvent): void {
    switch (ev.kind) {
      case 'projectile': {
        if (this.projectiles.length >= 220) break;
        const isArrow = ev.kindTag === 'arrow';
        const mat = this.getProjMat(ev.color);
        let mesh: THREE.Object3D;
        if (isArrow) {
          const arrowMesh = new THREE.Mesh(this.arrowGeo, mat);
          const tip = new THREE.Mesh(this.arrowTipGeo, this.arrowTipMat);
          tip.position.x = 0.72;
          arrowMesh.add(tip);
          mesh = arrowMesh;
        } else {
          mesh = new THREE.Mesh(this.sphereGeo, mat);
        }
        mesh.position.set(ev.x1, ev.y1, ev.z1);
        this.scene.add(mesh);
        const dist = Math.hypot(ev.x2 - ev.x1, ev.y2 - ev.y1, ev.z2 - ev.z1);
        this.projectiles.push({
          mesh: mesh as THREE.Mesh,
          x1: ev.x1, y1: ev.y1, z1: ev.z1,
          x2: ev.x2, y2: ev.y2, z2: ev.z2,
          arc: ev.arc,
          color: ev.color,
          t: 0,
          dur: Math.max(0.18, dist / Math.max(8, ev.speed)),
        });
        break;
      }
      case 'slash': {
        const baseScale = 1.08 * Math.min(2.0, ev.scale);
        const rotZ = (Math.random() - 0.5) * 0.85;
        const rotY = ev.facing > 0 ? 0 : Math.PI;
        const rotX = (Math.random() - 0.5) * 0.55;
        const mat = new THREE.MeshBasicMaterial({
          map: this.slashTex,
          color: this.hdrColor(ev.color, 1.5),
          transparent: true,
          opacity: 0.90,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        });
        const mesh = new THREE.Mesh(this.slashGeo, mat);
        mesh.position.set(ev.x, ev.y, ev.z);
        mesh.rotation.set(rotX, rotY, rotZ);
        mesh.scale.setScalar(baseScale);
        this.scene.add(mesh);
        this.effects.push({
          obj: mesh,
          t: 0,
          dur: 0.22,
          update: (p) => {
            mat.opacity = Math.pow(1 - p, 1.3) * 0.90;
            mesh.scale.setScalar(baseScale * (0.88 + p * 0.58));
          },
        });
        // Crisp soft-edged white steel smear core
        const innerMat = new THREE.MeshBasicMaterial({
          map: this.slashTex,
          color: this.hdrColor('#ffffff', 1.65),
          transparent: true,
          opacity: 0.92,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        });
        const inner = new THREE.Mesh(this.slashGeo, innerMat);
        inner.position.set(ev.x, ev.y, ev.z + 0.03);
        inner.rotation.set(rotX, rotY, rotZ);
        inner.scale.setScalar(baseScale * 0.82);
        this.scene.add(inner);
        this.effects.push({
          obj: inner,
          t: 0,
          dur: 0.14,
          update: (p) => {
            innerMat.opacity = (1 - p) * 0.92;
            inner.scale.setScalar(baseScale * (0.78 + p * 0.42));
          },
        });
        break;
      }
      case 'breath': {
        const mat = new THREE.MeshBasicMaterial({
          color: this.hdrColor(ev.color, 1.5),
          transparent: true,
          opacity: 0.72,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        });
        const mesh = new THREE.Mesh(this.breathGeo, mat);
        mesh.position.set(ev.x + ev.facing * (ev.range * 0.45), ev.y, ev.z);
        mesh.scale.set(ev.range, 0.98, 1.5);
        mesh.rotation.y = ev.facing > 0 ? 0 : Math.PI;
        this.scene.add(mesh);
        this.spawnSparks(ev.x + ev.facing * 2.2, ev.y, ev.z, ev.color, 6);
        this.effects.push({
          obj: mesh,
          t: 0,
          dur: 0.42,
          update: (p) => {
            mat.opacity = (1 - p) * 0.76;
            mesh.scale.set(ev.range * (0.7 + p * 0.45), 0.75 + p * 0.65, 1.2 + p * 0.95);
          },
        });
        break;
      }
      case 'lightning': {
        const pts: THREE.Vector3[] = [];
        const steps = 6;
        for (let i = 0; i <= steps; i++) {
          const f = i / steps;
          const jitter = i === 0 || i === steps ? 0 : 0.45;
          pts.push(new THREE.Vector3(
            ev.x1 + (ev.x2 - ev.x1) * f + (Math.random() - 0.5) * jitter,
            ev.y1 + (ev.y2 - ev.y1) * f + (Math.random() - 0.5) * jitter,
            ev.z1 + (ev.z2 - ev.z1) * f + (Math.random() - 0.5) * jitter,
          ));
        }
        const curve = new THREE.CatmullRomCurve3(pts);
        const outerGeo = new THREE.TubeGeometry(curve, 10, 0.11, 5, false);
        const innerGeo = new THREE.TubeGeometry(curve, 10, 0.045, 5, false);
        const outerMat = new THREE.MeshBasicMaterial({
          color: this.hdrColor(ev.color, 1.7),
          transparent: true,
          opacity: 0.9,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        });
        const innerMat = new THREE.MeshBasicMaterial({
          color: this.hdrColor('#ffffff', 2.0),
          transparent: true,
          opacity: 1,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        });
        const group = new THREE.Group();
        group.add(new THREE.Mesh(outerGeo, outerMat), new THREE.Mesh(innerGeo, innerMat));
        this.scene.add(group);
        this.effects.push({
          obj: group,
          t: 0,
          dur: 0.26,
          update: (p) => {
            outerMat.opacity = (1 - p) * 0.9;
            innerMat.opacity = 1 - p;
            if (p >= 1) {
              outerGeo.dispose();
              innerGeo.dispose();
              outerMat.dispose();
              innerMat.dispose();
            }
          },
        });
        break;
      }
      case 'pillar': {
        const mat = new THREE.MeshBasicMaterial({
          color: this.hdrColor(ev.color, 1.55),
          transparent: true,
          opacity: 0.72,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        });
        const mesh = new THREE.Mesh(this.pillarGeo, mat);
        mesh.position.set(ev.x, 8, ev.z);
        mesh.scale.set(ev.radius * 0.65, 1, ev.radius * 0.65);
        this.scene.add(mesh);
        this.spawnSparks(ev.x, 0.9, ev.z, ev.color, 6);
        this.effects.push({
          obj: mesh,
          t: 0,
          dur: 0.75,
          update: (p) => {
            mat.opacity = (1 - p) * 0.75;
            const s = ev.radius * (0.55 + p * 0.65);
            mesh.scale.set(s, 1 + p * 0.2, s);
          },
        });
        break;
      }
      case 'shockwave': {
        const mat = new THREE.MeshBasicMaterial({
          color: this.hdrColor(ev.color, 1.55),
          transparent: true,
          opacity: 0.88,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        });
        const mesh = new THREE.Mesh(this.ringGeo, mat);
        mesh.position.set(ev.x, 0.14, ev.z);
        mesh.scale.setScalar(0.5);
        this.scene.add(mesh);
        this.spawnSparks(ev.x, 0.4, ev.z, ev.color, 6);
        this.effects.push({
          obj: mesh,
          t: 0,
          dur: 0.52,
          update: (p) => {
            mat.opacity = (1 - p) * 0.88;
            mesh.scale.setScalar(0.5 + p * ev.radius);
          },
        });
        break;
      }
      default:
        break;
    }
  }

  public syncDrops(activeDrops: LootDrop[], dt: number, elapsed: number): void {
    const aliveIds = new Set(activeDrops.map((d) => d.id));
    for (const [id, vis] of this.drops.entries()) {
      if (!aliveIds.has(id)) {
        this.scene.remove(vis.group);
        this.drops.delete(id);
      }
    }

    for (const drop of activeDrops) {
      let vis = this.drops.get(drop.id);
      if (!vis) {
        const modelId = drop.type === 'gold' ? 'drop_gold' : drop.type === 'soul' ? 'drop_soul' : drop.type === 'core' ? 'drop_core' : 'drop_rune';
        const color = drop.type === 'gold' ? '#fbbf24' : drop.type === 'soul' ? '#38bdf8' : drop.type === 'core' ? '#f97316' : '#c084fc';
        const group = new THREE.Group();
        const inst = this.registry.instantiate(modelId, color, false);
        if (drop.type === 'rune') {
          inst.root.rotation.z = 0.42;
        }
        inst.root.updateMatrixWorld(true);
        const dBox = new THREE.Box3().setFromObject(inst.root);
        if (!dBox.isEmpty()) {
          const dSize = new THREE.Vector3();
          dBox.getSize(dSize);
          const maxDim = Math.max(dSize.x, dSize.y, dSize.z);
          if (maxDim > 1.15 && Number.isFinite(maxDim)) {
            inst.root.scale.multiplyScalar(1.15 / maxDim);
          }
        }
        group.add(inst.root);

        // Glowing loot halo ring underneath for crystal-clear mobile readability
        const haloMat = new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.72,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const halo = new THREE.Mesh(this.ringGeo, haloMat);
        halo.scale.setScalar(0.55);
        halo.position.y = -0.25;
        group.add(halo);

        this.scene.add(group);
        vis = { id: drop.id, group, phase: Math.random() * Math.PI * 2 };
        this.drops.set(drop.id, vis);
      }
      const bob = Math.sin(elapsed * 4.5 + vis.phase) * 0.14;
      vis.group.position.set(drop.x, drop.y + bob, drop.z);
      vis.group.rotation.y += dt * 2.2;
    }
  }

  public update(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.t += dt;
      const p = Math.min(1, pr.t / pr.dur);
      const x = pr.x1 + (pr.x2 - pr.x1) * p;
      const z = pr.z1 + (pr.z2 - pr.z1) * p;
      const y = pr.y1 + (pr.y2 - pr.y1) * p + Math.sin(p * Math.PI) * pr.arc;
      pr.mesh.position.set(x, y, z);

      // Align arrow along parabolic tangent so arrows arc upward then dive sharply!
      const vx = pr.x2 - pr.x1;
      const vz = pr.z2 - pr.z1;
      const vy = (pr.y2 - pr.y1) + Math.cos(p * Math.PI) * Math.PI * pr.arc;
      const hLen = Math.max(0.01, Math.hypot(vx, vz));
      pr.mesh.rotation.order = 'YXZ';
      pr.mesh.rotation.y = Math.atan2(-vz, vx);
      pr.mesh.rotation.z = Math.atan2(vy, hLen);

      if (p >= 1) {
        this.spawnHitBurst(pr.x2, pr.y2, pr.z2, pr.color, false);
        this.scene.remove(pr.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    for (let i = this.effects.length - 1; i >= 0; i--) {
      const fx = this.effects[i];
      fx.t += dt;
      const p = Math.min(1, fx.t / fx.dur);
      fx.update(p);
      if (p >= 1) {
        this.scene.remove(fx.obj);
        if ((fx.obj as THREE.Mesh).material) {
          ((fx.obj as THREE.Mesh).material as THREE.Material).dispose();
        }
        this.effects.splice(i, 1);
      }
    }
  }

  public clearAll(): void {
    for (const pr of this.projectiles) this.scene.remove(pr.mesh);
    this.projectiles = [];
    for (const fx of this.effects) this.scene.remove(fx.obj);
    this.effects = [];
    for (const d of this.drops.values()) this.scene.remove(d.group);
    this.drops.clear();
  }
}
