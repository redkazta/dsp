/**
 * Constructor de escena Three.js del configurador.
 *
 * Vive separado de cualquier "motor". Solo *construye* objetos (vampiro,
 * prendas) sobre un `THREE.Group`; el renderer, la cámara y los controles los
 * monta `OutfitViewer` (cliente) con `import('three')` diferido.
 *
 * Todo es procedural: cubos, planos y cilindros. Nada de OBJ/GLB externos.
 * La geometría es "blocky" a propósito (referencia conceptual Minecraft/Roblox
 * sin copiar activos) y deja separación entre brazos y torso para evitar
 * intersecciones al vestir.
 */
import * as THREE from 'three';
import type { GarmentAsset } from './types';

/** Paleta y medidas de la mascota. Encapsulable en `BrandAvatarConfig`. */
export interface AvatarConfig {
  skin: number;
  skinShade: number;
  hair: number;
  eye: number;
  fang: number;
  cape?: number | null;
}

export const DSP_VAMPIRE: AvatarConfig = {
  skin: 0xd9d4e6,
  skinShade: 0xbdb6cf,
  hair: 0x15121c,
  eye: 0x7b1226,
  fang: 0xffffff,
  cape: 0x0a0a0c,
};

export interface AvatarParts {
  root: THREE.Group;
  head: THREE.Group;
  torso: THREE.Mesh;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  feet: THREE.Group[];
  /** Anclas donde se cuelgan las prendas. */
  topAnchor: THREE.Group;
  bottomAnchor: THREE.Group;
}

const BOX = new THREE.BoxGeometry(1, 1, 1);

function box(w: number, h: number, d: number, color: number, opts?: { roughness?: number }) {
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: opts?.roughness ?? 0.85,
    metalness: 0.05,
  });
  const mesh = new THREE.Mesh(BOX, mat);
  mesh.scale.set(w, h, d);
  return mesh;
}

/**
 * Vampiro humanoide estilizado, de pie y en pose relajada.
 * Altura total ≈ 2.4 unidades; centro del torso en y≈0.
 */
export function buildVampire(config: AvatarConfig = DSP_VAMPIRE): AvatarParts {
  const root = new THREE.Group();
  root.name = 'vampire';

  // Piernas: separadas del centro para que los jeans no se superpongan.
  const legMatColor = config.skinShade;

  const makeLeg = (side: number) => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.19, -0.62, 0);
    const thigh = box(0.26, 0.62, 0.28, legMatColor);
    thigh.position.y = -0.31;
    leg.add(thigh);
    const shin = box(0.23, 0.42, 0.25, legMatColor);
    shin.position.y = -0.78;
    leg.add(shin);
    return leg;
  };

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);
  root.add(leftLeg, rightLeg);

  // Pie neutral (decorativo, sin precio).
  const feet: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const foot = box(0.3, 0.16, 0.46, 0x0c0c10);
    foot.position.set(side * 0.19, -1.06, 0.08);
    root.add(foot);
    feet.push(foot as unknown as THREE.Group);
  }

  // Torso: chaqueta/camisa base del propio vampiro (debajo de la prenda real).
  const torso = box(0.62, 0.68, 0.34, 0x101018);
  torso.position.y = 0.02;
  root.add(torso);

  // Cuello y cabeza.
  const neck = box(0.16, 0.12, 0.16, config.skinShade);
  neck.position.y = 0.4;
  root.add(neck);

  const head = new THREE.Group();
  head.position.y = 0.66;
  root.add(head);

  const skull = box(0.5, 0.5, 0.46, config.skin);
  head.add(skull);

  // Cabello: casquete superior + mechones laterales.
  const hairTop = box(0.54, 0.2, 0.5, config.hair);
  hairTop.position.y = 0.22;
  head.add(hairTop);
  const hairBack = box(0.54, 0.34, 0.12, config.hair);
  hairBack.position.set(0, 0.05, -0.22);
  head.add(hairBack);
  for (const side of [-1, 1]) {
    const tuft = box(0.08, 0.5, 0.44, config.hair);
    tuft.position.set(side * 0.26, 0.06, 0);
    tuft.rotation.z = side * 0.08;
    head.add(tuft);
  }

  // Cara: ojos rojos y colmillos discretos.
  for (const side of [-1, 1]) {
    const eye = box(0.09, 0.07, 0.03, config.eye);
    eye.position.set(side * 0.11, 0.04, 0.235);
    head.add(eye);
    const fang = box(0.03, 0.06, 0.02, config.fang);
    fang.position.set(side * 0.06, -0.16, 0.235);
    head.add(fang);
  }
  const mouth = box(0.16, 0.02, 0.02, 0x2b1220);
  mouth.position.set(0, -0.12, 0.235);
  head.add(mouth);

  // Orejas puntiagudas.
  for (const side of [-1, 1]) {
    const ear = box(0.06, 0.16, 0.1, config.skin);
    ear.position.set(side * 0.27, 0.08, 0);
    ear.rotation.z = side * 0.5;
    head.add(ear);
  }

  // Brazos: separados del torso (x = ±0.42) para vestir sin intersectar.
  const makeArm = (side: number) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.42, 0.28, 0);
    const upper = box(0.18, 0.42, 0.2, 0x101018);
    upper.position.y = -0.21;
    arm.add(upper);
    const fore = box(0.16, 0.4, 0.18, config.skinShade);
    fore.position.y = -0.62;
    arm.add(fore);
    const hand = box(0.15, 0.14, 0.16, config.skin);
    hand.position.y = -0.88;
    arm.add(hand);
    arm.rotation.z = side * -0.06; // pose relajada, no pegada al cuerpo
    return arm;
  };

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  root.add(leftArm, rightArm);

  // Anclas de prendas.
  const topAnchor = new THREE.Group();
  topAnchor.position.y = 0.02;
  root.add(topAnchor);

  const bottomAnchor = new THREE.Group();
  bottomAnchor.position.y = -0.3;
  root.add(bottomAnchor);

  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  return { root, head, torso, leftArm, rightArm, leftLeg, rightLeg, feet, topAnchor, bottomAnchor };
}

// ---------------------------------------------------------------------------
// Prendas
// ---------------------------------------------------------------------------

/** Textura de tela con ruido sutil en el color base (sin `CanvasTexture` en SSR). */
function fabricMaterial(color: string, side: THREE.Side = THREE.FrontSide) {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    roughness: 0.92,
    metalness: 0.02,
    side,
  });
}

/** Convierte una data URL (o null) en `Texture` de Three. */
export function textureFromUrl(url: string | null | undefined): THREE.Texture | null {
  if (!url) return null;
  const loader = new THREE.TextureLoader();
  const tex = loader.load(url);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * Geometría de playera: torso ligeramente mayor al cuerpo + mangas cortas.
 * Cada cara puede llevar su propio material (frente/espalda/lados/mangas).
 */
export function buildTshirt(asset: GarmentAsset): THREE.Group {
  const group = new THREE.Group();
  group.name = 'tshirt';

  const frontTex = textureFromUrl(asset.textures?.front);
  const backTex = textureFromUrl(asset.textures?.back);

  const plainFront = fabricMaterial(asset.baseColor);
  const plainBack = fabricMaterial(asset.baseColor);
  const side = fabricMaterial(asset.baseColor);

  const frontMat = frontTex
    ? new THREE.MeshStandardMaterial({ map: frontTex, roughness: 0.9, metalness: 0.02 })
    : plainFront;
  const backMat = backTex
    ? new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.9, metalness: 0.02 })
    : frontTex
      ? plainBack // sin espalda confiable: tela lisa, NUNCA el frente repetido
      : plainBack;

  // Orden de materiales de BoxGeometry: +X, -X, +Y, -Y, +Z(frente), -Z(espalda).
  const materials = [side, side, side, side, frontMat, backMat];

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.78, 0.4), materials);
  body.position.y = 0.04;
  group.add(body);

  // Mangas cortas, usando color de tela (o la textura del frente como detalle).
  const sleeveMat = frontTex
    ? new THREE.MeshStandardMaterial({ map: frontTex, roughness: 0.9 })
    : fabricMaterial(asset.baseColor);

  for (const dir of [-1, 1]) {
    const sleeve = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.3, 0.36), sleeveMat);
    sleeve.position.set(dir * 0.5, 0.22, 0);
    group.add(sleeve);
  }

  // Cuello (cuello redondo).
  const collar = new THREE.Mesh(
    new THREE.TorusGeometry(0.13, 0.035, 8, 16),
    fabricMaterial(asset.baseColor)
  );
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.45;
  group.add(collar);

  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  return group;
}

/**
 * Geometría de jeans: cintura, cadera y dos piernas independientes.
 * Cada pierna usa su propia textura para no duplicar estampados asimétricos.
 */
export function buildJeans(asset: GarmentAsset): THREE.Group {
  const group = new THREE.Group();
  group.name = 'jeans';

  const leftTex = textureFromUrl(asset.textures?.legLeft);
  const rightTex = textureFromUrl(asset.textures?.legRight);

  const matFor = (tex: THREE.Texture | null) =>
    tex
      ? new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 })
      : fabricMaterial(asset.baseColor);

  const waistMat = fabricMaterial(asset.baseColor);
  const waist = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.24, 0.42), waistMat);
  waist.position.y = 0.62;
  group.add(waist);

  const hip = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.26, 0.42), waistMat);
  hip.position.y = 0.4;
  group.add(hip);

  // Piernas: cajas alargadas, ligeramente holgadas (streetwear).
  const legs: Array<{ x: number; tex: THREE.Texture | null }> = [
    { x: -0.19, tex: leftTex },
    { x: 0.19, tex: rightTex },
  ];

  for (const leg of legs) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.02, 0.36), matFor(leg.tex));
    mesh.position.set(leg.x, -0.22, 0);
    group.add(mesh);
  }

  group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });

  return group;
}

/** Libera geometrías, materiales y texturas de un grupo antes de quitarlo. */
export function disposeGroup(group: THREE.Object3D | null | undefined): void {
  if (!group) return;
  group.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry?.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (!mat) continue;
        const m = mat as THREE.MeshStandardMaterial;
        m.map?.dispose();
        m.dispose();
      }
    }
  });
  group.clear();
}
