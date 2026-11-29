// 中庭的布局 (v2 spec user story 19, 3D 场景 布局): every place where the 2.5D painting has it (scene.ts SPOTS). The axis
// runs up from the gate: 山门, 香客簿, 求签殿, and 紫微殿 on a terrace one level up with steps in front; 月老殿 and 问心堂
// stand on either hand, 黄历亭 lower left, 许愿树 lower right. Metres. Facing the halls from the gate, +x is right and
// −z is forward. A yaw θ faces (sin θ, cos θ): 0 faces +z (the figures' own front), π faces up the axis.
export type PlaceId = 'xiangke' | 'qiuqian' | 'ziwei' | 'yuelao' | 'wenxin' | 'huangli' | 'xuyuan';
export type PlaceKind = 'hall' | 'pavilion' | 'tree' | 'lectern';

export interface Spot { x: number; z: number }
export interface Rect { x0: number; x1: number; z0: number; z1: number }
export interface Circle { x: number; z: number; r: number }

export interface Place {
  id: PlaceId;
  /** Chinese name, as placeName() takes it. */
  name: string;
  kind: PlaceKind;
  /** Centre of the building or object, the height it stands on, and the yaw of a visitor facing it from its door. */
  centre: Spot;
  base: number;
  yaw: number;
  /** Halls: body width (across the front) and depth. */
  width: number;
  depth: number;
  /** Where the visitor stands to go in (yaw faces in), where the plaque hangs, and where the guide waits beside the door. */
  door: Spot;
  plaque: [number, number, number];
  wait: Spot;
}

export const WALK_RADIUS = 0.35;
/** The courtyard inside its walls. */
export const INNER: Rect = { x0: -19, x1: 19, z0: -27, z1: 21 };
export const WALL = { height: 2.8, thick: 0.6, gate: 2.5 };
/** 紫微殿's terrace, and the steps up to it (height falls from the terrace at z0 to the ground at z1). */
export const TERRACE = { x0: -9, x1: 9, z0: -27, z1: -11, h: 1.4 };
export const STEPS: Rect = { x0: -2.2, x1: 2.2, z0: -11, z1: -8.6 };

// Far enough inside the gate that the camera behind her is still inside the walls.
export const SPAWN = { x: 0, z: 15.8, yaw: Math.PI };
export const MONK_HOME = { x: 2.8, z: 19, yaw: -Math.PI / 2 };
export const INCENSE: Circle = { x: 0, z: 7.2, r: 0.9 };
export const PINES: Spot[] = [{ x: -16.8, z: -8 }, { x: 16.8, z: -8 }, { x: -16.8, z: 18.4 }, { x: 16.8, z: 18.4 }, { x: -7.4, z: -25 }, { x: 7.4, z: -25 }];
export const PAVILION_POSTS = 2;
export const TREE_TRUNK = 0.7;

const front = (yaw: number): Spot => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });

function place(id: PlaceId, name: string, kind: PlaceKind, centre: Spot, yaw: number, size: { width: number; depth: number; base?: number }): Place {
  const f = front(yaw);
  const base = size.base ?? 0;
  // How far in front of the centre the door spot lies: past the hall's plinth (1 m beyond the body), or the pavilion's
  // eaves, or within reach of the tree and the lectern.
  const reach = kind === 'hall' ? size.depth / 2 + 2.15 : kind === 'pavilion' ? 3.8 : kind === 'tree' ? 2.5 : 1.25;
  const face = kind === 'hall' ? size.depth / 2 + 0.1 : kind === 'pavilion' ? 2.6 : kind === 'tree' ? 1.2 : 0;
  const lift = kind === 'hall' ? 3.1 : kind === 'pavilion' ? 3.0 : kind === 'tree' ? 3.4 : 2.0;
  const door = { x: centre.x + f.x * reach, z: centre.z + f.z * reach };
  // The guide waits beside the door, level with the visitor, so he is never between the camera and her.
  const side = { x: Math.cos(yaw), z: -Math.sin(yaw) };
  return {
    id, name, kind, centre, base, yaw, width: size.width, depth: size.depth, door,
    plaque: [centre.x + f.x * face, base + lift, centre.z + f.z * face],
    wait: { x: door.x + side.x * 2.2, z: door.z + side.z * 2.2 },
  };
}

export const PLACES: Place[] = [
  place('xiangke', '香客簿', 'lectern', { x: 0, z: 12.5 }, Math.PI, { width: 1.4, depth: 0.8 }),
  place('qiuqian', '求签殿', 'hall', { x: 0, z: -2 }, Math.PI, { width: 9, depth: 6 }),
  place('ziwei', '紫微殿', 'hall', { x: 0, z: -19.5 }, Math.PI, { width: 9, depth: 6, base: TERRACE.h }),
  place('yuelao', '月老殿', 'hall', { x: -13, z: -1 }, -Math.PI / 2, { width: 8, depth: 5.5 }),
  place('wenxin', '问心堂', 'hall', { x: 13, z: -1 }, Math.PI / 2, { width: 8, depth: 5.5 }),
  place('huangli', '黄历亭', 'pavilion', { x: -13.5, z: 11 }, -Math.PI / 2, { width: 5, depth: 5 }),
  place('xuyuan', '许愿树', 'tree', { x: 13.5, z: 10.5 }, Math.PI / 2, { width: 0, depth: 0 }),
];

export const placeById = (id: string): Place | undefined => PLACES.find((p) => p.id === id);

/** An axis-aligned rectangle around a centre, given its extent across the front and in depth for a yaw that is a
 *  multiple of a right angle. */
function footprint(c: Spot, yaw: number, across: number, deep: number): Rect {
  const turned = Math.abs(Math.sin(yaw)) > 0.5;
  const hx = (turned ? deep : across) / 2;
  const hz = (turned ? across : deep) / 2;
  return { x0: c.x - hx, x1: c.x + hx, z0: c.z - hz, z1: c.z + hz };
}

/** The hall's plinth: one metre beyond the body on every side. */
export const plinth = (p: Place): Rect => footprint(p.centre, p.yaw, p.width + 2, p.depth + 2);

/** Everything a figure cannot walk through. */
export const OBSTACLES: { rects: Rect[]; circles: Circle[] } = (() => {
  const t = WALL.thick;
  const rects: Rect[] = [
    { x0: INNER.x0 - t, x1: INNER.x1 + t, z0: INNER.z0 - t, z1: INNER.z0 },
    { x0: INNER.x0 - t, x1: INNER.x1 + t, z0: INNER.z1, z1: INNER.z1 + t },
    { x0: INNER.x0 - t, x1: INNER.x0, z0: INNER.z0, z1: INNER.z1 },
    { x0: INNER.x1, x1: INNER.x1 + t, z0: INNER.z0, z1: INNER.z1 },
    // The terrace's faces and the steps' balustrades: no stepping on or off the terrace except by the steps.
    { x0: TERRACE.x0 - 0.4, x1: STEPS.x0 - 0.3, z0: TERRACE.z1 - 0.3, z1: TERRACE.z1 + 0.3 },
    { x0: STEPS.x1 + 0.3, x1: TERRACE.x1 + 0.4, z0: TERRACE.z1 - 0.3, z1: TERRACE.z1 + 0.3 },
    { x0: TERRACE.x0 - 0.4, x1: TERRACE.x0 + 0.2, z0: TERRACE.z0, z1: TERRACE.z1 + 0.3 },
    { x0: TERRACE.x1 - 0.2, x1: TERRACE.x1 + 0.4, z0: TERRACE.z0, z1: TERRACE.z1 + 0.3 },
    { x0: STEPS.x0 - 0.4, x1: STEPS.x0, z0: STEPS.z0, z1: STEPS.z1 },
    { x0: STEPS.x1, x1: STEPS.x1 + 0.4, z0: STEPS.z0, z1: STEPS.z1 },
  ];
  const circles: Circle[] = [INCENSE, ...PINES.map((p) => ({ ...p, r: 0.5 }))];
  for (const p of PLACES) {
    if (p.kind === 'hall') rects.push(plinth(p));
    if (p.kind === 'lectern') rects.push(footprint(p.centre, p.yaw, p.width, p.depth));
    if (p.kind === 'tree') circles.push({ ...p.centre, r: TREE_TRUNK });
    if (p.kind === 'pavilion') {
      circles.push({ ...p.centre, r: 0.75 });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) circles.push({ x: p.centre.x + sx * PAVILION_POSTS, z: p.centre.z + sz * PAVILION_POSTS, r: 0.25 });
    }
  }
  return { rects, circles };
})();

/** How high the ground is: the terrace, the slope of its steps, or the courtyard floor. */
export function groundAt(x: number, z: number): number {
  if (x >= TERRACE.x0 && x <= TERRACE.x1 && z >= TERRACE.z0 && z <= TERRACE.z1) return TERRACE.h;
  if (x >= STEPS.x0 && x <= STEPS.x1 && z > STEPS.z0 && z < STEPS.z1) return (TERRACE.h * (STEPS.z1 - z)) / (STEPS.z1 - STEPS.z0);
  return 0;
}
