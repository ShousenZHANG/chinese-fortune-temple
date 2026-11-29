// 香客与小和尚定稿 (kenney-monk-handoff/FINAL-DESIGN.md, 2026-11-29): the design tables, the recoloured body, the
// accessories and the rigid blocks the clip check measures. Ported from the handoff's preview/figure-kenney.js; the
// numbers are unchanged. No DOM: scripts/clip-check.mjs runs this in Node, so local imports carry their .ts extension.
//
// 角色单位: the edited bind pose with the soles on y = 0, the figure facing +Z and +X on the viewer's right. Accessories
// are built in these units and hung on the bones through the inverse bind matrices; the stage scales the whole figure.
import {
  BufferAttribute, BufferGeometry, Color, DataTexture, Euler, MeshToonMaterial, NearestFilter, Quaternion, RedFormat,
  Vector2, Vector3, type SkinnedMesh, type TypedArray,
} from 'three';

export type Variant = 'pilgrim' | 'monk';
export type Vec3 = [number, number, number];
export const BONES = ['root', 'leg-left', 'leg-right', 'torso', 'arm-left', 'arm-right', 'head'] as const;
export type BoneName = (typeof BONES)[number];

export const HIP = 0.17625; // 原模型腿骨枢轴高度
export const SHOE_LINE = 0.02875; // 原模型鞋底色带的上沿，没有三角面跨过它
const SHOE_BOX_TOP = 0.0675; // 原模型宽鞋盒和较窄裤腿的分界
export const GAP = 0.004; // 两手相合时最近面的距离
const ARM_ROOT_X = 0.139;
const STATION_MERGE = 0.004;

interface Palette {
  skin: string; hair: string; eyes: string; robe: string; inner: string; sash: string;
  pants: string; shoes: string; blush: string; edge: string; strap: string;
}
interface MonkPalette extends Palette {
  bamboo: string; bambooDark: string; cord: string; book1: string; book2: string; pages: string;
}

const INK = '#3b2f2a';
export const COLORS: { pilgrim: Palette; monk: MonkPalette } = {
  pilgrim: {
    skin: '#e8b892', hair: '#2b2420', eyes: INK, robe: '#3f6e8c', inner: '#f2e6cf', sash: '#8a5a3b',
    pants: '#4a4038', shoes: '#2f2724', blush: '#e8998a', edge: '#f2e6cf', strap: '#8a5a3b',
  },
  monk: {
    skin: '#f3cdb0', hair: '#f3cdb0', eyes: INK, robe: '#cf7d33', inner: '#e9b347', sash: '#a9622e',
    pants: '#efe3c8', shoes: '#7a4e2e', blush: '#f09a92', edge: '#c2412d', strap: '#7a4e2e',
    bamboo: '#d8b865', bambooDark: '#b8923f', cord: '#c2412d', book1: '#5c7e9a', book2: '#4e6f8c', pages: '#efe3c8',
  },
};

export interface Design {
  height: number; torso: number; head: number; arm: Vec3; leg: Vec3;
  keepHair: boolean; legSwing: number; armSwing: number; twist: number;
  armRaise: number; nodScale: number; nodArms: number;
  bow: { torso: number; head: number };
  gassho: { belowChin: number; shoulder: number; drop: number };
  paint: { blushK: number; panelK: number; edgeK: number; strapK: number; backK: number };
}

// 骨骼缩放：torso、head 统一缩放；arm 相对 torso，三个数是长、高、厚；leg 是宽、长、厚。定稿用 Kenney 原生 Q 版比例，
// 只把手臂缩短到 0.88。legSwing、armSwing：走路时腿、手臂摆幅保留的比例；armRaise：手臂比原片外张的角度（原片的站立、
// 点头里上臂会压进大腿；和尚还要让开下摆前片）；nodArms：点头时手臂拍动保留的比例；gassho.belowChin：合十时手顶低于
// 下巴多少；gassho.shoulder：合十时两肩前移（整臂是一根直骨，比躯干厚度短）；gassho.drop：合十时两肩下沉（原模型肩顶
// 比下巴底高 0.025，手臂水平前伸时肩头会顶进下巴）。
export const DESIGN: Record<Variant, Design> = {
  pilgrim: {
    height: 1.7, torso: 1, head: 1, arm: [0.88, 1, 1], leg: [1, 1, 1],
    keepHair: true, legSwing: 0.7, armSwing: 0.8, twist: 1,
    armRaise: 17, nodScale: 1, nodArms: 0.6, bow: { torso: 14, head: 12 }, gassho: { belowChin: 0.03, shoulder: 0.13, drop: 0.04 },
    paint: { blushK: 0.35, panelK: 0, edgeK: 1, strapK: 0, backK: 1 },
  },
  monk: {
    height: 1.36, torso: 1, head: 1, arm: [0.88, 1, 1], leg: [1, 1, 1],
    keepHair: false, legSwing: 0.55, armSwing: 0.6, twist: 0.5,
    // 和尚合十只微微低头、不弯腰：下摆铰在腰上，上身一弯，手臂就压到下摆前片。
    armRaise: 22, nodScale: 0.6, nodArms: 0.6, bow: { torso: 0, head: 4 }, gassho: { belowChin: 0.02, shoulder: 0.13, drop: 0.025 },
    paint: { blushK: 0.7, panelK: 1, edgeK: 1, strapK: 1, backK: 0 },
  },
};

// 衣饰参数（角色单位，sashBind 是原模型绑定单位）。改这张表就能调形，穿模检测会重新核算。
export const PARTS = {
  clearance: 0.0025, // 建造时留的间隙；检测标准是 0.002，多留一点免得浮点误差把正好 0.002 的判成不合格
  sashBind: { y0: 0.178, y1: 0.216 }, // 腰带画在躯干上：手臂根部嵌在躯干两侧，立体腰带一定会被手臂穿过
  knot: { size: [0.05, 0.04, 0.026] as Vec3, x: 0.072 },
  // 下摆：hingeDrop 是铰线比躯干下沿低多少（合十放手经过中间姿势时，上臂才不压前片）
  hem: { hingeDrop: 0.008, bottomY: 0.078, innerTop: 0.15, innerBottom: 0.168, halfTop: 0.162, halfBottom: 0.178, thick: 0.012, openFront: 0.9, openBack: 0.7 },
  tails: { long: 0.016, short: 0.032 }, // 和尚两条垂带下端高出下摆下沿多少
  box: { width: 0.2, depth: 0.1, top: 1, aboveHinge: 0.02 },
  knotDrop: 0.012, // 和尚的带结上沿低于下摆铰线多少
  mid: [0.85, -0.03, 0.5] as Vec3, // 抬手的中间姿势（左臂方向）：先向前外侧、几乎水平，再去合十或指路
  // 右臂指向：前方偏右、略低于水平。再高，手碰到大头侧面；再低或再靠前，上臂压到大腿和下摆前片。
  point: [-0.75, -0.02, 0.66] as Vec3,
  pointTurn: { torso: -2, head: -12 },
  pointShoulder: 0.08, // 指路时右肩前移：上臂离开大腿和下摆，手离开大头侧面
  pointDrop: 0.03, // 指路时右肩下沉：肩头不顶进下巴
};

type BodyPart = 'hair' | 'eyes' | 'face' | 'ear' | 'hand' | 'cuff' | 'sleeve' | 'jacket' | 'shirt' | 'tie' | 'shoe' | 'shoeTop' | 'trousers';
type CollideKind = 'skull' | 'ear' | 'hair' | 'hand' | 'cuff' | 'upper' | 'torso' | 'leg';
type Axis = 'x' | 'y' | 'z';

const ROLE: Record<BodyPart, keyof Palette> = {
  hair: 'hair', eyes: 'eyes', face: 'skin', ear: 'skin', hand: 'skin', cuff: 'inner', sleeve: 'robe',
  jacket: 'robe', shirt: 'inner', tie: 'inner', shoe: 'shoes', shoeTop: 'pants', trousers: 'pants',
};
const COLLIDE: Partial<Record<BodyPart, CollideKind>> = {
  face: 'skull', ear: 'ear', hair: 'hair', hand: 'hand', cuff: 'cuff', sleeve: 'upper',
  jacket: 'torso', shirt: 'torso', tie: 'torso', shoe: 'leg', shoeTop: 'leg', trousers: 'leg',
};
// 检测用的身体块：原模型的头、躯干、手臂、腿都有倒角和收窄，整块包围盒会把空气算成实体。每个部件沿长轴在原模型顶点
// 所在的每个位置切开（相距不到 STATION_MERGE 的合并），每段是两端截面外接矩形连成的棱台：两端之间没有顶点，三角面在
// 段内是线性的，所以棱台一定包住这一段。cuts 是必切的位置（原模型绑定单位，手臂取 |x|）。
const SLICES: Partial<Record<CollideKind, { axis: Axis; cuts: number[] }>> = {
  torso: { axis: 'y', cuts: [] },
  skull: { axis: 'y', cuts: [] },
  hair: { axis: 'y', cuts: [] },
  upper: { axis: 'x', cuts: [ARM_ROOT_X] }, // 躯干侧面：以内是藏在躯干里的手臂根部
  cuff: { axis: 'x', cuts: [] },
  hand: { axis: 'x', cuts: [] },
  leg: { axis: 'y', cuts: [SHOE_LINE, SHOE_BOX_TOP, HIP] }, // HIP 以上是藏在躯干里的大腿细桩（legStub，不检测）
};

function bodyPart(bone: string, strip: string, cx: number, cy: number): BodyPart {
  if (bone === 'head') return strip === '1,2' ? 'hair' : strip === '7,3' ? 'eyes' : Math.abs(cx) > 0.175 ? 'ear' : 'face';
  if (bone.startsWith('arm')) return strip === '5,2' ? 'hand' : strip === '15,3' ? 'cuff' : 'sleeve';
  if (bone === 'torso') return strip === '15,2' ? 'tie' : strip === '15,3' ? 'shirt' : 'jacket';
  if (bone.startsWith('leg')) return cy < SHOE_LINE ? 'shoe' : cy < SHOE_BOX_TOP ? 'shoeTop' : 'trousers';
  return 'jacket';
}

const side = (bone: string): 'L' | 'R' => (bone.endsWith('left') ? 'L' : 'R');
export const v3 = (x = 0, y = 0, z = 0): Vector3 => new Vector3(x, y, z);
export const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;

// ---------- shared materials ----------

function gradientMap(): DataTexture {
  const texture = new DataTexture(new Uint8Array([105, 185, 255]), 3, 1, RedFormat);
  texture.minFilter = NearestFilter;
  texture.magFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}
const GRADIENT = gradientMap();

const BODY_PAINT_GLSL = `
uniform vec3 uBlush; uniform float uBlushK;
uniform vec3 uEdge; uniform float uEdgeK;
uniform vec3 uPanel; uniform float uPanelK;
uniform vec3 uStrap; uniform float uStrapK;
uniform vec3 uBack; uniform float uBackK;
uniform vec3 uSash; uniform vec2 uSashY;
varying float vPaint;
varying vec3 vBind;
float inside(float d) { float aa = max(fwidth(d), 1e-5); return 1.0 - smoothstep(-aa, aa, d); }
vec3 paintBody(vec3 base, vec3 p, float mode) {
  if (mode < 0.5) return base;
  if (mode < 1.5) {
    if (p.z < 0.12) return base;
    float d = length(vec2(abs(p.x), p.y) - vec2(0.128, 0.44)) - 0.03;
    return mix(base, uBlush, uBlushK * inside(d));
  }
  float sashTop = uSashY.y;
  if (p.z > 0.07) {
    float vx = 0.1 * clamp((p.y - 0.263) / 0.08, 0.0, 1.0);
    float diag = 0.06 * clamp((0.263 - p.y) / (0.263 - sashTop), 0.0, 1.0);
    base = mix(base, uPanel, uPanelK * step(p.y, 0.263) * step(diag, p.x));
    float dV = p.y > 0.255 ? abs(abs(p.x) - vx) - 0.0125 : 1.0;
    float dD = p.y < 0.268 ? abs(p.x - diag) - 0.0125 : 1.0;
    base = mix(base, uEdge, uEdgeK * inside(min(dV, dD)));
    float dS = abs(abs(p.x) - 0.1115) - 0.0125;
    base = mix(base, uStrap, uStrapK * inside(dS) * step(sashTop, p.y));
  } else if (p.z < -0.13) {
    base = mix(base, uBack, uBackK * inside(0.325 - p.y));
    float dS = abs(abs(p.x) - 0.0625) - 0.0125;
    base = mix(base, uStrap, uStrapK * inside(dS) * step(sashTop, p.y));
  }
  float sash = inside(abs(p.y - 0.5 * (uSashY.x + uSashY.y)) - 0.5 * (uSashY.y - uSashY.x));
  return mix(base, uSash, sash);
}`;

// 身体材质：顶点色 + 按绑定坐标画的细节（腮红、交领、内袍片、胸前背带、后领）。
export function bodyMaterial(variant: Variant): MeshToonMaterial {
  const c = COLORS[variant];
  const p = DESIGN[variant].paint;
  const material = new MeshToonMaterial({ vertexColors: true, gradientMap: GRADIENT });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uBlush: { value: new Color(c.blush) }, uBlushK: { value: p.blushK },
      uEdge: { value: new Color(c.edge) }, uEdgeK: { value: p.edgeK },
      uPanel: { value: new Color(c.inner) }, uPanelK: { value: p.panelK },
      uStrap: { value: new Color(c.strap) }, uStrapK: { value: p.strapK },
      uBack: { value: new Color(c.inner) }, uBackK: { value: p.backK },
      uSash: { value: new Color(c.sash) }, uSashY: { value: new Vector2(PARTS.sashBind.y0, PARTS.sashBind.y1) },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float paint;\nvarying float vPaint;\nvarying vec3 vBind;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaint = paint;\nvBind = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${BODY_PAINT_GLSL}`)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = paintBody(diffuseColor.rgb, vBind, vPaint);');
  };
  material.customProgramCacheKey = () => 'kenney-body-paint-v2';
  return material;
}
export const ACCESSORY_MATERIAL = new MeshToonMaterial({ vertexColors: true, gradientMap: GRADIENT });

// ---------- body: recolour, paint flags and rigid collision boxes ----------

/** The triangles of one body part, gathered for its collision blocks (bind units of the original model). */
export interface BodyBox {
  kind: CollideKind;
  mesh: SkinnedMesh;
  bone: string;
  boneIndex: number;
  tris: Vector3[][];
  min: Vector3;
  max: Vector3;
}

function dominantBone(skinIndex: BufferAttribute, skinWeight: BufferAttribute, i: number): number {
  let best = 0;
  let weight = -1;
  for (let c = 0; c < 4; c++) {
    const w = skinWeight.getComponent(i, c);
    if (w > weight) {
      weight = w;
      best = skinIndex.getComponent(i, c);
    }
  }
  return best;
}

function keepTriangles(geometry: BufferGeometry, keep: number[]): BufferGeometry {
  const out = new BufferGeometry();
  for (const [name, attr] of Object.entries(geometry.attributes)) {
    const size = attr.itemSize;
    const source = attr.array as TypedArray;
    const array = new (source.constructor as new (length: number) => TypedArray)(keep.length * 3 * size);
    keep.forEach((tri, n) => array.set(source.subarray(tri * 3 * size, (tri + 1) * 3 * size), n * 3 * size));
    out.setAttribute(name, new BufferAttribute(array, size, attr.normalized));
  }
  return out;
}

export function prepareBody(mesh: SkinnedMesh, variant: Variant, boxes: Map<string, BodyBox>): BufferGeometry {
  const design = DESIGN[variant];
  const colors = COLORS[variant];
  const src = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  const pos = src.getAttribute('position') as BufferAttribute;
  const uv = src.getAttribute('uv') as BufferAttribute;
  const si = src.getAttribute('skinIndex') as BufferAttribute;
  const sw = src.getAttribute('skinWeight') as BufferAttribute;
  const bones = mesh.skeleton.bones;
  const keep: number[] = [];
  const tris: { part: BodyPart; bone: string; boneIndex: number; cx: number }[] = [];
  for (let tri = 0; tri < pos.count / 3; tri++) {
    const i = tri * 3;
    let cx = 0;
    let cy = 0;
    let u = 0;
    let v = 0;
    for (let k = 0; k < 3; k++) {
      cx += pos.getX(i + k) / 3;
      cy += pos.getY(i + k) / 3;
      u += uv.getX(i + k) / 3;
      v += uv.getY(i + k) / 3;
    }
    const boneIndex = dominantBone(si, sw, i);
    const bone = bones[boneIndex].name;
    const part = bodyPart(bone, `${Math.floor(u * 16)},${Math.floor(v * 4)}`, cx, cy);
    if (part === 'hair' && !design.keepHair) continue;
    keep.push(tri);
    tris.push({ part, bone, boneIndex, cx });
  }
  const geometry = keep.length === pos.count / 3 ? src : keepTriangles(src, keep);
  const gpos = geometry.getAttribute('position') as BufferAttribute;
  const color = new Float32Array(tris.length * 9);
  const paint = new Float32Array(tris.length * 3);
  const tmp = new Color();
  tris.forEach((t, n) => {
    tmp.set(colors[ROLE[t.part]]);
    for (let k = 0; k < 3; k++) color.set([tmp.r, tmp.g, tmp.b], n * 9 + k * 3);
    const mode = t.part === 'face' ? 1 : t.bone === 'torso' ? 2 : 0;
    paint.fill(mode, n * 3, n * 3 + 3);
    const kind = COLLIDE[t.part];
    if (!kind) return;
    const key = kind === 'torso' || kind === 'skull' || kind === 'hair' ? kind
      : kind === 'ear' ? `ear${t.cx > 0 ? 'L' : 'R'}` : `${kind}${side(t.bone)}`;
    const box = boxes.get(key) ?? { kind, mesh, bone: t.bone, boneIndex: t.boneIndex, tris: [],
      min: v3(Infinity, Infinity, Infinity), max: v3(-Infinity, -Infinity, -Infinity) };
    const tri: Vector3[] = [];
    for (let k = 0; k < 3; k++) {
      const p = v3().fromBufferAttribute(gpos, n * 3 + k);
      box.min.min(p);
      box.max.max(p);
      tri.push(p);
    }
    box.tris.push(tri);
    boxes.set(key, box);
  });
  geometry.setAttribute('color', new BufferAttribute(color, 3));
  geometry.setAttribute('paint', new BufferAttribute(paint, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

// ---------- accessory pieces (character units, design bind pose) ----------
// A piece is one rigid convex block: 8 corners (index = ix | iy<<1 | iz<<2), the bone carrying it, colours.

export type AccessoryBone = 'torso' | 'root' | 'hemF' | 'hemB';

export interface AccessorySpec {
  name: string;
  group: string;
  bone: AccessoryBone;
  corners: Vector3[];
  render: Vector3[];
  color: string;
  lining: string | null;
  inward: Vector3 | null;
}

interface PieceOptions { rot?: Vec3; chamfer?: number; lining?: string; inward?: Vector3 }

function boxPiece(name: string, group: string, bone: AccessoryBone, center: Vec3, size: Vec3, color: string, opts: PieceOptions = {}): AccessorySpec {
  const q = new Quaternion().setFromEuler(new Euler(...(opts.rot ?? [0, 0, 0])));
  const c = v3(...center);
  const corners: Vector3[] = [];
  for (let i = 0; i < 8; i++) {
    corners.push(v3((i & 1 ? 0.5 : -0.5) * size[0], (i & 2 ? 0.5 : -0.5) * size[1], (i & 4 ? 0.5 : -0.5) * size[2]).applyQuaternion(q).add(c));
  }
  let render = corners;
  const ch = opts.chamfer ?? 0;
  if (ch > 0 && Math.min(...size) > 3 * ch) {
    const [w, h, d] = size.map((s) => s / 2);
    render = [];
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
      render.push(v3(sx * w, sy * (h - ch), sz * (d - ch)), v3(sx * (w - ch), sy * h, sz * (d - ch)), v3(sx * (w - ch), sy * (h - ch), sz * d));
    }
    render = render.map((p) => p.applyQuaternion(q).add(c));
  }
  return { name, group, bone, corners, render, color, lining: opts.lining ?? null, inward: opts.inward ?? null };
}

function hexPiece(name: string, group: string, bone: AccessoryBone, corners: Vector3[], color: string, opts: PieceOptions = {}): AccessorySpec {
  return { name, group, bone, corners, render: corners, color, lining: opts.lining ?? null, inward: opts.inward ?? null };
}

/** Where the figure measured itself in the design bind pose (character units). */
export interface Measure {
  torso: Extent;
  skull: Extent;
  hair: Extent | null;
  top: number;
  bottom: number;
  torsoPivot: Vector3;
  neckY: number;
  headPivot: Vector3;
  chinY: number;
  pelvisZ: number;
  panelSplitX: number;
  headSweepZ: number;
  nodBackY: number;
}

export interface Extent { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }

export interface Sash { y0: number; y1: number; yc: number }

// 腰带画在躯干表面（见 BODY_PAINT_GLSL），这里只算它在角色单位里的高度。
export function sashInfo(m: Measure, torsoScale: number): Sash {
  const y = (b: number) => m.torsoPivot.y + (b - HIP) * torsoScale;
  const y0 = y(PARTS.sashBind.y0);
  const y1 = y(PARTS.sashBind.y1);
  return { y0, y1, yc: (y0 + y1) / 2 };
}

// 香客：带结打在后腰正中，两条短垂带垂在身后。玩家多半从背后看香客，这是背面的识别点。不能放在胸前：原生短腿走路
// 前摆时，大腿正面会扫到腰带高度；合十的手臂也会扫过胸前。
export function pilgrimKnot(m: Measure, c: Palette, sash: Sash): AccessorySpec[] {
  const [w, h, d] = PARTS.knot.size;
  const bottom = sash.yc - h / 2;
  const z = m.torso.z0 - PARTS.clearance - d / 2;
  const zt = m.torso.z0 - PARTS.clearance - 0.007;
  return [
    boxPiece('knot', 'knot', 'torso', [0, sash.yc, z], [w, h, d], c.sash, { chamfer: 0.006 }),
    boxPiece('tailA', 'tails', 'torso', [-0.014, bottom - 0.003 - 0.0275, zt], [0.024, 0.055, 0.014], c.sash, { chamfer: 0.004 }),
    boxPiece('tailB', 'tails', 'torso', [0.013, bottom - 0.003 - 0.021, zt], [0.021, 0.042, 0.014], c.sash, { chamfer: 0.004 }),
  ];
}

/** The monk's hem: front and back panels hinge on their outer top edge; the side panels are fixed to the pelvis. */
export interface Hem {
  zp: number;
  hingeY: number;
  yb: number;
  inner: (y: number) => number;
  half: (y: number) => number;
}

function hemGeometry(m: Measure): Hem {
  const H = PARTS.hem;
  const hingeY = m.torso.y0 - H.hingeDrop;
  const yb = H.bottomY;
  const k = (y: number) => (hingeY - y) / (hingeY - yb);
  return {
    zp: m.pelvisZ, hingeY, yb,
    inner: (y) => lerp(H.innerTop, H.innerBottom, k(y)),
    half: (y) => lerp(H.halfTop, H.halfBottom, k(y)),
  };
}

export function hemPieces(m: Measure, c: Palette): { pieces: AccessorySpec[]; geom: Hem } {
  const g = hemGeometry(m);
  const { zp, hingeY, yb, inner, half } = g;
  const thick = PARTS.hem.thick;
  const panel = (name: string, bone: AccessoryBone, sign: number, x0f: (y: number) => number, x1f: (y: number) => number, color: string) => {
    const corners: Vector3[] = [];
    for (let i = 0; i < 8; i++) {
      const y = i & 2 ? hingeY : yb;
      const z = zp + sign * inner(y) + sign * (i & 4 ? thick : 0);
      corners.push(v3(i & 1 ? x1f(y) : x0f(y), y, z));
    }
    // keep index bit 2 = increasing z for a valid box ordering
    if (sign < 0) for (let i = 0; i < 4; i++) [corners[i], corners[i + 4]] = [corners[i + 4], corners[i]];
    return hexPiece(name, `hem${name.slice(3, 4)}`, bone, corners, color, { lining: c.inner, inward: v3(0, 0, -sign) });
  };
  const split = m.panelSplitX;
  const out = [
    panel('hemFrontL', 'hemF', 1, (y) => -half(y), () => split, c.robe),
    panel('hemFrontR', 'hemF', 1, () => split, (y) => half(y), c.inner),
    panel('hemBack', 'hemB', -1, (y) => -half(y), (y) => half(y), c.robe),
  ];
  for (const s of [1, -1]) {
    const corners: Vector3[] = [];
    for (let i = 0; i < 8; i++) {
      const y = i & 2 ? hingeY : yb;
      const xi = half(y) - thick;
      const x = s > 0 ? (i & 1 ? half(y) : xi) : (i & 1 ? -xi : -half(y));
      const z = i & 4 ? zp + inner(y) - PARTS.clearance : zp - inner(y) + PARTS.clearance;
      corners.push(v3(x, y, z));
    }
    out.push(hexPiece(`hemSide${s > 0 ? 'L' : 'R'}`, `hemS${s > 0 ? 'L' : 'R'}`, 'root', corners, c.robe, { lining: c.inner, inward: v3(-s, 0, 0) }));
  }
  return { pieces: out, geom: g };
}

// 和尚：带结和两条长垂带贴在下摆前片外侧、紧挨腰带下沿，随前片打开。手臂、合十鞠躬时的手都会经过腰带前方，立体带结
// 放在躯干上必然被穿过。
export function monkKnot(c: Palette, hem: Hem): AccessorySpec[] {
  const { zp, hingeY, inner } = hem;
  const outer = (y: number) => zp + inner(y) + PARTS.hem.thick;
  const [w, h, d] = PARTS.knot.size;
  const x = PARTS.knot.x;
  const top = hingeY - PARTS.knotDrop;
  const bottom = top - h;
  const zBack = outer(bottom) + PARTS.clearance;
  const tail = (name: string, x0: number, x1: number, yBottom: number) => {
    const corners: Vector3[] = [];
    for (let i = 0; i < 8; i++) {
      const y = i & 2 ? bottom - 0.003 : yBottom;
      const zIn = outer(y) + PARTS.clearance;
      corners.push(v3(i & 1 ? x1 : x0, y, zIn + (i & 4 ? 0.014 : 0)));
    }
    return hexPiece(name, 'tails', 'hemF', corners, c.sash);
  };
  return [
    boxPiece('knot', 'knot', 'hemF', [x, (top + bottom) / 2, zBack + d / 2], [w, h, d], c.sash, { chamfer: 0.006 }),
    tail('tailLong', x - 0.026, x - 0.002, hem.yb + PARTS.tails.long),
    tail('tailShort', x + 0.003, x + 0.024, hem.yb + PARTS.tails.short),
  ];
}

export interface BambooBox { pieces: AccessorySpec[]; height: number }

export function boxPieces(m: Measure, c: MonkPalette, sash: Sash, hem: Hem): BambooBox {
  const B = PARTS.box;
  const front = hem.zp - hem.inner(hem.hingeY) - PARTS.hem.thick - PARTS.clearance;
  const bottom = hem.hingeY + B.aboveHinge; // 躯干前后晃 5° 时箱底也不碰下摆后片
  const top = Math.min(B.top, m.neckY - 0.0095);
  const height = top - bottom;
  const zc = front - B.depth / 2;
  const yc = (top + bottom) / 2;
  const back = zc - B.depth / 2;
  const out = [
    boxPiece('box', 'box', 'torso', [0, yc, zc], [B.width, height, B.depth], c.bamboo, { chamfer: 0.008 }),
    boxPiece('boxRim', 'box', 'torso', [0, top - 0.008, zc], [B.width + 0.008, 0.016, B.depth + 0.008], c.bambooDark, { chamfer: 0.004 }),
    boxPiece('boxCord', 'box', 'torso', [0, yc, zc], [B.width + 0.006, 0.02, B.depth + 0.006], c.cord),
    boxPiece('boxKnot', 'box', 'torso', [0, yc, back - 0.009], [0.03, 0.03, 0.012], c.cord, { chamfer: 0.004 }),
    boxPiece('tassel1', 'box', 'torso', [-0.012, yc - 0.039, back - 0.009], [0.022, 0.044, 0.014], c.cord, { rot: [0, 0, 0.12] }),
    boxPiece('tassel2', 'box', 'torso', [0.012, yc - 0.039, back - 0.009], [0.022, 0.044, 0.014], c.cord, { rot: [0, 0, -0.12] }),
  ];
  for (let x = -2; x <= 2; x++) {
    out.push(boxPiece(`slat${x}`, 'box', 'torso', [x * 0.038, yc, back - 0.002], [0.012, height * 0.8, 0.006], c.bambooDark));
  }
  // 三册书沿箱深排列，最前一本躲开头部转动扫过的范围。
  const firstFront = Math.min(front - 0.012, m.headSweepZ - PARTS.clearance);
  const books: [number, number, string][] = [[0.15, 0.0495, c.book1], [0.13, 0.042, c.pages], [0.14, 0.036, c.book2]];
  books.forEach(([w, out_, color], i) => {
    const zf = firstFront - i * 0.03;
    const yTop = top + out_;
    const yBot = bottom + 0.03;
    out.push(boxPiece(`book${i}`, 'box', 'torso', [i === 1 ? 0.012 : -0.01, (yTop + yBot) / 2, zf - 0.014], [w, yTop - yBot, 0.028], color, { chamfer: 0.004 }));
  });
  // 背后的两块背带垫：贴背，连到箱子，顶端低于后仰时后脑勺扫到的高度。
  const padTop = m.nodBackY - PARTS.clearance;
  const padBottom = sash.y1 + 0.003;
  const padFront = m.torso.z0 - PARTS.clearance;
  const padBack = front + PARTS.clearance + 0.003; // 箱绳比箱面凸出 0.003
  for (const s of [1, -1]) {
    out.push(boxPiece(`pad${s > 0 ? 'L' : 'R'}`, 'pads', 'torso', [s * 0.06, (padTop + padBottom) / 2, (padFront + padBack) / 2], [0.032, padTop - padBottom, padFront - padBack], c.strap, { chamfer: 0.004 }));
  }
  return { pieces: out, height };
}

// ---------- body blocks: frusta along each part's long axis ----------

interface Rect { u0: number; u1: number; w0: number; w1: number }
interface Frustum { lo: number; hi: number; a: Rect; b: Rect }

// 部件沿 axis 切成棱台：返回每段 { lo, hi, a: 截面矩形@lo, b: 截面矩形@hi }（矩形是另两轴的 [min,max]）。
// 合并掉的顶点所在截面，并进相邻两端的矩形，保证仍然包住。
function sliceFrusta(tris: Vector3[][], axis: Axis, sign: number, forced: number[]): { out: Frustum[]; u: Axis; w: Axis } {
  const [u, w]: [Axis, Axis] = axis === 'x' ? ['y', 'z'] : axis === 'y' ? ['x', 'z'] : ['x', 'y'];
  const val = (p: Vector3) => sign * p[axis];
  const all = [...new Set(tris.flat().map((p) => +val(p).toFixed(5)))].sort((a, b) => a - b);
  const lo = all[0];
  const hi = all[all.length - 1];
  const stations = [lo];
  for (const v of [...all, ...forced.filter((c) => c > lo && c < hi)].sort((a, b) => a - b)) {
    if (forced.includes(v) || v - stations[stations.length - 1] >= STATION_MERGE || v === hi) {
      if (v > stations[stations.length - 1]) stations.push(v);
    }
  }
  const section = (c: number): Rect => {
    const r = { u0: Infinity, u1: -Infinity, w0: Infinity, w1: -Infinity };
    const add = (p: Vector3) => {
      r.u0 = Math.min(r.u0, p[u]);
      r.u1 = Math.max(r.u1, p[u]);
      r.w0 = Math.min(r.w0, p[w]);
      r.w1 = Math.max(r.w1, p[w]);
    };
    for (const tri of tris) {
      for (let i = 0; i < 3; i++) {
        const a = tri[i];
        const b = tri[(i + 1) % 3];
        const da = val(a) - c;
        const db = val(b) - c;
        if (Math.abs(da) < 1e-6) add(a);
        else if (da * db < 0) add(a.clone().lerp(b, da / (da - db)));
      }
    }
    return r;
  };
  const grow = (r: Rect, q: Rect): Rect => ({ u0: Math.min(r.u0, q.u0), u1: Math.max(r.u1, q.u1), w0: Math.min(r.w0, q.w0), w1: Math.max(r.w1, q.w1) });
  const out: Frustum[] = [];
  for (let i = 0; i + 1 < stations.length; i++) {
    const [a0, b0] = [stations[i], stations[i + 1]];
    let a = section(a0);
    let b = section(b0);
    for (const v of all) {
      if (v > a0 && v < b0) {
        const r = section(v);
        a = grow(a, r);
        b = grow(b, r);
      }
    }
    if (a.u0 === Infinity || b.u0 === Infinity) continue;
    out.push({ lo: a0, hi: b0, a, b });
  }
  return { out, u, w };
}

// 棱台的 8 个角（索引 ix | iy<<1 | iz<<2，和 boxPiece 一样）
function frustumCorners(axis: Axis, sign: number, f: Frustum, u: Axis, w: Axis): Vector3[] {
  const corners: Vector3[] = [];
  for (let i = 0; i < 8; i++) {
    const bits: Record<Axis, number> = { x: i & 1, y: (i >> 1) & 1, z: (i >> 2) & 1 };
    const end = bits[axis] ? (sign > 0 ? f.b : f.a) : (sign > 0 ? f.a : f.b);
    const p = v3();
    p[axis] = sign * (bits[axis] ? (sign > 0 ? f.hi : f.lo) : (sign > 0 ? f.lo : f.hi));
    p[u] = bits[u] ? end.u1 : end.u0;
    p[w] = bits[w] ? end.w1 : end.w0;
    corners.push(p);
  }
  return corners;
}

/** One body collision block before it is hung on its bone: corners in the original model's bind units. */
export interface BodyBlock { name: string; key: string; box: BodyBox; corners: Vector3[] }

// 整块包围盒（量比例用）和切段后的检测块。切段的名字：腿在鞋带线以下叫 shoeBox，以上叫 pants（藏在躯干里的大腿细桩叫
// legStub）；手臂躯干侧面以内那段叫 armRoot（只和另一条手臂比）。
export function bodyBlocks(boxes: Map<string, BodyBox>): { whole: BodyBlock[]; sliced: BodyBlock[] } {
  const whole: BodyBlock[] = [];
  const sliced: BodyBlock[] = [];
  const cube = (min: Vector3, max: Vector3) => Array.from({ length: 8 }, (_, i) => v3(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z));
  for (const [key, box] of boxes) {
    const sideTag = key.endsWith('L') || key.endsWith('R') ? key.slice(-1) : '';
    whole.push({ name: key, key, box, corners: cube(box.min, box.max) });
    const spec = SLICES[box.kind];
    if (!spec) {
      sliced.push({ name: key, key, box, corners: cube(box.min, box.max) });
      continue;
    }
    const sign = spec.axis === 'x' && sideTag === 'R' ? -1 : 1;
    const { out: frusta, u, w } = sliceFrusta(box.tris, spec.axis, sign, spec.cuts);
    for (const f of frusta) {
      let name = key;
      if (box.kind === 'leg') name = `${f.hi <= SHOE_BOX_TOP + 1e-6 ? 'shoeBox' : f.lo >= HIP - 1e-6 ? 'legStub' : 'pants'}${sideTag}`;
      if (box.kind === 'upper' && f.hi <= ARM_ROOT_X + 1e-6) name = `armRoot${sideTag}`;
      sliced.push({ name, key, box, corners: frustumCorners(spec.axis, sign, f, u, w) });
    }
  }
  return { whole, sliced };
}

// ---------- separating-axis distance between two convex 8-corner blocks ----------

const FACES = [[0, 2, 6, 4], [1, 3, 7, 5], [0, 1, 5, 4], [2, 3, 7, 6], [0, 1, 3, 2], [4, 5, 7, 6]];
const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

export interface Axes { normals: Vector3[]; edges: Vector3[] }

export function axesOf(c: Vector3[]): Axes {
  const normals: Vector3[] = [];
  for (const f of FACES) {
    const n = new Vector3().subVectors(c[f[1]], c[f[0]]).cross(new Vector3().subVectors(c[f[3]], c[f[0]]));
    if (n.lengthSq() > 1e-14) normals.push(n.normalize());
  }
  const edges: Vector3[] = [];
  for (const [a, b] of EDGES) {
    const e = new Vector3().subVectors(c[b], c[a]);
    if (e.lengthSq() < 1e-14) continue;
    e.normalize();
    if (!edges.some((o) => Math.abs(o.dot(e)) > 0.9995)) edges.push(e);
  }
  return { normals, edges };
}

/** The largest gap along any separating axis: positive is apart, negative is overlap depth. */
export function separation(ca: Vector3[], cb: Vector3[], axA: Axes, axB: Axes): number {
  let best = -Infinity;
  const test = (n: Vector3) => {
    let a0 = Infinity;
    let a1 = -Infinity;
    let b0 = Infinity;
    let b1 = -Infinity;
    for (const p of ca) {
      const d = p.dot(n);
      if (d < a0) a0 = d;
      if (d > a1) a1 = d;
    }
    for (const p of cb) {
      const d = p.dot(n);
      if (d < b0) b0 = d;
      if (d > b1) b1 = d;
    }
    const s = Math.max(b0 - a1, a0 - b1);
    if (s > best) best = s;
  };
  for (const n of axA.normals) test(n);
  for (const n of axB.normals) test(n);
  const cr = new Vector3();
  for (const e of axA.edges) {
    for (const f of axB.edges) {
      cr.crossVectors(e, f);
      if (cr.lengthSq() < 1e-10) continue;
      test(cr.normalize());
    }
  }
  return best;
}
