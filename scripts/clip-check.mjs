// Clip check for the pilgrim and the guide monk (kenney-monk-handoff/FINAL-DESIGN.md §3), run in CI: both figures go
// through each of the five acts for a full cycle and every act-to-act switch pressed at four phases of the source act,
// at 60 frames a second. Every pair of rigid blocks that may not touch must stay apart (≥ 0.002 character units; hem
// against legs ≥ 0.004), the soles must not sink below the ground (≥ -0.002) and gassho must hold the palms within
// 0.006. Exits 1 on any failure. Node runs src/scene3d/figure.ts directly by stripping its types.
// Usage: node scripts/clip-check.mjs [--only pilgrim|monk] [--top N]
import { readFileSync } from 'node:fs';
import { Box3, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { ACTS, KenneyFigure } from '../src/scene3d/figure.ts';
import { PARTS, SHOE_LINE, axesOf, separation } from '../src/scene3d/figure-parts.ts';

const MODEL = new URL('../src/scene3d/assets/kenney-character-male-d.glb', import.meta.url);
const FPS = 60;
const TEST_MIN = 0.002;
const flags = process.argv.slice(2);
const only = flags.includes('--only') ? flags[flags.indexOf('--only') + 1] : null;
const top = Number(flags[flags.indexOf('--top') + 1]) || 8;

const isLeg = (n) => /^(shoeBox|pants)/.test(n);
const isHand = (n) => /^hand/.test(n);
const isArm = (n) => /^(armRoot|upper|cuff|hand)/.test(n);

// Body against body: the arms against each other, an arm against the head and the legs, the legs against each other.
// The arm root sits inside the torso and the big head by design, so it is only compared with the other arm; the rest of
// the arm is not compared with the torso either (its root is set into the torso's sides), only the hand is.
function bodyPair(a, b) {
  if (isArm(a) && isArm(b)) return a.slice(-1) !== b.slice(-1);
  if (isArm(a) || isArm(b)) {
    const [arm, other] = isArm(a) ? [a, b] : [b, a];
    if (/^armRoot/.test(arm)) return false;
    return /^(skull|ear|hair|shoeBox|pants)/.test(other) || (isHand(arm) && other === 'torso');
  }
  if (isLeg(a) && isLeg(b)) return a.slice(-1) !== b.slice(-1);
  return false;
}

function rule(a, b) {
  if (a.group === b.group) return null;
  if (a.kind === 'body' && b.kind === 'body') {
    if (!bodyPair(a.name, b.name)) return null;
    return { min: isHand(a.name) && isHand(b.name) ? 0 : TEST_MIN };
  }
  const acc = a.kind === 'acc' ? a : b;
  const other = acc === a ? b : a;
  if (other.kind === 'body' && acc.group.startsWith('hem') && isLeg(other.name)) return { min: 0.004 };
  return { min: TEST_MIN };
}

function clipCheck(fig) {
  const pieces = fig.pieces;
  const pairs = [];
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      const r = rule(pieces[i], pieces[j]);
      if (r) pairs.push({ a: i, b: j, min: r.min, worst: Infinity, where: '' });
    }
  }
  const corners = pieces.map(() => Array.from({ length: 8 }, () => new Vector3()));
  const boxes = pieces.map(() => new Box3());
  const hands = new Set(pairs.filter((p) => isHand(pieces[p.a].name) && isHand(pieces[p.b].name)));
  const ground = { worst: Infinity, where: '' };
  const gasshoHold = { worst: -Infinity, where: '' };
  let frames = 0;
  const check = (label, t) => {
    frames++;
    pieces.forEach((p, i) => boxes[i].setFromPoints(fig.pieceCorners(p, corners[i])));
    const axes = new Map();
    const axesFor = (i) => {
      if (!axes.has(i)) axes.set(i, axesOf(corners[i]));
      return axes.get(i);
    };
    let handGap = Infinity;
    for (const pr of pairs) {
      const A = boxes[pr.a];
      const B = boxes[pr.b];
      const gap = Math.max(A.min.x - B.max.x, B.min.x - A.max.x, A.min.y - B.max.y, B.min.y - A.max.y, A.min.z - B.max.z, B.min.z - A.max.z);
      if (gap > 0.03) {
        if (hands.has(pr)) handGap = Math.min(handGap, gap);
        continue;
      }
      const s = separation(corners[pr.a], corners[pr.b], axesFor(pr.a), axesFor(pr.b));
      if (s < pr.worst) {
        pr.worst = s;
        pr.where = `${label} t=${t.toFixed(3)}`;
      }
      if (hands.has(pr)) handGap = Math.min(handGap, s);
    }
    if (label === 'gassho' && t >= 0.8 && t <= 3.3 && handGap > gasshoHold.worst) {
      gasshoHold.worst = handGap;
      gasshoHold.where = `${label} t=${t.toFixed(3)}`;
    }
    pieces.forEach((p, i) => {
      if (/^shoeBox/.test(p.name) && boxes[i].min.y < ground.worst) {
        ground.worst = boxes[i].min.y;
        ground.where = `${label} t=${t.toFixed(3)}`;
      }
    });
  };
  for (const act of ACTS) {
    const n = Math.round(fig.clipDuration(act) * FPS);
    for (let f = 0; f <= n; f++) {
      fig.applyPose(fig.poseAt(act, f / FPS, fig.pose));
      check(act, f / FPS);
    }
  }
  // The real switching logic (setAct + update): press the new act at four phases of the source act, check every frame
  // until the switch is done.
  const dt = 1 / FPS;
  for (const from of ACTS) {
    for (const to of ACTS) {
      if (from === to) continue;
      for (const phase of [0, 0.25, 0.5, 0.75]) {
        fig.reset(from);
        const steps = Math.round(phase * fig.clipDuration(from) * FPS);
        for (let k = 0; k < steps; k++) fig.update(dt);
        fig.setAct(to);
        for (let k = 0; k < 6 * FPS; k++) {
          fig.update(dt);
          check(`${from}→${to}@${phase}`, k * dt);
          if (fig.act === to && !fig.busy() && k > 12) break;
        }
      }
    }
  }
  fig.reset('idle');
  // Segments of one part (the head's slices, say) collapse into one row: the worst of them.
  const byName = new Map();
  for (const p of pairs) {
    if (p.worst === Infinity) continue;
    const key = `${pieces[p.a].name}|${pieces[p.b].name}`;
    const row = byName.get(key);
    if (!row || p.worst - p.min < row.worst - row.min) {
      byName.set(key, { a: pieces[p.a].name, b: pieces[p.b].name, worst: p.worst, min: p.min, where: p.where, pass: p.worst >= p.min - 1e-6 });
    }
  }
  const rows = [...byName.values()].sort((x, y) => (x.worst - x.min) - (y.worst - y.min));
  const failures = rows.filter((r) => !r.pass);
  const groundPass = ground.worst >= -0.002;
  const holdPass = gasshoHold.worst <= 0.006 + 1e-6;
  return { frames, pairsTested: pairs.length, rows, failures, ground, groundPass, gasshoHold, holdPass,
    pass: failures.length === 0 && groundPass && holdPass };
}

// Proportions in the design bind pose, as FINAL-DESIGN.md §1 lists them (÷ height).
function proportions(fig) {
  const H = fig.H;
  const headH = fig.design.keepHair ? fig.m.hair.y1 - fig.m.neckY : fig.m.skull.y1 - fig.m.neckY;
  fig.applyPose(fig.poseAt('idle', 0, fig.pose));
  const tmp = Array.from({ length: 8 }, () => new Vector3());
  let x0 = Infinity;
  let x1 = -Infinity;
  for (const p of fig.pieces) {
    if (!/^(upper|cuff|hand)/.test(p.name)) continue;
    for (const c of fig.pieceCorners(p, tmp)) {
      x0 = Math.min(x0, c.x);
      x1 = Math.max(x1, c.x);
    }
  }
  fig.reset('idle');
  const out = { stage: H * fig.stageScale, head: headH / H, sash: fig.sash.yc / H, shoe: (SHOE_LINE * fig.design.leg[1]) / H, span: (x1 - x0) / H, accTris: fig.accTriangles };
  if (fig.hem) out.hem = fig.hem.yb / H;
  if (fig.boxHeight) out.box = `${(PARTS.box.width / H).toFixed(3)}×${(fig.boxHeight / H).toFixed(3)}×${(PARTS.box.depth / H).toFixed(3)}`;
  return out;
}

const bytes = readFileSync(MODEL);
const gltf = await new Promise((resolve, reject) =>
  new GLTFLoader().parse(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '', resolve, reject));
const fmt = (x) => (typeof x === 'number' ? x.toFixed(4) : x);
let failed = false;
for (const variant of ['pilgrim', 'monk']) {
  if (only && only !== variant) continue;
  const fig = new KenneyFigure(gltf, variant);
  console.log(`\n${variant}: ${Object.entries(proportions(fig)).map(([k, v]) => `${k}=${typeof v === 'number' ? (k === 'accTris' ? v : v.toFixed(3)) : v}`).join(' ')}`);
  const started = Date.now();
  const r = clipCheck(fig);
  console.log(`clip check: ${r.frames} frames, ${r.pairsTested} pairs, ${r.failures.length} failures; soles ${fmt(r.ground.worst)} (${r.groundPass ? 'ok' : 'FAIL'}, ${r.ground.where}); ` +
    `gassho palms ${fmt(r.gasshoHold.worst)} (${r.holdPass ? 'ok' : 'FAIL'}, ${r.gasshoHold.where}); ${Date.now() - started} ms; ${r.pass ? 'pass' : 'FAIL'}`);
  for (const row of r.rows.slice(0, top)) {
    console.log(`  ${row.pass ? '  ' : 'XX'} ${row.a.padEnd(12)} ${row.b.padEnd(12)} closest ${fmt(row.worst)} (needs ≥ ${row.min}) at ${row.where}`);
  }
  for (const row of r.failures.slice(top)) console.log(`  XX ${row.a} ${row.b} closest ${fmt(row.worst)} at ${row.where}`);
  failed ||= !r.pass;
}
if (failed) process.exit(1);
