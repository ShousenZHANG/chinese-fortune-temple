// 镜头 (v2 spec 3D 场景, user story 12): third person, behind and a little above the pilgrim. While walking it swings
// back behind her, unless the visitor turned it in the last moment; it pulls in when a wall or a building would come
// between; and it follows her feet, not her animated body, so walking never makes it bob.
import { MathUtils, PerspectiveCamera, Raycaster, Vector3, type Object3D } from 'three';

const DISTANCE = 5;
const MIN_DISTANCE = 0.45; // close enough that the camera never ends up beyond a 0.6 m wall
const PIVOT = 1.5; // the camera orbits a point at chest height above her feet
const LOOK_ABOVE = 0.55; // and looks a little above it, so she stands in the lower part of the picture
const PITCH = { rest: 0.36, min: 0.08, max: 0.8 };
const SWING_DELAY_MS = 1200; // after a manual turn, wait this long before swinging back behind
const SWING_RATE = 2.2; // per second
const LIFT_RATE = 6; // how fast the camera's height follows steps and the terrace

/** The shortest signed turn from a to b. */
export const turnTo = (a: number, b: number): number => MathUtils.euclideanModulo(b - a + Math.PI, Math.PI * 2) - Math.PI;

export class FollowCamera {
  readonly camera = new PerspectiveCamera(55, 2, 0.1, 260);
  /** The direction the camera looks along the ground, as a figure's yaw. */
  yaw = Math.PI;
  pitch = PITCH.rest;
  private distance = DISTANCE;
  private height = 0;
  private readonly ray = new Raycaster();
  private readonly target = new Vector3();
  private readonly wanted = new Vector3();
  private readonly dir = new Vector3();

  /** Puts the camera straight behind a figure standing at (x, y, z) facing yaw. */
  place(x: number, y: number, z: number, yaw: number): void {
    this.yaw = yaw;
    this.pitch = PITCH.rest;
    this.height = y;
    this.update(0, x, y, z, yaw, false, 0, [], 0, 0);
  }

  update(dt: number, x: number, y: number, z: number, figureYaw: number, walking: boolean, sinceDrag: number, occluders: Object3D[], turnYaw: number, turnPitch: number): void {
    this.yaw += turnYaw;
    this.pitch = MathUtils.clamp(this.pitch + turnPitch, PITCH.min, PITCH.max);
    if (walking && sinceDrag > SWING_DELAY_MS) this.yaw += turnTo(this.yaw, figureYaw) * (1 - Math.exp(-SWING_RATE * dt));
    this.height += (y - this.height) * (dt ? 1 - Math.exp(-LIFT_RATE * dt) : 1);
    this.target.set(x, this.height + PIVOT, z);
    this.dir.set(-Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), -Math.cos(this.yaw) * Math.cos(this.pitch));
    // Pull in in front of anything between the pilgrim's head and where the camera wants to be.
    let distance = DISTANCE;
    if (occluders.length) {
      this.ray.set(this.target, this.dir);
      this.ray.far = DISTANCE;
      const hit = this.ray.intersectObjects(occluders, false)[0];
      if (hit) distance = Math.max(MIN_DISTANCE, hit.distance - 0.3);
    }
    // Pull in at once, ease back out, so a wall never shows through and leaving it is not a jolt.
    this.distance = distance < this.distance || !dt ? distance : this.distance + (distance - this.distance) * (1 - Math.exp(-3 * dt));
    this.wanted.copy(this.target).addScaledVector(this.dir, this.distance);
    this.camera.position.copy(this.wanted);
    this.target.y += LOOK_ABOVE;
    this.camera.lookAt(this.target);
  }
}
