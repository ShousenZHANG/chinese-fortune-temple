// 操作 (v2 spec 3D 场景, user stories 10–11): on a computer, WASD or the arrow keys walk and dragging with the mouse
// turns the camera, with no pointer lock; on a phone, pressing the left half of the view puts a joystick under the
// thumb and dragging the right half turns the camera. One walking speed, so a direction is all the input gives.

const KEYS: Record<string, [forward: number, right: number]> = {
  KeyW: [1, 0], ArrowUp: [1, 0], KeyS: [-1, 0], ArrowDown: [-1, 0],
  KeyA: [0, -1], ArrowLeft: [0, -1], KeyD: [0, 1], ArrowRight: [0, 1],
};
const STICK_RADIUS = 48; // CSS pixels from the press to full tilt
const DEAD_ZONE = 0.25;
const TURN_PER_PIXEL = 0.006;
const PITCH_PER_PIXEL = 0.004;

/** What the visitor asks for this frame: a walking direction relative to the camera, and how far to turn it. */
export interface Intent {
  forward: number;
  right: number;
}

export class Controls {
  /** Camera turn gathered since the last read (radians), and when the camera was last dragged. */
  yaw = 0;
  pitch = 0;
  lastDrag = -Infinity;
  private readonly held = new Set<string>();
  private stick: { id: number; x: number; y: number; dx: number; dy: number } | null = null;
  private readonly drags = new Map<number, { x: number; y: number }>();
  private readonly listeners = new AbortController();
  private readonly view: HTMLElement;
  private readonly knob: HTMLElement;

  constructor(view: HTMLElement, surface: HTMLElement, knob: HTMLElement) {
    this.view = view;
    this.knob = knob;
    const signal = this.listeners.signal;
    view.addEventListener('keydown', (event) => {
      if (!(event.code in KEYS) || event.altKey || event.ctrlKey || event.metaKey) return;
      this.held.add(event.code);
      event.preventDefault(); // the arrows would scroll the page
    }, { signal });
    view.addEventListener('keyup', (event) => this.held.delete(event.code), { signal });
    view.addEventListener('focusout', (event) => {
      if (!view.contains(event.relatedTarget as Node | null)) this.held.clear();
    }, { signal });
    surface.addEventListener('pointerdown', (event) => this.press(event, surface), { signal });
    surface.addEventListener('pointermove', (event) => this.move(event), { signal });
    for (const type of ['pointerup', 'pointercancel'] as const) surface.addEventListener(type, (event) => this.release(event), { signal });
  }

  private press(event: PointerEvent, surface: HTMLElement): void {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    this.view.focus({ preventScroll: true });
    try {
      surface.setPointerCapture(event.pointerId); // keep the drag when the finger leaves the view
    } catch {
      // a pointer the browser no longer knows: the drag simply ends at the edge
    }
    const box = surface.getBoundingClientRect();
    const left = event.clientX - box.left < box.width / 2;
    if (event.pointerType !== 'mouse' && left && !this.stick) {
      this.stick = { id: event.pointerId, x: event.clientX, y: event.clientY, dx: 0, dy: 0 };
      this.knob.hidden = false;
      this.knob.style.left = `${event.clientX - box.left}px`;
      this.knob.style.top = `${event.clientY - box.top}px`;
      this.knob.style.setProperty('--dx', '0px');
      this.knob.style.setProperty('--dy', '0px');
    } else {
      this.drags.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
    event.preventDefault();
  }

  private move(event: PointerEvent): void {
    if (this.stick?.id === event.pointerId) {
      let dx = event.clientX - this.stick.x;
      let dy = event.clientY - this.stick.y;
      const length = Math.hypot(dx, dy);
      if (length > STICK_RADIUS) {
        dx *= STICK_RADIUS / length;
        dy *= STICK_RADIUS / length;
      }
      this.stick.dx = dx / STICK_RADIUS;
      this.stick.dy = dy / STICK_RADIUS;
      this.knob.style.setProperty('--dx', `${dx}px`);
      this.knob.style.setProperty('--dy', `${dy}px`);
      return;
    }
    const drag = this.drags.get(event.pointerId);
    if (!drag) return;
    this.yaw -= (event.clientX - drag.x) * TURN_PER_PIXEL;
    this.pitch += (event.clientY - drag.y) * PITCH_PER_PIXEL;
    drag.x = event.clientX;
    drag.y = event.clientY;
    this.lastDrag = performance.now();
  }

  private release(event: PointerEvent): void {
    if (this.stick?.id === event.pointerId) {
      this.stick = null;
      this.knob.hidden = true;
    }
    this.drags.delete(event.pointerId);
  }

  /** The walking direction, unit length or zero: the joystick if a thumb is on it, else the keys. */
  intent(): Intent {
    let forward = 0;
    let right = 0;
    if (this.stick && Math.hypot(this.stick.dx, this.stick.dy) > DEAD_ZONE) {
      forward = -this.stick.dy;
      right = this.stick.dx;
    } else {
      for (const code of this.held) {
        forward += KEYS[code][0];
        right += KEYS[code][1];
      }
    }
    const length = Math.hypot(forward, right);
    return length > 1e-6 ? { forward: forward / length, right: right / length } : { forward: 0, right: 0 };
  }

  /** The camera turn since the last call. */
  takeTurn(): { yaw: number; pitch: number } {
    const turn = { yaw: this.yaw, pitch: this.pitch };
    this.yaw = 0;
    this.pitch = 0;
    return turn;
  }

  /** Lets go of everything, as when the courtyard leaves the page. */
  clear(): void {
    this.held.clear();
    this.stick = null;
    this.drags.clear();
    this.knob.hidden = true;
  }

  dispose(): void {
    this.listeners.abort();
  }
}
