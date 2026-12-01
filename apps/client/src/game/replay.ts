import { MAP_SIZE, districtAt, type GameplayState, type PlayerState } from '@xeom-rush/shared';

export const REPLAY_INTERVAL = 500;
export const MAX_SAMPLES = 1201;
export const MAX_EVENTS = 250;
export const MAX_REPLAYS = 6;
const PREFIX = 'xeom:replay:v1:';
const EDIT_PREFIX = 'xeom:replay-edit:v1:';
export type ReplayMode = 'career' | 'sandbox' | 'friends';
export const eventLabels = {
  pickup: 'Đón khách',
  delivery: 'Hoàn thành chuyến',
  incident: 'Vi phạm',
  district: 'Đổi khu phố',
  weather: 'Đổi thời tiết',
  gap: 'Mất tín hiệu',
  lap: 'Mốc vòng',
  note: 'Ghi chú',
} as const;
export type EventKind = keyof typeof eventLabels;
export interface ReplayPoint {
  t: number;
  x: number;
  y: number;
  aboard: boolean;
  rain: boolean;
  gap: boolean;
}
export interface ReplayEvent {
  sample: number;
  kind: EventKind;
  label: string;
}
export interface Replay {
  version: 1;
  id: string;
  name: string;
  startedAt: number;
  mode: ReplayMode;
  points: ReplayPoint[];
  events: ReplayEvent[];
}
export interface ReplayFeed {
  player: Pick<PlayerState, 'x' | 'y' | 'passengerId' | 'lastViolation'> | null;
  gameplay: Pick<GameplayState, 'city' | 'summary'> | null;
  connected: boolean;
}
const violationLabels = {
  'red-light': 'Vượt đèn đỏ',
  pedestrian: 'Va chạm người đi bộ',
  'driver-collision': 'Va chạm xe',
};
const validCoordinate = (n: unknown): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= MAP_SIZE;

export class ReplayRecorder {
  readonly replay: Replay;
  private lastPickup: string | null = null;
  private lastViolation = -1;
  private seenTrips = new Set<string>();
  private interrupted = false;
  private hadGameplay = false;
  private lastReceived: number | null = null;
  constructor(
    mode: ReplayMode,
    private start: number,
    startedAt = Date.now(),
    id: string = [...crypto.getRandomValues(new Uint32Array(4))].map((n) => n.toString(16).padStart(8, '0')).join(''),
  ) {
    this.replay = { version: 1, id, name: '', startedAt, mode, points: [], events: [] };
  }
  get full() {
    return this.replay.points.length >= MAX_SAMPLES || this.replay.events.length >= MAX_EVENTS;
  }
  mark(kind: EventKind, label: string) {
    if (!this.replay.points.length || this.replay.events.length >= MAX_EVENTS) return;
    this.replay.events.push({ sample: this.replay.points.length - 1, kind, label: label.slice(0, 100) });
  }
  sample(now: number, feed: ReplayFeed, receivedAt: number = now) {
    const { player, gameplay } = feed;
    if (
      !feed.connected ||
      !player ||
      !Number.isFinite(receivedAt) ||
      now - receivedAt > 3 * REPLAY_INTERVAL ||
      !validCoordinate(player.x) ||
      !validCoordinate(player.y)
    ) {
      this.interrupted = true;
      return;
    }
    if (this.full || receivedAt === this.lastReceived) return;
    const points = this.replay.points,
      prev = points.at(-1);
    const t = Math.max(0, Math.round(now - this.start));
    if (prev && t - prev.t < REPLAY_INTERVAL - 25) return;
    const x = Math.round(player.x),
      y = Math.round(player.y);
    // A backgrounded tab, reconnection or server reposition starts a new path segment.
    const gap =
      !!prev &&
      (this.interrupted ||
        (this.lastReceived !== null && receivedAt - this.lastReceived > 3 * REPLAY_INTERVAL) ||
        t - prev.t > 3 * REPLAY_INTERVAL ||
        Math.hypot(x - prev.x, y - prev.y) > (t - prev.t) * 1.1 + 30);
    const point = {
      t,
      x,
      y,
      aboard: !!player.passengerId,
      rain: !!(gameplay?.city?.enabled && gameplay.city.rain),
      gap,
    };
    points.push(point);
    const violation = player.lastViolation;
    const recent = gameplay?.summary?.recentTrips ?? [];
    if (prev && !gap) {
      if (player.passengerId && player.passengerId !== this.lastPickup) this.mark('pickup', 'Đón khách lên xe');
      if (violation && violation.tick > this.lastViolation)
        this.mark('incident', `${violationLabels[violation.type]} · ${violation.amount.toLocaleString('vi-VN')}đ`);
      if (districtAt(point).id !== districtAt(prev).id) this.mark('district', districtAt(point).name);
      if (gameplay && this.hadGameplay) {
        if (point.rain !== prev.rain) this.mark('weather', point.rain ? 'Bắt đầu mưa' : 'Trời tạnh');
        for (const trip of [...recent].reverse())
          if (!this.seenTrips.has(trip.id))
            this.mark('delivery', `Trả chuyến · ${trip.fare.total.toLocaleString('vi-VN')}đ`);
      }
    }
    if (gap) this.mark('gap', 'Bắt đầu đoạn tín hiệu mới');
    for (const trip of recent) this.seenTrips.add(trip.id);
    if (violation) this.lastViolation = violation.tick;
    this.hadGameplay = !!gameplay;
    this.lastReceived = receivedAt;
    this.lastPickup = player.passengerId;
    this.interrupted = false;
  }
}

export function decodeReplay(raw: string): Replay | null {
  try {
    const r = JSON.parse(raw);
    if (
      r?.version !== 1 ||
      typeof r.id !== 'string' ||
      !/^[\w-]{1,64}$/.test(r.id) ||
      typeof r.name !== 'string' ||
      r.name.length > 80 ||
      !Number.isSafeInteger(r.startedAt) ||
      r.startedAt < 0 ||
      r.startedAt > 8640000000000000 ||
      !['career', 'sandbox', 'friends'].includes(r.mode) ||
      !Array.isArray(r.points) ||
      !r.points.length ||
      r.points.length > MAX_SAMPLES ||
      !Array.isArray(r.events) ||
      r.events.length > MAX_EVENTS
    )
      return null;
    let last = -1;
    for (const p of r.points) {
      if (
        !p ||
        !Number.isSafeInteger(p.t) ||
        p.t <= last ||
        !validCoordinate(p.x) ||
        !validCoordinate(p.y) ||
        [p.aboard, p.rain, p.gap].some((v) => typeof v !== 'boolean')
      )
        return null;
      last = p.t;
    }
    if (
      !r.events.every(
        (e: ReplayEvent) =>
          e &&
          Object.hasOwn(eventLabels, e.kind) &&
          Number.isInteger(e.sample) &&
          e.sample >= 0 &&
          e.sample < r.points.length &&
          typeof e.label === 'string' &&
          e.label.length <= 100,
      )
    )
      return null;
    return r;
  } catch {
    return null;
  }
}

function keys(storage: Storage) {
  return Array.from({ length: storage.length }, (_, i) => storage.key(i)).filter((key): key is string => key !== null);
}
// A peer may publish an edit after the deleting tab's key scan, before it sees the capture
// disappear. Reconcile against the immutable capture once those storage changes arrive.
function discardOrphanedEdits(storage: Storage, all: string[], onlyId?: string) {
  const existingKeys = new Set(all);
  for (const key of all) {
    if (!key.startsWith(EDIT_PREFIX)) continue;
    const separator = key.endsWith(':name') ? key.length - ':name'.length : key.indexOf(':mark:[', EDIT_PREFIX.length);
    if (separator <= EDIT_PREFIX.length) continue;
    const id = key.slice(EDIT_PREFIX.length, separator);
    if (onlyId !== undefined && id !== onlyId) continue;
    const captureKey = PREFIX + id;
    if (existingKeys.has(captureKey) || storage.getItem(captureKey) !== null) continue;
    try {
      storage.removeItem(key);
    } catch {
      // Readable captures should remain available when the browser disallows storage writes.
    }
  }
}
export function listReplays(storage: Storage): Replay[] {
  const replays: Replay[] = [];
  const all = keys(storage);
  discardOrphanedEdits(storage, all);
  for (const key of all) {
    if (!key.startsWith(PREFIX)) continue;
    let replay = decodeReplay(storage.getItem(key) ?? '');
    if (!replay || key !== PREFIX + replay.id) continue;
    const edits = EDIT_PREFIX + replay.id + ':';
    const name = storage.getItem(edits + 'name');
    if (name !== null) replay.name = name.slice(0, 80);
    for (const k of all) {
      if (!k.startsWith(edits + 'mark:')) continue;
      try {
        const [sample, kind, label] = JSON.parse(k.slice((edits + 'mark:').length));
        if (Number.isInteger(sample) && (kind === 'lap' || kind === 'note') && typeof label === 'string')
          replay = annotate(replay, sample, kind, label);
      } catch {
        /* Ignore unreadable metadata alongside the usable trajectory. */
      }
    }
    replays.push(replay);
  }
  return replays.sort((a, b) => b.startedAt - a.startedAt || b.id.localeCompare(a.id));
}
export function writeReplay(storage: Storage, replay: Replay) {
  if (storage.getItem(PREFIX + replay.id) === null) storage.setItem(PREFIX + replay.id, JSON.stringify(replay));
  for (const old of listReplays(storage).slice(MAX_REPLAYS)) deleteReplay(storage, old.id);
}

export type ReplayEdit =
  { type: 'name'; name: string } | { type: 'mark'; sample: number; kind: 'lap' | 'note'; label: string };
export function applyReplayEdit(replay: Replay, change: ReplayEdit) {
  return change.type === 'name'
    ? { ...replay, name: change.name.trim().slice(0, 80) }
    : annotate(replay, change.sample, change.kind, change.label);
}
// The capture is immutable. Each marker has its own key and the title has one last-writer-wins key.
// An edit racing deletion cannot recreate a missing capture or clobber another tab's marker.
export function editReplay(storage: Storage, id: string, change: ReplayEdit): boolean {
  const raw = storage.getItem(PREFIX + id);
  if (raw === null) {
    discardOrphanedEdits(storage, keys(storage), id);
    return false;
  }
  const edits = EDIT_PREFIX + id + ':';
  const key =
    change.type === 'name'
      ? edits + 'name'
      : edits +
        'mark:' +
        JSON.stringify([change.sample, change.kind, change.label.trim().slice(0, 100) || eventLabels[change.kind]]);
  if (change.type === 'mark') {
    const capture = decodeReplay(raw);
    if (!capture || !Number.isInteger(change.sample) || !capture.points[change.sample])
      throw new Error('Invalid replay marker');
    const slots = MAX_EVENTS - capture.events.length;
    const prefix = edits + 'mark:';
    const existing = keys(storage).filter((k) => k.startsWith(prefix));
    if (existing.length >= slots && !existing.includes(key)) throw new Error('Marker limit reached');
    storage.setItem(key, '1');
    // Two windows can both claim the final slot. Keep the same bounded set from either writer.
    if (existing.length >= slots - 1)
      for (const extra of keys(storage)
        .filter((k) => k.startsWith(prefix))
        .sort()
        .slice(slots))
        storage.removeItem(extra);
  } else storage.setItem(key, change.name.trim().slice(0, 80));
  if (storage.getItem(PREFIX + id) !== null) return true;
  storage.removeItem(key);
  return false;
}
export function deleteReplay(storage: Storage, id: string) {
  storage.removeItem(PREFIX + id);
  discardOrphanedEdits(storage, keys(storage), id);
}
export const isReplayKey = (key: string | null) =>
  key === null || key.startsWith(PREFIX) || key.startsWith(EDIT_PREFIX);
export function annotate(replay: Replay, sample: number, kind: 'lap' | 'note', text: string): Replay {
  const label = text.trim().slice(0, 100) || eventLabels[kind];
  if (
    !replay.points[sample] ||
    replay.events.length >= MAX_EVENTS ||
    replay.events.some((e) => e.kind === kind && e.sample === sample && e.label === label)
  )
    return replay;
  return { ...replay, events: [...replay.events, { sample, kind, label }].sort((a, b) => a.sample - b.sample) };
}
export function speedAt(points: ReplayPoint[], i: number) {
  const p = points[i],
    prev = points[i - 1];
  return !prev || !p || p.gap ? null : (Math.hypot(p.x - prev.x, p.y - prev.y) * 1000) / (p.t - prev.t);
}
export function clipStats(points: ReplayPoint[], start: number, end: number) {
  let distance = 0,
    seconds = 0,
    idle = 0,
    loaded = 0,
    peak = 0;
  for (let i = start + 1; i <= end; i++) {
    const speed = speedAt(points, i);
    if (speed === null) continue;
    const dt = (points[i].t - points[i - 1].t) / 1000;
    distance += speed * dt;
    seconds += dt;
    peak = Math.max(peak, speed);
    if (speed < 3) idle += dt;
    if (points[i - 1].aboard) loaded += dt;
  }
  return { distance, seconds, idle, loaded, peak, average: seconds ? distance / seconds : 0 };
}

export function sampleAt(points: ReplayPoint[], t: number, start = 0, end = points.length - 1) {
  let lo = start,
    hi = end;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (points[mid].t <= t) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}
export function replayCsv(replay: Replay, start: number, end: number) {
  const rows = ['seconds,x_m,y_m,speed_m_s,on_trip,rain,signal_gap'];
  for (let i = start; i <= end; i++) {
    const p = replay.points[i];
    rows.push(
      [
        (p.t - replay.points[start].t) / 1000,
        p.x,
        p.y,
        i > start ? (speedAt(replay.points, i)?.toFixed(1) ?? '') : '',
        +p.aboard,
        +p.rain,
        +p.gap,
      ].join(','),
    );
  }
  return rows.join('\r\n');
}
