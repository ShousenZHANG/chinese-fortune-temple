// A figure that walks the courtyard: at one speed, turning smoothly towards where it goes, kept out of walls by
// nav.ts, standing on the terrace or its steps, and switching between the walk and idle acts by itself.
import { Mesh, MeshBasicMaterial, CircleGeometry } from 'three';
import { turnTo } from './camera.ts';
import type { Act, KenneyFigure } from './figure.ts';
import { groundAt, type Spot } from './layout.ts';
import { findPath, pushOut } from './nav.ts';

const TURN_RATE = 10; // per second
const ARRIVE = 0.08;
const STEP = 0.05; // longest stretch moved between push-outs, so a slow frame never carries a figure through a post

export class Walker {
  readonly figure: KenneyFigure;
  readonly shadow: Mesh;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  /** Waypoints still ahead; empty when standing or walking by hand. */
  path: Spot[] = [];
  /** The yaw to face on arriving at the end of the path. */
  arriveYaw: number | null = null;
  walking = false;
  /** An act to play while standing (gassho, nod, point); idle when null. */
  standAct: Act | null = null;

  constructor(figure: KenneyFigure, at: { x: number; z: number; yaw: number }, speed: number) {
    this.figure = figure;
    this.x = at.x;
    this.z = at.z;
    this.yaw = at.yaw;
    this.speed = speed;
    // A soft ink shadow under the feet: cheaper than a shadow map, and closer to the painting.
    const material = new MeshBasicMaterial({ color: '#4a3424', transparent: true, opacity: 0.22, depthWrite: false });
    material.userData.outlineParameters = { visible: false };
    this.shadow = new Mesh(new CircleGeometry(0.42, 20).rotateX(-Math.PI / 2), material);
    this.sync();
  }

  /** Teleports, as when the visitor comes back out of a hall. */
  set(at: { x: number; z: number; yaw: number }): void {
    this.x = at.x;
    this.z = at.z;
    this.yaw = at.yaw;
    this.path = [];
    this.arriveYaw = null;
    this.sync();
  }

  /** Walks there along a found path; false when there is no way. */
  goTo(to: Spot, faceOnArrival: number | null = null): boolean {
    const path = findPath({ x: this.x, z: this.z }, to);
    this.path = path;
    this.arriveYaw = faceOnArrival;
    return path.length > 0;
  }

  stop(): void {
    this.path = [];
    this.arriveYaw = null;
  }

  get arrived(): boolean {
    return this.path.length === 0;
  }

  distanceTo(p: Spot): number {
    return Math.hypot(p.x - this.x, p.z - this.z);
  }

  /** One frame. `heading` walks by hand in that world direction (unit length), cancelling any path. */
  update(dt: number, heading: Spot | null = null): void {
    let moved = 0;
    if (heading) {
      this.path = [];
      this.arriveYaw = null;
      moved = this.advance(heading, this.speed * dt);
    } else if (this.path.length) {
      let budget = this.speed * dt;
      while (budget > 1e-6 && this.path.length) {
        const next = this.path[0];
        const dx = next.x - this.x;
        const dz = next.z - this.z;
        const d = Math.hypot(dx, dz);
        if (d <= Math.max(ARRIVE, budget)) {
          this.x = next.x;
          this.z = next.z;
          this.path.shift();
          budget -= d;
          moved += d;
          continue;
        }
        moved += this.advance({ x: dx / d, z: dz / d }, budget, false);
        budget = 0;
      }
    }
    this.walking = moved > 1e-4;
    if (!this.walking && this.arriveYaw !== null && !this.path.length) {
      this.yaw += turnTo(this.yaw, this.arriveYaw) * (1 - Math.exp(-TURN_RATE * dt));
      if (Math.abs(turnTo(this.yaw, this.arriveYaw)) < 0.01) this.arriveYaw = null;
    }
    this.figure.setAct(this.walking ? 'walk' : this.standAct ?? 'idle');
    this.figure.update(dt);
    this.sync();
  }

  /** Moves up to `distance` in a direction, turning to face it; returns how far it got. */
  private advance(dir: Spot, distance: number, collide = true): number {
    const x0 = this.x;
    const z0 = this.z;
    for (let left = distance; left > 1e-6; left -= STEP) {
      const step = Math.min(STEP, left);
      const next = { x: this.x + dir.x * step, z: this.z + dir.z * step };
      const out = collide ? pushOut(next) : next;
      this.x = out.x;
      this.z = out.z;
    }
    const want = Math.atan2(dir.x, dir.z);
    this.yaw += turnTo(this.yaw, want) * (1 - Math.exp(-TURN_RATE * (distance / this.speed)));
    return Math.hypot(this.x - x0, this.z - z0);
  }

  private sync(): void {
    const y = groundAt(this.x, this.z);
    this.figure.root.position.set(this.x, y, this.z);
    this.figure.root.rotation.y = this.yaw;
    this.shadow.position.set(this.x, y + 0.015, this.z);
  }
}
