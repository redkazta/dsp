/**
 * `OutfitViewer` — monta el configurador 3D en el navegador.
 *
 * Se carga con `import()` diferido desde el componente Astro, así Three.js
 * nunca viaja al resto de la tienda. Responsabilidades:
 *
 * - crear renderer/cámara/luces y control orbital propio (sin dependencias),
 * - montar el vampiro y poner/quitar prendas sin reconstruir la escena,
 * - cancelar procesamientos obsoletos al cambiar de prenda rápido,
 * - pausar el render cuando la pestaña no está visible,
 * - respetar `prefers-reduced-motion` (sin giro automático ni idle),
 * - degradar con elegancia si WebGL no está disponible.
 */
import * as THREE from 'three';
import { buildJeans, buildTshirt, buildVampire, disposeGroup, type AvatarParts } from '../../lib/outfit/avatar';
import { ProceduralWebGarmentProvider } from '../../lib/outfit/provider';
import type { GarmentAsset } from '../../lib/outfit/types';

export interface OutfitViewerOptions {
  canvas: HTMLCanvasElement;
  /** Callback cuando un prenda cambia de estado visual. */
  onGarmentState?: (slot: 'tops' | 'bottoms', state: 'ok' | 'low' | 'error') => void;
}

interface GarmentSlot {
  group: THREE.Group | null;
  asset: GarmentAsset | null;
  controller: AbortController | null;
}

const TARGET_Y = 0;
const MIN_POLAR = Math.PI * 0.28;
const MAX_POLAR = Math.PI * 0.72;

export class OutfitViewer {
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private avatar: AvatarParts;
  private slots: Record<'tops' | 'bottoms', GarmentSlot> = {
    tops: { group: null, asset: null, controller: null },
    bottoms: { group: null, asset: null, controller: null },
  };

  // Orbital manual.
  private azimuth = 0;
  private polar = Math.PI / 2;
  private distance = 4.6;
  private targetAzimuth = 0;
  private targetPolar = Math.PI / 2;
  private targetDistance = 4.6;

  // Rotación automática opcional.
  private autoRotate = false;
  private reducedMotion = false;
  // Vista flash/reflectiva global (no es una SKU): solo cambia texturas decal.
  private flashOn = false;

  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private lastInteraction = 0;

  private raf = 0;
  private disposed = false;
  private visible = true;
  private onGarmentState?: OutfitViewerOptions['onGarmentState'];

  constructor(opts: OutfitViewerOptions) {
    this.onGarmentState = opts.onGarmentState;
    this.reducedMotion =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false);

    this.renderer = new THREE.WebGLRenderer({ canvas: opts.canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = false;

    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    this.camera.position.set(0, 0.1, this.distance);
    this.camera.lookAt(0, TARGET_Y, 0);

    this.avatar = buildVampire();
    this.avatar.root.position.y = 0;
    this.scene.add(this.avatar.root);

    this.addLights();
    this.bindEvents(opts.canvas);
    this.resize();
    this.loop();
  }

  private addLights() {
    const hemi = new THREE.HemisphereLight(0xfff4d6, 0x0a0a0c, 1.1);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xffe28a, 1.6);
    key.position.set(2.4, 3.2, 3.4);
    this.scene.add(key);

    const rim = new THREE.DirectionalLight(0x8a6bff, 0.7);
    rim.position.set(-2.6, 1.6, -2.4);
    this.scene.add(rim);
  }

  private bindEvents(canvas: HTMLCanvasElement) {
    const onDown = (e: PointerEvent) => {
      this.dragging = true;
      this.autoRotate = false;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      canvas.setPointerCapture(e.pointerId);
    };
    const onMove = (e: PointerEvent) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      this.targetAzimuth -= dx * 0.008;
      this.targetPolar = Math.min(MAX_POLAR, Math.max(MIN_POLAR, this.targetPolar - dy * 0.006));
      this.lastInteraction = performance.now();
    };
    const onUp = (e: PointerEvent) => {
      this.dragging = false;
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      this.targetDistance = Math.min(7, Math.max(2.8, this.targetDistance + e.deltaY * 0.003));
      this.autoRotate = false;
      this.lastInteraction = performance.now();
    };

    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('wheel', onWheel, { passive: false });

    document.addEventListener('visibilitychange', this.onVisibility);
    window.addEventListener('resize', this.resize);
  }

  private onVisibility = () => {
    this.visible = document.visibilityState === 'visible';
  };

  private resize = () => {
    const parent = this.renderer.domElement.parentElement;
    if (!parent) return;
    const w = parent.clientWidth || 320;
    const h = parent.clientHeight || 420;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };

  private applyCamera() {
    // Interpola suavemente hacia el objetivo.
    this.azimuth += (this.targetAzimuth - this.azimuth) * 0.14;
    this.polar += (this.targetPolar - this.polar) * 0.14;
    this.distance += (this.targetDistance - this.distance) * 0.14;

    const x = this.distance * Math.sin(this.polar) * Math.sin(this.azimuth);
    const y = this.distance * Math.cos(this.polar);
    const z = this.distance * Math.sin(this.polar) * Math.cos(this.azimuth);
    this.camera.position.set(x, y + TARGET_Y, z);
    this.camera.lookAt(0, TARGET_Y, 0);
  }

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);

    if (!this.visible) return;

    const now = performance.now();
    const idle = now - this.lastInteraction > 3500;

    if (this.autoRotate && !this.dragging && !this.reducedMotion) {
      this.targetAzimuth += 0.004;
    }

    // Idle sutil: mece al vampiro sin mover la cámara (solo si hay poco
    // movimiento permitido y no se está arrastrando).
    if (!this.reducedMotion && idle && !this.dragging) {
      this.avatar.root.position.y = Math.sin(now * 0.0016) * 0.012;
      this.avatar.head.rotation.y = Math.sin(now * 0.0009) * 0.06;
    }

    this.applyCamera();
    this.renderer.render(this.scene, this.camera);
  };

  // ------------------------------------------------------------------ API

  /** Coloca (o quita, con `null`) una prenda en su slot. */
  async setGarment(slot: 'tops' | 'bottoms', product: {
    id: string;
    name: string;
    category: 'tops' | 'bottoms';
    images: { url: string; view: 'front' | 'back' | 'side' | 'detail' | 'unknown'; confidence: number }[];
  } | null): Promise<void> {
    const current = this.slots[slot];
    current.controller?.abort();

    // Quitar la prenda anterior.
    this.unmount(slot);

    if (!product) {
      this.onGarmentState?.(slot, 'ok');
      return;
    }

    const controller = new AbortController();
    current.controller = controller;

    try {
      const asset = await ProceduralWebGarmentProvider.resolve(
        {
          productId: product.id,
          category: product.category,
          name: product.name,
          images: product.images,
        },
        controller.signal
      );

      // Una selección más nueva ya reemplazó ésta: se descarta.
      if (controller.signal.aborted || this.slots[slot].controller !== controller) {
        return;
      }

      if (!asset) {
        this.onGarmentState?.(slot, 'error');
        return;
      }

      const group = asset.geometry === 'jeans' ? buildJeans(asset) : buildTshirt(asset);
      const anchor = slot === 'tops' ? this.avatar.topAnchor : this.avatar.bottomAnchor;
      if (slot === 'bottoms') group.position.y = -0.3;
      anchor.add(group);
      if (this.flashOn) this.applyFlash(group, true);

      current.group = group;
      current.asset = asset;
      current.controller = null;
      this.onGarmentState?.(slot, asset.confidence === 'LOW' ? 'low' : 'ok');
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      if (current.controller === controller) current.controller = null;
      this.onGarmentState?.(slot, 'error');
    }
  }

  private unmount(slot: 'tops' | 'bottoms') {
    const entry = this.slots[slot];
    if (entry.group) {
      entry.group.parent?.remove(entry.group);
      disposeGroup(entry.group);
    }
    // Se muta la entrada en lugar de reemplazar el objeto: `setGarment`
    // conserva `current` y comprueba su controlador tras el `await`. Si se
    // cambiara la identidad de `this.slots[slot]`, esa comprobación se
    // dispararía siempre y la prenda nunca llegaría a montarse en el avatar.
    entry.group = null;
    entry.asset = null;
  }

  /** Estado global de vista flash/reflectiva. No toca producto, talla ni precio. */
  setFlash(on: boolean) {
    this.flashOn = on;
    for (const slot of ['tops', 'bottoms'] as const) {
      const g = this.slots[slot].group;
      if (g) this.applyFlash(g, on);
    }
  }

  /** Intercambia normal↔flash solo en decals que tengan variante flash. */
  private applyFlash(group: THREE.Group, on: boolean) {
    group.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const ud = mesh.userData as {
        normalMap?: THREE.Texture;
        flashMap?: THREE.Texture;
      };
      if (ud?.flashMap && ud.normalMap) {
        const mat = mesh.material as THREE.MeshStandardMaterial;
        const next = on ? ud.flashMap : ud.normalMap;
        if (mat && mat.map !== next) {
          mat.map = next;
          mat.needsUpdate = true;
        }
      }
    });
  }

  /** Vista rápida: frente, espalda, lateral. */
  setView(view: 'front' | 'back' | 'left' | 'right') {
    this.autoRotate = false;
    const map = { front: 0, back: Math.PI, left: -Math.PI / 2, right: Math.PI / 2 };
    this.targetAzimuth = map[view];
  }

  setAutoRotate(on: boolean) {
    if (this.reducedMotion) return;
    this.autoRotate = on;
    this.lastInteraction = performance.now();
  }

  reset() {
    this.autoRotate = false;
    this.targetAzimuth = 0;
    this.targetPolar = Math.PI / 2;
    this.targetDistance = 4.6;
  }

  get isReducedMotion() {
    return this.reducedMotion;
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.removeEventListener('resize', this.resize);

    this.slots.tops.controller?.abort();
    this.slots.bottoms.controller?.abort();
    disposeGroup(this.avatar.root);
    this.renderer.dispose();
  }
}

/** ¿Este entorno puede crear un contexto WebGL? */
export function webglAvailable(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2') ||
      canvas.getContext('webgl') ||
      canvas.getContext('experimental-webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}
