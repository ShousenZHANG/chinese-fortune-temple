// The 3D courtyard world (v2 spec 3D 场景), built once a page and kept while the visitor goes in and out of halls, so
// the pilgrim comes back out at the door she went in by and the guide is where he was. Plaques, the 进殿 button, the
// pilgrim's 法名 and the guide's words are web elements over the canvas (CSS2DRenderer): they can be clicked, read by
// a screen reader and follow the interface language. Going in uses the halls' ordinary links.
import { Color, DirectionalLight, Fog, HemisphereLight, Scene, WebGLRenderer, type Object3D } from 'three';
import { OutlineEffect } from 'three/addons/effects/OutlineEffect.js';
import { CSS2DObject, CSS2DRenderer } from 'three/addons/renderers/CSS2DRenderer.js';
import { h } from '../dom';
import { placeName, tr } from '../i18n';
import { dharmaName } from '../name';
import { buildCourtyard } from './buildings.ts';
import { FollowCamera } from './camera.ts';
import { Controls } from './controls.ts';
import { KenneyFigure } from './figure.ts';
import { groundAt, MONK_HOME, PLACES, placeById, SPAWN, type Place } from './layout.ts';
import { loadModel } from './model.ts';
import { Guide } from './monk.ts';
import { Walker } from './walker.ts';

const SKY = '#fccc94'; // the top of the mountain backdrop
const MIST = '#efd8b4'; // its haze, so the far ground fades into it
const INK = '#3b2f2a';
const WALK_SPEED = 3; // the one speed (spec: 一种步速，不跳不跑)
const DOOR_REACH = 1.1;
const MAX_DT = 0.25;

const VERBS: Record<Place['kind'], [string, string]> = {
  hall: ['进殿', 'Enter'], pavilion: ['进亭', 'Enter'], tree: ['许愿', 'Make a wish'], lectern: ['翻开', 'Open'],
};

const welcome = (name: string) => tr(`${name}，想问哪件事，就进哪座殿。急着求一支签，就去正中的求签殿。`,
  `${name}, go into the hall for what you want to ask. In a hurry? The Coin Hall in the middle.`);

function label(element: HTMLElement, x: number, y: number, z: number): CSS2DObject {
  const object = new CSS2DObject(element);
  object.position.set(x, y, z);
  return object;
}

export interface Mount {
  /** Called every drawn frame with its timestamp (the frame-rate watch). */
  onFrame?: (now: number) => void;
}

class World {
  readonly canvas = h('canvas', { role: 'img' });
  private readonly renderer: WebGLRenderer;
  private readonly ink: OutlineEffect;
  private readonly css = new CSS2DRenderer();
  private readonly scene = new Scene();
  private readonly follow = new FollowCamera();
  private readonly occluders: Object3D[];
  private readonly plaques = new Map<string, HTMLButtonElement>();
  private readonly nameTag = h('span', { class: 'name-3d', 'data-testid': 'pilgrim-name' });
  private readonly words = h('p', { class: 'say-3d', 'aria-hidden': 'true', hidden: true });
  // Always rendered, so a screen reader hears what the guide says and when a door is reached.
  private readonly spoken = h('p', { class: 'visually-hidden', role: 'status' });
  private readonly enter = h('button', { type: 'button', class: 'enter-3d', hidden: true });
  private readonly knob = h('span', { class: 'stick-3d', hidden: true, 'aria-hidden': 'true' });
  private readonly hint = h('p', { class: 'hint-3d', id: 'hint-3d' });
  private readonly nameObject = label(this.nameTag, 0, 0, 0);
  private readonly wordsObject = label(this.words, 0, 0, 0);
  private readonly plaqueObjects: CSS2DObject[] = [];
  private pilgrim: Walker | null = null;
  private guide: Guide | null = null;
  private greeted = false;
  private view: HTMLElement | null = null;
  private controls: Controls | null = null;
  private keys: AbortController | null = null;
  private hooks: Mount = {};
  private last = -1;
  private shown = false;
  private nameCheck = 0;
  /** Where the pilgrim is headed after a plaque, the place whose door she is at, and where she will reappear. */
  private heading: Place | null = null;
  private focusEnterOnArrival = false;
  /** Seconds left to swing the camera behind her after a plaque walk ends at a door. */
  private settle = 0;
  private atDoor: Place | null = null;
  returnTo: Place | null = null;
  private pendingPlace: Place | null = null;
  private loading = false;
  private loadFailed = false;

  constructor() {
    this.renderer = new WebGLRenderer({ canvas: this.canvas, antialias: true }); // throws when WebGL 2 cannot start
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.ink = new OutlineEffect(this.renderer, { defaultThickness: 0.0035, defaultColor: new Color(INK).toArray(), defaultAlpha: 0.9 });
    this.css.domElement.className = 'labels-3d';
    this.scene.background = new Color(SKY);
    this.scene.fog = new Fog(MIST, 40, 105);
    const sun = new DirectionalLight('#ffe2b4', 2.2);
    sun.position.set(-30, 40, 25);
    const court = buildCourtyard();
    this.occluders = court.occluders;
    this.scene.add(court.group, new HemisphereLight('#fff4dd', '#a08660', 1.9), sun, this.nameObject, this.wordsObject);
    for (const place of PLACES) {
      const plaque = h('button', { type: 'button', class: `plaque-3d at-${place.kind}`, 'data-place': place.id });
      plaque.addEventListener('click', () => this.walkTo(place, true));
      this.plaques.set(place.id, plaque);
      const object = label(plaque, ...place.plaque);
      this.plaqueObjects.push(object);
      this.scene.add(object);
    }
    this.wordsObject.center.set(0, 1); // the words sit above and to the right of his head
    this.enter.addEventListener('click', () => this.goIn());
    this.follow.place(SPAWN.x, 0, SPAWN.z, SPAWN.yaw);
    this.load();
    new ResizeObserver(() => this.fit()).observe(this.canvas);
  }

  /** Loads the figures; after a failure the next showing of the courtyard tries again, and meanwhile a plaque goes
   *  straight into its hall. */
  private load(): void {
    if (this.pilgrim || this.loading) return;
    this.loadFailed = false;
    this.loading = true;
    loadModel().then((gltf) => this.populate(new KenneyFigure(gltf, 'pilgrim'), new KenneyFigure(gltf, 'monk')))
      .catch(() => { this.loadFailed = true; })
      .finally(() => { this.loading = false; });
  }

  private populate(pilgrimFigure: KenneyFigure, monkFigure: KenneyFigure): void {
    this.pilgrim = new Walker(pilgrimFigure, SPAWN, WALK_SPEED);
    const monk = new Walker(monkFigure, MONK_HOME, WALK_SPEED);
    this.guide = new Guide(monk, {
      say: (text) => {
        this.words.textContent = text;
        this.words.hidden = false;
        this.spoken.textContent = text;
      },
      hush: () => { this.words.hidden = true; },
    });
    this.scene.add(pilgrimFigure.root, this.pilgrim.shadow, monkFigure.root, monk.shadow);
    if (this.returnTo) this.comeOut(this.returnTo);
    if (this.pendingPlace) this.walkTo(this.pendingPlace, this.focusEnterOnArrival);
  }

  /** Puts the court's elements into a fresh view section and starts drawing. */
  mount(view: HTMLElement, hooks: Mount): void {
    this.view = view;
    this.hooks = hooks;
    this.relabel();
    view.append(this.canvas, this.css.domElement, this.knob, this.enter, this.hint, this.spoken);
    view.setAttribute('aria-describedby', 'hint-3d');
    this.load();
    this.controls?.dispose();
    this.controls = new Controls(view, this.canvas, this.knob);
    this.keys?.abort();
    this.keys = new AbortController();
    view.addEventListener('keydown', (event) => this.key(event), { signal: this.keys.signal });
    if (this.returnTo && this.pilgrim) this.comeOut(this.returnTo);
    this.last = -1;
    this.shown = false;
    this.renderer.setAnimationLoop((now) => this.frame(now));
    this.fit();
  }

  private relabel(): void {
    this.canvas.setAttribute('aria-label', tr('三维中庭：香客和小和尚在山门里，几座殿、黄历亭和许愿树围着中庭',
      'The courtyard in 3D: the pilgrim and the guide monk inside the gate, with the halls, the almanac pavilion and the wish tree around'));
    for (const place of PLACES) {
      const plaque = this.plaques.get(place.id);
      if (plaque) plaque.textContent = placeName(place.name);
    }
    this.hint.replaceChildren(
      h('span', { class: 'hint-fine' }, tr('点一下画面，用 WASD 或方向键走，按住鼠标拖动看四周；点匾额就走过去。', 'Click the view, walk with WASD or the arrow keys and drag to look around; click a plaque to walk there.')),
      h('span', { class: 'hint-coarse' }, tr('左半边按住走，右半边拖动看四周；点匾额就走过去。', 'Hold the left half to walk, drag the right half to look; tap a plaque to walk there.')));
    this.nameTag.textContent = dharmaName();
    this.showEnter(this.atDoor);
  }

  private fit(): void {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    this.css.setSize(width, height);
    this.follow.camera.aspect = width / height;
    this.follow.camera.updateProjectionMatrix();
  }

  /** A plaque: the pilgrim walks to that door, and the guide goes ahead to wait there. */
  private walkTo(place: Place, focusEnter: boolean): void {
    this.focusEnterOnArrival = focusEnter;
    if (!this.pilgrim || !this.guide) {
      if (this.loadFailed) location.hash = `#/${place.id}`;
      else this.pendingPlace = place;
      return;
    }
    this.pendingPlace = null;
    this.heading = place;
    this.pilgrim.goTo(place.door, place.yaw);
    this.guide.lead(place);
  }

  /** Back out of a hall: at its door, facing the courtyard. The camera stands in the courtyard looking at her and the
   *  door (behind her the hall would push it against her back), and swings behind her once she walks. */
  private comeOut(place: Place): void {
    this.returnTo = null;
    this.heading = null;
    const out = { x: place.door.x, z: place.door.z, yaw: place.yaw + Math.PI };
    this.pilgrim?.set(out);
    this.follow.place(out.x, groundAt(out.x, out.z), out.z, place.yaw);
  }

  private key(event: KeyboardEvent): void {
    if (this.enter.hidden || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    const onControl = (event.target as Element | null)?.closest('button, a');
    if (event.code === 'KeyE' || (event.key === 'Enter' && !onControl)) {
      event.preventDefault();
      this.goIn();
    }
  }

  private goIn(): void {
    if (this.atDoor) location.hash = `#/${this.atDoor.id}`;
  }

  private showEnter(place: Place | null): void {
    this.atDoor = place;
    if (!place) {
      if (this.enter.contains(document.activeElement)) this.view?.focus({ preventScroll: true });
      this.enter.hidden = true;
      return;
    }
    const [zh, en] = VERBS[place.kind];
    this.enter.textContent = `${tr(zh, en)} · ${placeName(place.name)}`;
    this.enter.hidden = false;
  }

  /** Far plaques read smaller, so the courtyard's depth shows and near ones are not buried under far ones. */
  private sizePlaques(): void {
    const eye = this.follow.camera.position;
    for (const object of this.plaqueObjects) {
      const scale = Math.min(1.1, Math.max(0.55, 14 / object.position.distanceTo(eye)));
      object.element.style.fontSize = `${scale.toFixed(2)}em`;
    }
  }

  private frame(now: number): void {
    if (!this.canvas.isConnected) {
      if (!this.shown) return; // not in the page yet
      // Gone into a hall or another page: stop drawing, keep the world for the way back.
      this.renderer.setAnimationLoop(null);
      this.controls?.clear();
      return;
    }
    this.shown = true;
    const dt = this.last < 0 ? 0 : Math.min(MAX_DT, (now - this.last) / 1000);
    this.last = now;
    const turn = this.controls?.takeTurn() ?? { yaw: 0, pitch: 0 };
    const pilgrim = this.pilgrim;
    if (pilgrim && this.guide) {
      if (!this.greeted) {
        this.greeted = true;
        this.guide.greet(pilgrim, welcome(dharmaName()));
      }
      const want = this.controls?.intent() ?? { forward: 0, right: 0 };
      let heading = null;
      if (want.forward || want.right) {
        const yaw = this.follow.yaw;
        heading = {
          x: want.forward * Math.sin(yaw) - want.right * Math.cos(yaw),
          z: want.forward * Math.cos(yaw) + want.right * Math.sin(yaw),
        };
        this.heading = null;
      }
      pilgrim.update(dt, heading);
      this.guide.update(dt, pilgrim);
      const near = PLACES.find((p) => pilgrim.distanceTo(p.door) < DOOR_REACH) ?? null;
      if (near !== this.atDoor) {
        this.showEnter(near);
        if (near && near === this.heading) {
          this.spoken.textContent = tr(`到了${near.name}门口，按 E 或回车进去。`, `At the ${placeName(near.name)}. Press E or Enter to go in.`);
          if (this.focusEnterOnArrival && this.view?.contains(document.activeElement)) this.enter.focus();
        }
      }
      if (this.heading && pilgrim.arrived) {
        this.heading = null;
        this.settle = 1.5;
      }
      this.settle = Math.max(0, this.settle - dt);
      const y = groundAt(pilgrim.x, pilgrim.z);
      this.nameObject.position.set(pilgrim.x, y + 2.05, pilgrim.z);
      const monk = this.guide.walker;
      this.wordsObject.position.set(monk.x, groundAt(monk.x, monk.z) + 1.5, monk.z);
      // By hand she walks relative to the camera, so the camera keeps its own heading: swinging it would turn "forward"
      // with it and she would walk in circles. It swings behind her on a plaque's walk and as she arrives.
      const swing = !heading && (pilgrim.walking || this.settle > 0);
      this.follow.update(dt, pilgrim.x, y, pilgrim.z, pilgrim.yaw, swing, now - (this.controls?.lastDrag ?? -Infinity), this.occluders, turn.yaw, turn.pitch);
      if ((this.nameCheck -= dt) <= 0) {
        this.nameCheck = 1; // the header's 换一个法名 changes it without telling anyone
        const name = dharmaName();
        if (this.nameTag.textContent !== name) this.nameTag.textContent = name;
      }
    } else {
      this.follow.update(dt, SPAWN.x, 0, SPAWN.z, SPAWN.yaw, false, Infinity, this.occluders, turn.yaw, turn.pitch);
    }
    this.sizePlaques();
    this.ink.render(this.scene, this.follow.camera);
    this.css.render(this.scene, this.follow.camera);
    this.hooks.onFrame?.(now);
  }
}

let world: World | null = null;

/** The world, created on first use; throws when WebGL 2 cannot start. */
export function courtyardWorld(): World {
  world ??= new World();
  return world;
}

// Going into a place by any route (a door, a tile, a direct link) brings the pilgrim back out at its door.
window.addEventListener('hashchange', () => {
  const place = placeById(location.hash.replace(/^#\/?/, ''));
  if (place && world) world.returnTo = place;
});
