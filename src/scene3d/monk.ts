// 小和尚 (v2 spec 3D 场景, user stories 16–18): he stands just inside the gate. When the visitor first comes in he
// walks up, bows and says the welcome; when a plaque is pressed he goes ahead to that door and waits beside it, and
// points the way in when the visitor arrives. He never follows a visitor walking on their own, and once the visitor
// comes back out and walks off, he strolls back to the gate.
import { MONK_HOME, type Place } from './layout.ts';
import type { Walker } from './walker.ts';

const LEAD_SPEED = 3.6;
const STROLL_SPEED = 1.4;
const GREET_GAP = 2;
const GREET_SIDE = 1.1;
const BOW_SECONDS = 4.4;
const SAY_SECONDS = 7;
const POINT_SECONDS = 2.6;
const LEAVE_DISTANCE = 6;
// The pointing arm (figure-parts.ts PARTS.point) is turned this far to the figure's right of straight ahead.
const POINT_OFFSET = -Math.atan2(-0.75, 0.66);

type State =
  | { name: 'home' }
  | { name: 'greet'; said: number; arrived: boolean }
  | { name: 'lead'; place: Place; pointed: boolean; pointing: number }
  | { name: 'stroll' };

export interface Speech {
  say(text: string): void;
  hush(): void;
}

export class Guide {
  readonly walker: Walker;
  private state: State = { name: 'home' };
  private readonly speech: Speech;
  private sayingFor = 0;
  private pendingLine = '';

  constructor(walker: Walker, speech: Speech) {
    this.walker = walker;
    this.speech = speech;
  }

  /** Walk up to the visitor, bow and say the welcome line. */
  greet(pilgrim: Walker, line: string): void {
    // Ahead of her and a step to the side, so from behind her he is in sight, not hidden by her.
    const ahead = { x: Math.sin(pilgrim.yaw), z: Math.cos(pilgrim.yaw) };
    const spot = { x: pilgrim.x + ahead.x * GREET_GAP + ahead.z * GREET_SIDE, z: pilgrim.z + ahead.z * GREET_GAP - ahead.x * GREET_SIDE };
    this.walker.speed = LEAD_SPEED * 0.7;
    this.walker.goTo(spot, Math.atan2(pilgrim.x - spot.x, pilgrim.z - spot.z));
    this.state = { name: 'greet', said: 0, arrived: false };
    this.pendingLine = line;
  }

  /** Go ahead to a place's door and wait beside it. */
  lead(place: Place): void {
    this.walker.standAct = null;
    this.walker.speed = LEAD_SPEED;
    this.walker.goTo(place.wait, place.yaw + Math.PI);
    this.state = { name: 'lead', place, pointed: false, pointing: 0 };
  }

  update(dt: number, pilgrim: Walker): void {
    const s = this.state;
    if (this.sayingFor > 0) {
      this.sayingFor -= dt;
      if (this.sayingFor <= 0) this.speech.hush();
    }
    if (s.name === 'greet') {
      if (!s.arrived && this.walker.arrived && !this.walker.walking) {
        s.arrived = true;
        this.walker.standAct = 'gassho';
        this.speech.say(this.pendingLine);
        this.sayingFor = SAY_SECONDS;
      }
      if (s.arrived) {
        s.said += dt;
        if (s.said > BOW_SECONDS) this.goHome();
      } else if (pilgrim.distanceTo(this.walker) > LEAVE_DISTANCE * 2) {
        this.goHome();
      }
    } else if (s.name === 'lead' && this.walker.arrived) {
      const atDoor = pilgrim.distanceTo(s.place.door) < 1.2;
      if (atDoor && !s.pointed) {
        s.pointed = true;
        s.pointing = POINT_SECONDS;
        const toDoor = Math.atan2(s.place.door.x - this.walker.x, s.place.door.z - this.walker.z);
        this.walker.arriveYaw = toDoor + POINT_OFFSET;
        this.walker.standAct = 'point';
      } else if (s.pointing > 0) {
        s.pointing -= dt;
        if (s.pointing <= 0) this.walker.standAct = null;
      } else {
        // face the visitor while waiting for them
        this.walker.arriveYaw = Math.atan2(pilgrim.x - this.walker.x, pilgrim.z - this.walker.z);
      }
      const away = pilgrim.distanceTo(s.place.door);
      // Gone in and come back out, then off; or never came, and walked off on their own instead.
      if ((s.pointed && away > LEAVE_DISTANCE) || (!s.pointed && pilgrim.arrived && away > LEAVE_DISTANCE * 2)) this.goHome();
    } else if (s.name === 'stroll' && this.walker.arrived && !this.walker.walking) {
      this.state = { name: 'home' };
    }
    this.walker.update(dt);
  }

  /** Back to the gate at a stroll. */
  private goHome(): void {
    this.walker.standAct = null;
    this.walker.speed = STROLL_SPEED;
    this.walker.goTo(MONK_HOME, MONK_HOME.yaw);
    this.state = { name: 'stroll' };
  }
}
