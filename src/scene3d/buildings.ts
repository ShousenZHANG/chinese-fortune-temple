// The courtyard in code (v2 spec 3D 场景): halls, the pavilion, the wish tree, walls, gate, pines and paving, built
// from repeated blocks — plinth, posts, beams, roofs — in the painting's palette, then merged into one mesh per colour
// so the whole courtyard is a handful of draw calls. The mountains are the 2.5D site's seamless backdrop on a ring.
import {
  BackSide, BoxGeometry, ConeGeometry, CylinderGeometry, Group, IcosahedronGeometry, Matrix4, Mesh, MeshBasicMaterial,
  MeshLambertMaterial, PlaneGeometry, RepeatWrapping, SRGBColorSpace, TextureLoader, type BufferGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import mountainsUrl from './assets/mountains.webp';
import {
  INCENSE, INNER, PAVILION_POSTS, PINES, PLACES, STEPS, TERRACE, TREE_TRUNK, WALL, type Place,
} from './layout.ts';

// 丹青 on rice paper (styles.css): packed earth, stone, cinnabar walls and posts, ink-dark tiles, blue-green beams.
const C = {
  earth: '#d6c3a0', paving: '#c9b591', stone: '#c3b190', stoneDark: '#a99772', cinnabar: '#b5432c', post: '#9c3a26',
  wall: '#c2614a', tile: '#4a3f3a', door: '#5a2f22', lattice: '#d9b06a', beam: '#3f6e72', plaque: '#26323a',
  pine: '#4f7356', pineDark: '#3f5f47', leaf: '#6f9160', leafLight: '#86a56f', trunk: '#6b4a32', ribbon: '#c2412d',
  tag: '#d8b865', bronze: '#7a6a4a', paper: '#efe3c8', wood: '#8a5a3b',
};

interface Frame { x: number; y: number; z: number; rot: number }
interface Part { geometry: BufferGeometry; color: string; outline: boolean; occludes: boolean }

class Builder {
  readonly parts: Part[] = [];

  put(geometry: BufferGeometry, color: string, frame: Frame, local: [number, number, number] = [0, 0, 0], opts: { outline?: boolean; occludes?: boolean } = {}): void {
    const m = new Matrix4().makeRotationY(frame.rot).setPosition(frame.x, frame.y, frame.z).multiply(new Matrix4().makeTranslation(...local));
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    flat.applyMatrix4(m);
    this.parts.push({ geometry: flat, color, outline: opts.outline ?? true, occludes: opts.occludes ?? true });
  }

  /** A hipped roof: a four-sided cone turned square to the axes, its eaves `w` by `d`. */
  roof(frame: Frame, local: [number, number, number], w: number, d: number, h: number): void {
    const cone = new ConeGeometry(1, 1, 4).rotateY(Math.PI / 4).scale(w / 2 / Math.SQRT1_2, h, d / 2 / Math.SQRT1_2);
    this.put(cone, C.tile, frame, local);
  }
}

const box = (w: number, h: number, d: number) => new BoxGeometry(w, h, d);
const post = (r: number, h: number) => new CylinderGeometry(r * 0.9, r, h, 8);
const frameOf = (p: Place): Frame => ({ x: p.centre.x, y: p.base, z: p.centre.z, rot: p.yaw + Math.PI });

// A hall faces +z in its own frame: plinth, cinnabar body, door and lattice, a row of posts under a painted beam, the
// plaque board above the door, and a hipped roof over deep eaves.
function hall(b: Builder, p: Place): void {
  const f = frameOf(p);
  const W = p.width;
  const D = p.depth;
  const top = 0.45 + 3;
  b.put(box(W + 2, 0.45, D + 2), C.stone, f, [0, 0.225, 0]);
  b.put(box(2.6, 0.22, 0.5), C.stoneDark, f, [0, 0.11, (D + 2) / 2 + 0.25], { occludes: false });
  b.put(box(W, 3, D), C.cinnabar, f, [0, 0.45 + 1.5, 0]);
  b.put(box(2, 2.2, 0.08), C.door, f, [0, 0.45 + 1.1, D / 2 + 0.04], { occludes: false });
  for (const sx of [-1, 1]) b.put(box(1.6, 1.2, 0.06), C.lattice, f, [sx * (W / 2 - 1.5), 0.45 + 1.6, D / 2 + 0.03], { occludes: false });
  for (const x of [-(W / 2 - 0.25), -W / 6, W / 6, W / 2 - 0.25]) b.put(post(0.2, 3), C.post, f, [x, 0.45 + 1.5, D / 2 + 0.65]);
  b.put(box(W + 0.8, 0.32, 0.36), C.beam, f, [0, top - 0.16, D / 2 + 0.65]);
  b.put(box(1.9, 0.55, 0.1), C.plaque, f, [0, 0.45 + 2.6, D / 2 + 0.06], { occludes: false });
  b.put(box(W + 2.6, 0.22, D + 2.9), C.tile, f, [0, top + 0.11, 0]);
  b.roof(f, [0, top + 0.22 + 1.15, 0], W + 2.4, D + 2.7, 2.3);
  b.put(box(W * 0.4, 0.28, 0.3), C.tile, f, [0, top + 0.22 + 1.85, 0]);
}

// 黄历亭: four posts round a stone table with the almanac open on it, under a wide hipped roof.
function pavilion(b: Builder, p: Place): void {
  const f = frameOf(p);
  const s = PAVILION_POSTS;
  b.put(box(5.4, 0.18, 5.4), C.stone, f, [0, 0.09, 0], { occludes: false });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.put(post(0.2, 2.8), C.post, f, [sx * s, 1.4, sz * s]);
  for (const sz of [-1, 1]) b.put(box(2 * s + 0.5, 0.26, 0.28), C.beam, f, [0, 2.75, sz * s]);
  for (const sx of [-1, 1]) b.put(box(0.28, 0.26, 2 * s + 0.5), C.beam, f, [sx * s, 2.75, 0]);
  b.roof(f, [0, 2.88 + 1.1, 0], 6.4, 6.4, 2.2);
  b.put(new CylinderGeometry(0.75, 0.6, 0.85, 10), C.stoneDark, f, [0, 0.43, 0]);
  b.put(box(0.6, 0.06, 0.45), C.paper, f, [0, 0.89, 0], { occludes: false });
  b.put(box(0.04, 0.07, 0.45), C.cinnabar, f, [0, 0.9, 0], { occludes: false });
}

// 许愿树: a broad tree hung with red ribbons and wooden wish tags.
function wishTree(b: Builder, p: Place): void {
  const f = frameOf(p);
  b.put(new CylinderGeometry(TREE_TRUNK * 0.7, TREE_TRUNK, 3.4, 9), C.trunk, f, [0, 1.7, 0]);
  b.put(new IcosahedronGeometry(2.6, 0), C.leaf, f, [0, 4.6, 0]);
  b.put(new IcosahedronGeometry(1.9, 0), C.leafLight, f, [1.4, 5.2, 0.6]);
  b.put(new IcosahedronGeometry(1.8, 0), C.leaf, f, [-1.3, 5, -0.7]);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const r = 1.6 + (i % 3) * 0.35;
    const y = 2.6 + (i % 4) * 0.22;
    b.put(box(0.07, 0.75, 0.02), C.ribbon, f, [Math.cos(a) * r, y, Math.sin(a) * r], { outline: false, occludes: false });
    if (i % 2) b.put(box(0.22, 0.3, 0.03), C.tag, f, [Math.cos(a) * r, y - 0.5, Math.sin(a) * r], { occludes: false });
  }
  b.put(new CylinderGeometry(1.6, 1.7, 0.35, 12), C.stone, f, [0, 0.17, 0], { occludes: false });
}

// 香客簿: a lectern with the book open on it.
function lectern(b: Builder, p: Place): void {
  const f = frameOf(p);
  b.put(box(p.width, 0.9, p.depth), C.wood, f, [0, 0.45, 0]);
  for (const sx of [-1, 1]) b.put(box(0.5, 0.05, 0.62), C.paper, f, [sx * 0.27, 0.93, 0], { occludes: false });
  b.put(box(0.06, 0.08, 0.64), C.cinnabar, f, [0, 0.94, 0], { occludes: false });
}

function pine(b: Builder, x: number, z: number, y = 0): void {
  const f = { x, y, z, rot: 0 };
  b.put(new CylinderGeometry(0.28, 0.4, 2, 7), C.trunk, f, [0, 1, 0]);
  b.put(new ConeGeometry(2, 2.4, 8), C.pineDark, f, [0, 2.6, 0]);
  b.put(new ConeGeometry(1.6, 2.2, 8), C.pine, f, [0, 3.7, 0]);
  b.put(new ConeGeometry(1.1, 1.9, 8), C.pine, f, [0, 4.7, 0]);
}

function walls(b: Builder): void {
  const { height: h, thick: t, gate } = WALL;
  const o = { x: 0, y: 0, z: 0, rot: 0 };
  const run = (x0: number, x1: number, z0: number, z1: number) => {
    b.put(box(x1 - x0, h, z1 - z0), C.wall, o, [(x0 + x1) / 2, h / 2, (z0 + z1) / 2]);
    b.put(box(x1 - x0 + 0.5, 0.3, z1 - z0 + 0.5), C.tile, o, [(x0 + x1) / 2, h + 0.15, (z0 + z1) / 2]);
  };
  run(INNER.x0 - t, INNER.x1 + t, INNER.z0 - t, INNER.z0);
  run(INNER.x0 - t, INNER.x0, INNER.z0, INNER.z1 + t);
  run(INNER.x1, INNER.x1 + t, INNER.z0, INNER.z1 + t);
  run(INNER.x0, -gate, INNER.z1, INNER.z1 + t);
  run(gate, INNER.x1, INNER.z1, INNER.z1 + t);
  // 山门: two piers, a beam and a roof over the opening; the doors stand open onto the hillside.
  const g = { x: 0, y: 0, z: INNER.z1 + t / 2, rot: 0 };
  for (const sx of [-1, 1]) {
    b.put(box(1.2, 3.6, 1.6), C.wall, g, [sx * (gate + 0.6), 1.8, 0]);
    b.put(box(1.1, 2.6, 0.12), C.door, g, [sx * (gate - 0.1), 1.3, 0.55], { occludes: false });
  }
  b.put(box(2 * gate + 2.6, 0.4, 1.8), C.beam, g, [0, 3.8, 0]);
  b.roof(g, [0, 4.0 + 0.9, 0], 2 * gate + 4, 3.4, 1.8);
  b.put(box(2 * gate, 0.06, 1.6), C.stoneDark, g, [0, 0.03, 0], { outline: false, occludes: false });
}

function grounds(b: Builder): void {
  const o = { x: 0, y: 0, z: 0, rot: 0 };
  const flat = { outline: false, occludes: false };
  b.put(new PlaneGeometry(260, 260).rotateX(-Math.PI / 2), C.earth, o, [0, 0, 0], flat);
  const slab = (x0: number, x1: number, z0: number, z1: number) => b.put(box(x1 - x0, 0.04, z1 - z0), C.paving, o, [(x0 + x1) / 2, 0.02, (z0 + z1) / 2], flat);
  slab(-2, 2, STEPS.z1, INNER.z1);
  slab(-9.3, -2, -2.4, 0.4);
  slab(2, 9.3, -2.4, 0.4);
  slab(-10.4, -2, 9.6, 12.4);
  slab(2, 10.8, 9.2, 11.8);
  // 紫微殿's terrace and the steps up to it.
  const { x0, x1, z0, z1, h } = TERRACE;
  b.put(box(x1 - x0, h, z1 - z0), C.stone, o, [(x0 + x1) / 2, h / 2, (z0 + z1) / 2]);
  const n = 6;
  const depth = (STEPS.z1 - STEPS.z0) / n;
  for (let i = 0; i < n; i++) {
    const rise = (h * (n - i)) / n;
    b.put(box(STEPS.x1 - STEPS.x0, rise, depth), C.stoneDark, o, [0, rise / 2, STEPS.z0 + depth * (i + 0.5)], { occludes: false });
  }
  for (const sx of [-1, 1]) b.put(box(0.4, h + 0.3, STEPS.z1 - STEPS.z0), C.stone, o, [sx * (STEPS.x1 + 0.2), (h + 0.3) / 2, (STEPS.z0 + STEPS.z1) / 2]);
  // 香炉 on the axis
  const burner = { x: INCENSE.x, y: 0, z: INCENSE.z, rot: 0 };
  b.put(new CylinderGeometry(0.75, 0.6, 0.9, 10), C.bronze, burner, [0, 0.75, 0]);
  b.put(new CylinderGeometry(0.85, 0.85, 0.12, 10), C.bronze, burner, [0, 1.25, 0]);
  for (const sx of [-1, 0, 1]) b.put(new CylinderGeometry(0.02, 0.02, 0.6, 4), C.ribbon, burner, [sx * 0.15, 1.6, 0], { outline: false, occludes: false });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    b.put(box(0.16, 0.3, 0.16), C.bronze, burner, [Math.cos(a) * 0.5, 0.15, Math.sin(a) * 0.5], { occludes: false });
  }
}

function backdrop(): Mesh {
  const texture = new TextureLoader().load(mountainsUrl);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = RepeatWrapping;
  texture.repeat.set(3, 1);
  const material = new MeshBasicMaterial({ map: texture, side: BackSide, fog: false });
  material.userData.outlineParameters = { visible: false };
  const ring = new Mesh(new CylinderGeometry(110, 110, 70, 48, 1, true), material);
  ring.position.y = 25;
  return ring;
}

export interface Courtyard {
  group: Group;
  /** What the camera pulls in front of: walls, buildings, trees. */
  occluders: Mesh[];
}

/** Builds the courtyard once; one merged mesh per colour, outline and occlusion. */
export function buildCourtyard(): Courtyard {
  const b = new Builder();
  grounds(b);
  walls(b);
  for (const p of PLACES) {
    if (p.kind === 'hall') hall(b, p);
    else if (p.kind === 'pavilion') pavilion(b, p);
    else if (p.kind === 'tree') wishTree(b, p);
    else lectern(b, p);
  }
  for (const p of PINES) pine(b, p.x, p.z, p.z < TERRACE.z1 && Math.abs(p.x) < TERRACE.x1 ? TERRACE.h : 0);
  const group = new Group();
  const occluders: Mesh[] = [];
  const byKey = new Map<string, Part[]>();
  for (const part of b.parts) {
    const key = `${part.color}|${part.outline}|${part.occludes}`;
    byKey.set(key, [...(byKey.get(key) ?? []), part]);
  }
  const materials = new Map<string, MeshLambertMaterial>();
  for (const parts of byKey.values()) {
    const { color, outline, occludes } = parts[0];
    const geometry = mergeGeometries(parts.map((p) => p.geometry));
    if (!geometry) throw new Error(`could not merge the ${color} parts`);
    const material = materials.get(`${color}|${outline}`) ?? new MeshLambertMaterial({ color, flatShading: true });
    if (!outline) material.userData.outlineParameters = { visible: false };
    materials.set(`${color}|${outline}`, material);
    const mesh = new Mesh(geometry, material);
    group.add(mesh);
    if (occludes) occluders.push(mesh);
  }
  group.add(backdrop());
  return { group, occluders };
}
