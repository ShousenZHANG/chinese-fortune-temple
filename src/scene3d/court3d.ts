// The 3D courtyard view (v2 spec 3D 场景). Imported only when this visit's scene mode is 3D (scene-mode.ts), so a 2.5D
// visit never downloads three.js. Each time the courtyard is shown, the one world (world.ts) moves into a fresh view;
// the first time it is shown with the frame-rate check on, its first five seconds decide whether this device keeps 3D.
import { h } from '../dom';
import { tr } from '../i18n';
import { courtyardWorld } from './world.ts';

// Spec 场景模式: if the first five seconds average under 24 frames a second, this device is too slow for 3D. 24, not
// 30, so a phone hovering around 28–30 is not switched back and forth.
const FLOOR_FPS = 24;
const MEASURE_MS = 5000;

export interface Court3dOptions {
  /** Measure the first five seconds and call onSlow once if they are too slow. */
  checkFrameRate: boolean;
  onSlow: () => void;
}

// The frame rate is measured once a page: the court is shown again every time the visitor comes back from a hall,
// and a second measurement could switch modes in the middle of a visit.
let measured = false;

/** Counts frames from the first one (which carries shader compilation, not the frame rate), and starts over when
 *  the page is hidden, since a hidden page draws nothing. */
function frameRateWatch(onSlow: () => void): (now: number) => void {
  const listeners = new AbortController();
  let start = -1;
  let frames = 0;
  let done = false;
  document.addEventListener('visibilitychange', () => { start = -1; frames = 0; }, { signal: listeners.signal });
  return (now) => {
    if (done) return;
    if (start < 0) {
      start = now;
      return;
    }
    frames += 1;
    if (now - start < MEASURE_MS) return;
    done = true;
    listeners.abort();
    if ((frames * 1000) / (now - start) < FLOOR_FPS) onSlow();
  };
}

/** The 3D court view. Throws when WebGL 2 cannot start. */
export function court3d({ checkFrameRate, onSlow }: Court3dOptions): HTMLElement {
  const world = courtyardWorld();
  const view = h('section', { class: 'scene scene-3d', tabindex: '0', 'aria-label': tr('中庭全景', 'Courtyard view') });
  const onFrame = checkFrameRate && !measured ? frameRateWatch(onSlow) : undefined;
  measured ||= checkFrameRate;
  world.mount(view, { onFrame });
  return view;
}
