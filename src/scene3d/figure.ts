// The pilgrim and the guide monk (FINAL-DESIGN.md): Kenney Mini Characters character-male-d with the design's bones,
// accessories and five acts — idle, walk, nod, gassho (合十鞠躬) and point (指路). Ported from the handoff's
// preview/figure-kenney.js with the same numbers; scripts/clip-check.mjs runs it in Node for the clip check.
// Use: new KenneyFigure(gltf, variant); add .root to the scene; call update(dt) every frame and setAct(act) to change.
import {
  Bone, Box3, BufferAttribute, Color, Float32BufferAttribute, Group, MathUtils, Matrix4, Quaternion, Skeleton, SkinnedMesh,
  Uint16BufferAttribute, Vector3, type AnimationClip, type BufferGeometry, type Interpolant, type KeyframeTrack, type Object3D,
} from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import {
  ACCESSORY_MATERIAL, BONES, COLORS, DESIGN, GAP, HIP, PARTS, axesOf, bodyBlocks, bodyMaterial, boxPieces, hemPieces,
  lerp, monkKnot, pilgrimKnot, prepareBody, sashInfo, separation, v3,
  type AccessoryBone, type AccessorySpec, type BodyBox, type BoneName, type Design, type Extent, type Hem, type Measure,
  type Sash, type Variant,
} from './figure-parts.ts';

export { BONES, DESIGN, PARTS, type Variant } from './figure-parts.ts';

export const ACTS = ['idle', 'walk', 'nod', 'gassho', 'point'] as const;
export type Act = (typeof ACTS)[number];
const ACT_CLIP: Record<Act, string> = { idle: 'idle', walk: 'walk', nod: 'emote-yes', gassho: 'idle', point: 'idle' };
const POINT_RISE = 0.6; // 指路抬手用时（秒）

/** A rigid block the clip check measures: corners in the carrying bone's local frame. */
export interface Piece {
  kind: 'body' | 'acc';
  name: string;
  group: string;
  boneObj: Object3D;
  local: Vector3[];
}

export interface Pose {
  q: Record<BoneName, Quaternion>;
  root: Vector3;
  bow: number;
  shoulder: number;
  drop: number;
  shoulderR: number;
  dropR: number;
}

export function makePose(): Pose {
  const q = {} as Record<BoneName, Quaternion>;
  for (const b of BONES) q[b] = new Quaternion();
  return { q, root: v3(), bow: 0, shoulder: 0, drop: 0, shoulderR: 0, dropR: 0 };
}

interface Sampler {
  duration: number;
  tracks: { node: BoneName; prop: 'quaternion' | 'position'; evaluate: (t: number) => ArrayLike<number> }[];
}

const isBone = (name: string): name is BoneName => (BONES as readonly string[]).includes(name);

function makeSampler(clip: AnimationClip): Sampler {
  const tracks: Sampler['tracks'] = [];
  for (const track of clip.tracks) {
    const dot = track.name.lastIndexOf('.');
    const node = track.name.slice(0, dot);
    const prop = track.name.slice(dot + 1);
    if (!isBone(node) || (prop !== 'quaternion' && prop !== 'position')) continue;
    // createInterpolant is set by the track's interpolation mode at run time; the type declarations leave it out.
    const interpolant = (track as KeyframeTrack & { createInterpolant(): Interpolant }).createInterpolant();
    tracks.push({ node, prop, evaluate: (t) => interpolant.evaluate(t) });
  }
  return { duration: clip.duration, tracks };
}

function samplePose(sampler: Sampler, t: number, out: Pose): Pose {
  for (const b of BONES) out.q[b].identity();
  out.root.set(0, 0, 0);
  const d = sampler.duration;
  const tt = d > 0 ? ((t % d) + d) % d : 0;
  for (const tr of sampler.tracks) {
    const v = tr.evaluate(tt);
    if (tr.prop === 'quaternion') out.q[tr.node].set(v[0], v[1], v[2], v[3]);
    else if (tr.node === 'root') out.root.set(v[0], v[1], v[2]);
  }
  return out;
}

const smooth = (x: number): number => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};
const IDENTITY = new Quaternion();
const AXIS_X = v3(1, 0, 0);
const AXIS_Y = v3(0, 1, 0);
const _q = new Quaternion();
const _base = new Quaternion();
const legAngle = (q: Quaternion): number => 2 * Math.atan2(q.x, q.w);
const mirror = (q: Quaternion): Quaternion => new Quaternion(q.x, -q.y, -q.z, q.w);

// 合十鞠躬 4 秒：0–0.8 收掌，0.8–1.2 合十，1.2–2.1 鞠躬，2.1–2.5 停，2.5–3.3 起身，3.3–4.0 还原。
export const GASSHO_PERIOD = 4;
export function gasshoCurve(t: number): { arms: number; bow: number } {
  const arms = t < 0.8 ? smooth(t / 0.8) : t < 3.3 ? 1 : 1 - smooth((t - 3.3) / 0.7);
  const bow = t < 1.2 ? 0 : t < 2.1 ? smooth((t - 1.2) / 0.9) : t < 2.5 ? 1 : t < 3.3 ? 1 - smooth((t - 2.5) / 0.8) : 0;
  return { arms, bow };
}

type Pair = { L: Quaternion; R: Quaternion };

export class KenneyFigure {
  readonly variant: Variant;
  readonly design: Design;
  readonly root = new Group();
  readonly bones: Record<BoneName, Object3D>;
  /** Character height in character units, and the scale that makes it the design's stage height. */
  H = 0;
  stageScale = 1;
  m!: Measure;
  sash!: Sash;
  hem: Hem | null = null;
  boxHeight = 0;
  accTriangles = 0;
  gasshoSolve: Record<string, number> = {};
  /** Every block the clip check measures: sliced body parts, then accessories. */
  pieces: Piece[] = [];
  /** Whole-part boxes, for measuring proportions. */
  partPieces: Piece[] = [];
  act: Act = 'idle';
  readonly pose = makePose();

  private readonly char: Object3D;
  private readonly bindPos = {} as Record<BoneName, Vector3>;
  private readonly scales: Record<BoneName, Vector3>;
  private readonly lift: number;
  private readonly hinges = { hemF: new Bone(), hemB: new Bone() };
  private readonly samplers: Record<string, Sampler> = {};
  private shoePieces: Piece[] = [];
  private readonly shoe = Array.from({ length: 8 }, () => v3());
  private readonly rootInv = new Matrix4();
  private readonly scratch = new Matrix4();
  private readonly poseA = makePose();
  private readonly poseB = makePose();
  private shoulderShift = 0;
  private shoulderDrop = 0;
  private gassho!: Pair;
  private mid!: Pair;
  private armRest!: Pair;
  private armRaise!: Pair;
  private pointR!: Quaternion;
  private t = 0;
  private clipT = 0;
  private prev: { act: Act; t: number; clipT: number } | null = null;
  private fade = 0;
  private exiting = false;
  private pending: Act | null = null;
  private exitUntil = 0;

  constructor(gltf: GLTF, variant: Variant) {
    this.variant = variant;
    this.design = DESIGN[variant];
    this.root.name = `figure-${variant}`;
    const model = cloneSkinned(gltf.scene);
    this.root.add(model);
    const find = (name: string): Object3D => {
      const found = model.getObjectByName(name);
      if (!found) throw new Error(`the model has no ${name}`);
      return found;
    };
    this.char = find('character-male-d');
    this.bones = {} as Record<BoneName, Object3D>;
    for (const name of BONES) {
      this.bones[name] = find(name);
      this.bindPos[name] = this.bones[name].position.clone();
    }
    const d = this.design;
    this.scales = {
      root: v3(1, 1, 1), torso: v3(d.torso, d.torso, d.torso), head: v3(d.head, d.head, d.head),
      'arm-left': v3(...d.arm), 'arm-right': v3(...d.arm), 'leg-left': v3(...d.leg), 'leg-right': v3(...d.leg),
    };
    this.lift = HIP * (d.leg[1] - 1);

    // body meshes: recolour, paint flags, collision boxes
    const meshes: SkinnedMesh[] = [];
    model.traverse((o) => { if (o instanceof SkinnedMesh) meshes.push(o); });
    const boxes = new Map<string, BodyBox>();
    const material = bodyMaterial(variant);
    for (const mesh of meshes) {
      mesh.geometry = prepareBody(mesh, variant, boxes);
      mesh.material = material;
      mesh.frustumCulled = false;
    }
    for (const clip of gltf.animations) this.samplers[clip.name] = makeSampler(clip);

    // design bind pose, then measure in character units
    this.hinges.hemF.name = 'hemF';
    this.hinges.hemB.name = 'hemB';
    this.applyBind();
    this.makeBodyPieces(boxes);
    this.measure();
    this.buildAccessories();
    this.solvePoses();
    this.stageScale = d.height / this.H;
    this.root.scale.setScalar(this.stageScale);
    this.reset('idle');
  }

  private applyBind(): void {
    for (const name of BONES) {
      const b = this.bones[name];
      b.position.copy(this.bindPos[name]);
      b.quaternion.identity();
      b.scale.copy(this.scales[name]);
    }
    this.char.position.y = this.lift;
    this.hinges.hemF.rotation.set(0, 0, 0);
    this.hinges.hemB.rotation.set(0, 0, 0);
    this.root.updateMatrixWorld(true);
  }

  /** Character-space matrix of a bone right now (the root group's own transform removed). */
  charMatrix(bone: Object3D, out: Matrix4): Matrix4 {
    this.rootInv.copy(this.root.matrixWorld).invert();
    return out.multiplyMatrices(this.rootInv, bone.matrixWorld);
  }

  private makeBodyPieces(boxes: Map<string, BodyBox>): void {
    const { whole, sliced } = bodyBlocks(boxes);
    const toPiece = ({ name, key, box, corners }: { name: string; key: string; box: BodyBox; corners: Vector3[] }): Piece => {
      const local = new Matrix4().multiplyMatrices(box.mesh.skeleton.boneInverses[box.boneIndex], box.mesh.bindMatrix);
      const bone = box.bone as BoneName;
      return { kind: 'body', name, group: `body:${key}`, boneObj: this.bones[bone], local: corners.map((p) => p.clone().applyMatrix4(local)) };
    };
    this.partPieces = whole.map(toPiece);
    this.pieces = sliced.map(toPiece);
    this.shoePieces = this.pieces.filter((p) => p.name.startsWith('shoeBox'));
  }

  /** Corners of a piece in character space for the current pose. */
  pieceCorners(piece: Piece, out: Vector3[]): Vector3[] {
    const M = this.charMatrix(piece.boneObj, this.scratch);
    for (let i = 0; i < 8; i++) out[i].copy(piece.local[i]).applyMatrix4(M);
    return out;
  }

  private measure(): void {
    const tmp = Array.from({ length: 8 }, () => v3());
    const boxOf = (name: string): Extent => {
      const piece = this.partPieces.find((p) => p.name === name);
      if (!piece) throw new Error(`no body part ${name}`);
      const b = new Box3().setFromPoints(this.pieceCorners(piece, tmp));
      return { x0: b.min.x, x1: b.max.x, y0: b.min.y, y1: b.max.y, z0: b.min.z, z1: b.max.z };
    };
    const pivot = (bone: BoneName) => v3().setFromMatrixPosition(this.charMatrix(this.bones[bone], new Matrix4()));
    const torso = boxOf('torso');
    const skull = boxOf('skull');
    const hair = this.design.keepHair ? boxOf('hair') : null;
    const top = hair ? Math.max(hair.y1, skull.y1) : skull.y1;
    const bottom = Math.min(boxOf('legL').y0, boxOf('legR').y0);
    this.H = top - bottom;
    const headPivot = pivot('head');
    const back = skull.z0 - headPivot.z;
    const half = (skull.x1 - skull.x0) / 2;
    const yaw = MathUtils.degToRad(13); // 头相对躯干最多转 12°（指路），留 1° 余量
    this.m = {
      torso, skull, hair, top, bottom, torsoPivot: pivot('torso'),
      neckY: headPivot.y, headPivot, chinY: headPivot.y,
      pelvisZ: this.bindPos['leg-left'].z,
      panelSplitX: 0.06 * this.design.torso,
      // head yaw in walk sweeps the back corners of the head to this z
      headSweepZ: headPivot.z + back * Math.cos(yaw) - half * Math.sin(yaw),
      // emote-yes tilts the head back 15°: the back-bottom edge of the head drops to this height
      nodBackY: headPivot.y + back * Math.sin(MathUtils.degToRad(15)),
    };
  }

  private buildAccessories(): void {
    const m = this.m;
    const specs: AccessorySpec[] = [];
    this.sash = sashInfo(m, this.design.torso);
    if (this.variant === 'monk') {
      const c = COLORS.monk;
      const hem = hemPieces(m, c);
      this.hem = hem.geom;
      specs.push(...hem.pieces, ...monkKnot(c, hem.geom));
      const box = boxPieces(m, c, this.sash, hem.geom);
      this.boxHeight = box.height;
      specs.push(...box.pieces);
    } else {
      specs.push(...pilgrimKnot(m, COLORS.pilgrim, this.sash));
    }

    // hinge bones at the outer top edge of each hem panel, carried by the pelvis (root bone)
    const rootBone = this.bones.root;
    if (this.hem) {
      const g = this.hem;
      const thick = PARTS.hem.thick;
      const inv = this.charMatrix(rootBone, new Matrix4()).invert();
      this.hinges.hemF.position.copy(v3(0, g.hingeY, g.zp + g.inner(g.hingeY) + thick).applyMatrix4(inv));
      this.hinges.hemB.position.copy(v3(0, g.hingeY, g.zp - g.inner(g.hingeY) - thick).applyMatrix4(inv));
      rootBone.add(this.hinges.hemF, this.hinges.hemB);
      this.root.updateMatrixWorld(true);
    }
    const boneObj = (name: AccessoryBone): Object3D => (name === 'hemF' || name === 'hemB' ? this.hinges[name] : this.bones[name]);
    const used = [...new Set(specs.map((p) => p.bone))];

    // render geometry: convex hull of each piece, lining colour on faces pointing inward
    const geometries: BufferGeometry[] = [];
    const normal = v3();
    const outerC = new Color();
    const liningC = new Color();
    for (const spec of specs) {
      const geometry = new ConvexGeometry(spec.render);
      const n = geometry.getAttribute('normal') as BufferAttribute;
      const count = geometry.getAttribute('position').count;
      const color = new Float32Array(count * 3);
      outerC.set(spec.color);
      liningC.set(spec.lining ?? spec.color);
      for (let i = 0; i < count; i += 3) {
        normal.fromBufferAttribute(n, i);
        const col = spec.inward && normal.dot(spec.inward) > 0.5 ? liningC : outerC;
        for (let k = 0; k < 3; k++) color.set([col.r, col.g, col.b], (i + k) * 3);
      }
      geometry.setAttribute('color', new BufferAttribute(color, 3));
      const bi = used.indexOf(spec.bone);
      const si = new Uint16Array(count * 4);
      const sw = new Float32Array(count * 4);
      for (let i = 0; i < count; i++) {
        si[i * 4] = bi;
        sw[i * 4] = 1;
      }
      geometry.setAttribute('skinIndex', new Uint16BufferAttribute(si, 4));
      geometry.setAttribute('skinWeight', new Float32BufferAttribute(sw, 4));
      geometries.push(geometry);
      // collision corners in the carrying bone's local frame
      const carrier = boneObj(spec.bone);
      const inv = this.charMatrix(carrier, new Matrix4()).invert();
      this.pieces.push({ kind: 'acc', name: spec.name, group: spec.group, boneObj: carrier, local: spec.corners.map((p) => p.clone().applyMatrix4(inv)) });
    }
    const merged = mergeGeometries(geometries);
    if (!merged) throw new Error('the accessories could not be merged');
    this.accTriangles = merged.getAttribute('position').count / 3;
    const mesh = new SkinnedMesh(merged, ACCESSORY_MATERIAL);
    mesh.name = 'accessories';
    mesh.frustumCulled = false;
    this.root.add(mesh);
    this.root.updateMatrixWorld(true);
    mesh.bind(new Skeleton(used.map((name) => boneObj(name) as Bone)), mesh.matrixWorld);
  }

  // ---- arm poses solved once from the real hand geometry ----

  /** The hand blocks in character units with the arm turned to q and the shoulder moved forward and down. */
  private handCorners(q: Quaternion, which: 'L' | 'R', shift: number, drop: number): Vector3[][] {
    const name = which === 'L' ? 'arm-left' : 'arm-right';
    const bone = this.bones[name];
    const keepQ = bone.quaternion.clone();
    bone.quaternion.copy(q);
    bone.position.copy(this.bindPos[name]);
    bone.position.z += shift;
    bone.position.y -= drop;
    this.root.updateMatrixWorld(true);
    const out = this.pieces.filter((p) => p.name === `hand${which}`).map((p) => this.pieceCorners(p, Array.from({ length: 8 }, () => v3())));
    bone.quaternion.copy(keepQ);
    bone.position.copy(this.bindPos[name]);
    this.root.updateMatrixWorld(true);
    return out;
  }

  // 左臂指向的水平角（yaw）和俯仰角（pitch）求解：二分 yaw 让两手间距正好是 GAP，二分 pitch 让手顶正好在 topY，交替几轮。
  private solveMeeting(topY: number, shift: number, drop: number): Quaternion {
    const q = new Quaternion();
    const dir = (yaw: number, pitch: number) => v3(Math.cos(pitch) * Math.cos(yaw), Math.sin(pitch), Math.cos(pitch) * Math.sin(yaw));
    let yaw = Math.PI / 2;
    let pitch = 0;
    const evalAt = () => {
      q.setFromUnitVectors(AXIS_X, dir(yaw, pitch));
      const left = this.handCorners(q, 'L', shift, drop);
      const right = left.map((c) => c.map((p) => v3(-p.x, p.y, p.z))); // right hand = mirror image
      let gap = Infinity;
      for (const a of left) for (const b of right) gap = Math.min(gap, separation(a, b, axesOf(a), axesOf(b)));
      const all = left.flat();
      return { gap, maxY: Math.max(...all.map((p) => p.y)), lowZ: Math.min(...all.map((p) => p.z)) };
    };
    const bisect = (set: (v: number) => void, lo: number, hi: number, tooHigh: (r: ReturnType<typeof evalAt>) => boolean) => {
      for (let i = 0; i < 50; i++) {
        const mid = (lo + hi) / 2;
        set(mid);
        if (tooHigh(evalAt())) hi = mid;
        else lo = mid;
      }
      set((lo + hi) / 2);
    };
    const deg = MathUtils.degToRad;
    for (let round = 0; round < 8; round++) {
      bisect((v) => { yaw = v; }, deg(30), deg(170), (r) => r.gap < GAP); // larger yaw turns the hand inward
      bisect((v) => { pitch = v; }, deg(-70), deg(45), (r) => r.maxY > topY);
    }
    bisect((v) => { yaw = v; }, deg(30), deg(170), (r) => r.gap < GAP);
    this.gasshoSolve = { ...evalAt(), yaw: MathUtils.radToDeg(yaw), pitch: MathUtils.radToDeg(pitch) };
    return q.clone();
  }

  private solvePoses(): void {
    // 合十：双手合在胸前，手顶低于下巴 belowChin；手背要在躯干和下摆前片之前。整臂是一根直骨，手腕一端最多只能伸到
    // 肩前一臂远；原模型肩顶比下巴底高，手臂水平前伸时肩头会顶进下巴，所以抬手时整条手臂前移 shoulder、下沉 drop。
    const G = this.design.gassho;
    this.shoulderShift = G.shoulder / this.design.torso;
    this.shoulderDrop = G.drop / this.design.torso;
    const gL = this.solveMeeting(this.m.chinY - G.belowChin, this.shoulderShift, this.shoulderDrop);
    this.gassho = { L: gL, R: mirror(gL) };
    // 手臂抬起时先经过「向前略向下」的中间姿势，免得从垂臂直接插值时扫进身体或头下面
    const midL = new Quaternion().setFromUnitVectors(AXIS_X, v3(...PARTS.mid).normalize());
    this.mid = { L: midL, R: mirror(midL) };
    const restL = new Quaternion().setFromAxisAngle(v3(0, 0, 1), MathUtils.degToRad(-37.5 + this.design.armRaise));
    this.armRest = { L: restL, R: mirror(restL) };
    const raiseL = new Quaternion().setFromAxisAngle(v3(0, 0, 1), MathUtils.degToRad(this.design.armRaise));
    this.armRaise = { L: raiseL, R: mirror(raiseL) };
    this.pointR = new Quaternion().setFromUnitVectors(v3(-1, 0, 0), v3(...PARTS.point).normalize());
  }

  /** From base through the middle pose to target as w goes from 0 to 1. */
  private viaMid(out: Quaternion, base: Quaternion, mid: Quaternion, target: Quaternion, w: number): Quaternion {
    if (w <= 0) return out.copy(base);
    if (w < 0.5) return out.slerpQuaternions(base, mid, smooth(w / 0.5));
    return out.slerpQuaternions(mid, target, smooth((w - 0.5) / 0.5));
  }

  // ---- poses ----

  /** t: the act's own time (the gassho curve, the pointing arm); clipT: the underlying clip's time, so a switch never jumps. */
  poseAt(act: Act, t: number, out: Pose, clipT = t): Pose {
    samplePose(this.samplers[ACT_CLIP[act]], clipT, out);
    out.bow = 0;
    const d = this.design;
    const arms = (fn: (q: Quaternion, which: 'L' | 'R') => void) => {
      fn(out.q['arm-left'], 'L');
      fn(out.q['arm-right'], 'R');
    };
    if (d.armRaise) arms((q, s) => q.premultiply(this.armRaise[s]));
    if (d.legSwing !== 1) {
      out.q['leg-left'].slerpQuaternions(IDENTITY, out.q['leg-left'], d.legSwing);
      out.q['leg-right'].slerpQuaternions(IDENTITY, out.q['leg-right'], d.legSwing);
    }
    if (act === 'nod' && d.nodScale !== 1) out.q.head.slerpQuaternions(IDENTITY, out.q.head, d.nodScale);
    if (act === 'nod' && d.nodArms !== 1) arms((q, s) => q.slerpQuaternions(this.armRest[s], q, d.nodArms));
    if (act === 'walk') {
      if (d.twist !== 1) out.q.torso.slerpQuaternions(IDENTITY, out.q.torso, d.twist);
      if (d.armSwing !== 1) arms((q, s) => q.slerpQuaternions(this.armRest[s], q, d.armSwing));
    }
    out.shoulder = 0;
    out.drop = 0;
    out.shoulderR = 0;
    out.dropR = 0;
    if (act === 'gassho') {
      const { arms: raise, bow } = gasshoCurve(t % GASSHO_PERIOD);
      out.shoulder = this.shoulderShift * smooth(raise);
      out.drop = this.shoulderDrop * smooth(Math.min(1, 2 * raise)); // 到中间姿势时肩已沉好，免得肩头扫过下巴
      out.q.torso.slerpQuaternions(out.q.torso, IDENTITY, smooth(raise)); // 手举着时淡掉原片待机里上身的前后晃
      arms((q, s) => this.viaMid(q, _base.copy(q), this.mid[s], this.gassho[s], raise));
      out.bow = MathUtils.degToRad(d.bow.torso) * bow;
      out.q.torso.multiply(_q.setFromAxisAngle(AXIS_X, out.bow));
      out.q.head.multiply(_q.setFromAxisAngle(AXIS_X, MathUtils.degToRad(d.bow.head) * bow));
    }
    if (act === 'point') {
      const w = Math.min(1, Math.max(0, t) / POINT_RISE);
      this.viaMid(out.q['arm-right'], _base.copy(out.q['arm-right']), this.mid.R, this.pointR, w);
      const k = smooth(w);
      const early = smooth(Math.min(1, 2 * w)); // 沉肩、停晃在前半程做完：放手时也要到垂臂附近才恢复
      out.q.torso.slerpQuaternions(out.q.torso, IDENTITY, early);
      out.shoulderR = (PARTS.pointShoulder / d.torso) * k;
      out.dropR = (PARTS.pointDrop / d.torso) * early;
      out.q.torso.multiply(_q.setFromAxisAngle(AXIS_Y, MathUtils.degToRad(PARTS.pointTurn.torso) * k));
      out.q.head.multiply(_q.setFromAxisAngle(AXIS_Y, MathUtils.degToRad(PARTS.pointTurn.head) * k));
    }
    return out;
  }

  private blendPose(a: Pose, b: Pose, w: number, out: Pose): Pose {
    for (const name of BONES) out.q[name].slerpQuaternions(a.q[name], b.q[name], w);
    out.root.lerpVectors(a.root, b.root, w);
    out.bow = lerp(a.bow, b.bow, w);
    out.shoulder = lerp(a.shoulder, b.shoulder, w);
    out.drop = lerp(a.drop, b.drop, w);
    out.shoulderR = lerp(a.shoulderR, b.shoulderR, w);
    out.dropR = lerp(a.dropR, b.dropR, w);
    return out;
  }

  applyPose(pose: Pose): void {
    for (const name of BONES) {
      const bone = this.bones[name];
      bone.quaternion.copy(pose.q[name]);
      bone.position.copy(this.bindPos[name]);
      bone.scale.copy(this.scales[name]);
    }
    this.bones.root.position.copy(pose.root);
    this.bones['arm-left'].position.z += pose.shoulder;
    this.bones['arm-left'].position.y -= pose.drop;
    this.bones['arm-right'].position.z += pose.shoulder + pose.shoulderR;
    this.bones['arm-right'].position.y -= pose.drop + pose.dropR;
    if (this.hem) {
      const aL = legAngle(pose.q['leg-left']);
      const aR = legAngle(pose.q['leg-right']);
      const fwd = Math.max(0, -aL, -aR);
      const back = Math.max(0, aL, aR);
      // 前片随腿向前打开；鞠躬时前片跟上身一起前倾，免得合十的手臂压到前片上
      this.hinges.hemF.rotation.set(-PARTS.hem.openFront * fwd - pose.bow, 0, 0);
      this.hinges.hemB.rotation.set(PARTS.hem.openBack * back, 0, 0);
    }
    // 防入地：鞋底最低点低于地面时，把整个人抬回地面
    this.char.position.y = this.lift;
    this.root.updateMatrixWorld(true);
    let low = Infinity;
    for (const p of this.shoePieces) for (const c of this.pieceCorners(p, this.shoe)) low = Math.min(low, c.y);
    if (low < 0) {
      this.char.position.y = this.lift - low;
      this.root.updateMatrixWorld(true);
    }
  }

  reset(act: Act): void {
    this.act = act;
    this.t = 0;
    this.clipT = 0;
    this.prev = null;
    this.fade = 0;
    this.exiting = false;
    this.pending = null;
    this.applyPose(this.poseAt(act, 0, this.pose));
  }

  /** Changes act. With the arms raised (gassho, point) the arms first go down the way they came, then the new act fades in. */
  setAct(act: Act): void {
    if (this.exiting) {
      this.pending = act;
      return;
    }
    if (act === this.act) return;
    if (this.act === 'gassho' || this.act === 'point') {
      this.pending = act;
      this.beginExit();
      return;
    }
    this.startCrossfade(act);
  }

  private startCrossfade(act: Act): void {
    this.prev = { act: this.act, t: this.t, clipT: this.clipT };
    this.act = act;
    this.t = 0;
    this.clipT = 0;
    this.fade = 0;
  }

  private beginExit(): void {
    this.exiting = true;
    if (this.act === 'point') {
      this.t = Math.min(this.t, POINT_RISE); // 倒着播抬手
      return;
    }
    const base = Math.floor(this.t / GASSHO_PERIOD) * GASSHO_PERIOD;
    const tt = this.t - base;
    if (tt < 0.8) this.t = base + 3.3 + 0.7 * (1 - tt / 0.8); // 收掌途中：跳到放手段里同样的手位
    else if (tt < 1.2) this.t = base + 3.3; // 合十停住时：直接从放手开始
    else if (tt < 3.3) {
      this.prev = { act: 'gassho', t: this.t, clipT: this.clipT }; // 鞠躬途中：先淡回直身合十（手位不变）
      this.fade = 0;
      this.t = base + 3.3;
    }
    this.exitUntil = base + GASSHO_PERIOD;
  }

  update(dt: number): void {
    this.t += this.exiting && this.act === 'point' ? -dt : dt;
    this.clipT += dt;
    if (this.exiting) {
      const done = this.act === 'gassho' ? this.t >= this.exitUntil : this.t <= 0;
      if (done) {
        this.t = this.act === 'gassho' ? this.exitUntil : 0;
        const next = this.pending;
        this.exiting = false;
        this.pending = null;
        if (next && next !== this.act) this.startCrossfade(next);
      }
    }
    let pose = this.poseAt(this.act, this.t, this.poseB, this.clipT);
    if (this.prev) {
      this.prev.t += dt;
      this.prev.clipT += dt;
      this.fade += dt;
      const w = smooth(this.fade / 0.2);
      if (w >= 1) this.prev = null;
      else pose = this.blendPose(this.poseAt(this.prev.act, this.prev.t, this.poseA, this.prev.clipT), pose, w, this.pose);
    }
    this.applyPose(pose);
  }

  /** Still lowering the arms or fading between acts. */
  busy(): boolean {
    return this.exiting || this.prev !== null;
  }

  clipDuration(act: Act): number {
    if (act === 'gassho') return GASSHO_PERIOD;
    if (act === 'point') return 1.2;
    return this.samplers[ACT_CLIP[act]].duration;
  }
}
