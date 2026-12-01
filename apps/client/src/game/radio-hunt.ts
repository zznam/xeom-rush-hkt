import { LANDMARKS, MAP_SIZE, type Vector2D } from '@xeom-rush/shared';

export type SiteId = (typeof LANDMARKS)[number]['id'];
export type Sensor = 'range' | 'bearing' | 'echo';
export type HuntMode = 'assisted' | 'expert';
export const sites = LANDMARKS;
export const siteFor = (id: SiteId) => sites.find((site) => site.id === id)!;
export const compass = ['Bắc', 'Đông Bắc', 'Đông', 'Đông Nam', 'Nam', 'Tây Nam', 'Tây', 'Tây Bắc'];
export const fieldDistance = (a: Vector2D, b: Vector2D) => Math.hypot(a.x - b.x, a.y - b.y);
export const surveyDay = (time: number) => Math.floor((time + 7 * 3600000) / 86400000);
export const dayLabel = (day: number) => new Date(day * 86400000).toISOString().slice(0, 10);

// One maintenance beacon and three transmitters, each in a different district.
export function edition(day: number) {
  let seed = Math.imul(day, 2654435761) >>> 0;
  const draw = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * n);
  };
  const districts = Array.from(new Set(sites.map((s) => s.district)));
  const order = Array.from({ length: 4 }, () => {
    const district = districts.splice(draw(districts.length), 1)[0];
    const choices = sites.filter((s) => s.district === district);
    return choices[draw(choices.length)].id;
  });
  return { beacon: order[0], targets: order.slice(1) };
}
export interface Reading {
  kind: Sensor;
  at: Vector2D;
  previous: Vector2D | null;
  precision: number;
  value: number;
}
interface Leg {
  readings: Reading[];
  marked: SiteId[];
  rejected: SiteId[];
  pin: SiteId | null;
  tuned: boolean;
  visitedBeacon: boolean;
  hint: boolean;
  assisted: boolean;
}
const freshLeg = (): Leg => ({
  readings: [],
  marked: [],
  rejected: [],
  pin: null,
  tuned: false,
  visitedBeacon: false,
  hint: false,
  assisted: false,
});
export interface FieldRun {
  day: number;
  mode: HuntMode;
  battery: number;
  stage: number;
  leg: Leg;
  reports: { target: SiteId; points: number; readings: number; misses: number; assisted: boolean }[];
}
export interface FieldResult {
  day: number;
  mode: HuntMode;
  points: number;
  reports: FieldRun['reports'];
}
export interface FieldBook {
  revision: number;
  run: FieldRun | null;
  results: FieldResult[];
}
export const emptyFieldBook = (): FieldBook => ({ revision: 0, run: null, results: [] });
export type FieldAction =
  | { type: 'start'; mode: HuntMode; day: number }
  | { type: 'scan'; sensor: Sensor; at: Vector2D }
  | { type: 'calibrate' | 'verify'; at: Vector2D }
  | { type: 'pin' | 'mark'; site: SiteId }
  | { type: 'hint' | 'intersect' | 'abandon' };

export function bearing(a: Vector2D, b: Vector2D) {
  const angle = Math.atan2(b.x - a.x, a.y - b.y);
  return (Math.round(angle / (Math.PI / 4)) + 8) % 8;
}
export function measure(site: Vector2D, r: Omit<Reading, 'value'>) {
  const distance = fieldDistance(r.at, site);
  if (r.kind === 'range') return Math.floor(distance / r.precision);
  if (r.kind === 'bearing') return distance < 25 ? -1 : bearing(r.at, site);
  const delta = distance - fieldDistance(r.previous!, site);
  return Math.abs(delta) < r.precision ? 0 : Math.sign(delta);
}
export function describeReading(r: Reading) {
  if (r.kind === 'range') return `${r.value * r.precision}–${(r.value + 1) * r.precision} m`;
  if (r.kind === 'bearing') return r.value < 0 ? 'Ngay tại nguồn' : compass[r.value];
  return ['Gần hơn', 'Gần như ngang nhau', 'Xa hơn'][r.value + 1];
}
export function possible(run: FieldRun) {
  const { beacon, targets } = edition(run.day);
  const oldDistricts = [beacon, ...targets.slice(0, run.stage)].map((id) => siteFor(id).district);
  const district = siteFor(targets[run.stage]).district;
  return sites.filter(
    (s) =>
      s.id !== beacon &&
      !oldDistricts.includes(s.district) &&
      !run.leg.rejected.includes(s.id) &&
      (!run.leg.hint || s.district === district) &&
      run.leg.readings.every((r) => measure(s, r) === r.value),
  );
}
const spread = (readings: Reading[], at: Vector2D, distance: number) =>
  readings.every((r) => fieldDistance(r.at, at) >= distance);
// Minimize the largest group still indistinguishable after a range reading.
export function recommendStation(run: FieldRun) {
  const candidates = possible(run);
  if (candidates.length < 2) return null;
  const ranked = sites
    .filter((s) => spread(run.leg.readings, s, 150))
    .map((site) => {
      const groups = new Map<number, number>();
      for (const candidate of candidates) {
        const value = measure(candidate, {
          at: site,
          kind: 'range',
          precision: run.leg.tuned ? 100 : 500,
          previous: null,
        });
        groups.set(value, (groups.get(value) ?? 0) + 1);
      }
      return {
        site,
        largest: Math.max(...groups.values()),
        collisionScore: [...groups.values()].reduce((sum, n) => sum + n * n, 0),
      };
    });
  return ranked.sort((a, b) => a.largest - b.largest || a.collisionScore - b.collisionScore)[0] ?? null;
}
const budget = (mode: HuntMode) => (mode === 'expert' ? 7 : 11);
export function applyField(book: FieldBook, action: FieldAction): FieldBook {
  const next = structuredClone(book);
  next.revision++;
  if (action.type === 'start') {
    if (next.run) throw new Error('Hãy kết thúc hồ sơ đang mở.');
    if (!Number.isInteger(action.day) || action.day < 0 || action.day > 100000)
      throw new Error('Mã ngày không hợp lệ.');
    next.run = {
      day: action.day,
      mode: action.mode,
      stage: 0,
      battery: budget(action.mode),
      leg: freshLeg(),
      reports: [],
    };
    return next;
  }
  const run = next.run;
  if (!run) throw new Error('Chưa mở hồ sơ dò sóng.');
  const { beacon, targets } = edition(run.day),
    target = siteFor(targets[run.stage]),
    leg = run.leg;
  const pay = (n: number) => {
    if (run.battery < n) throw new Error('Không đủ pin. Dùng phép đo vọng hoặc ghé trạm hiệu chuẩn.');
    run.battery -= n;
  };
  if ('at' in action && ![action.at.x, action.at.y].every((v) => Number.isFinite(v) && v >= 0 && v <= MAP_SIZE))
    throw new Error('Vị trí chưa hợp lệ.');
  switch (action.type) {
    case 'abandon':
      next.run = null;
      break;
    case 'pin':
      leg.pin = leg.pin === action.site ? null : action.site;
      break;
    case 'mark':
      leg.marked = leg.marked.includes(action.site)
        ? leg.marked.filter((s) => s !== action.site)
        : [...leg.marked, action.site];
      break;
    case 'hint':
      if (leg.hint) throw new Error('Đã giải mã quận.');
      pay(3);
      leg.hint = true;
      break;
    case 'intersect':
      if (leg.assisted || !leg.readings.length) throw new Error('Cần số đo mới để phân tích.');
      if (run.mode === 'expert') throw new Error('Hồ sơ chuyên gia dùng đối chiếu thủ công.');
      pay(2);
      leg.assisted = true;
      break;
    case 'calibrate':
      if (leg.visitedBeacon || fieldDistance(action.at, siteFor(beacon)) > 85)
        throw new Error('Đến trạm hiệu chuẩn. Mỗi nguồn được nạp một lần.');
      run.battery = Math.min(budget(run.mode), run.battery + 4);
      leg.tuned = true;
      leg.visitedBeacon = true;
      break;
    case 'scan': {
      const previous = leg.readings.at(-1)?.at ?? null;
      if (leg.readings.length >= 12) throw new Error('Nhật ký đã đủ 12 số đo.');
      if (action.sensor === 'echo' && (!previous || fieldDistance(previous, action.at) < 250))
        throw new Error('Lái ít nhất 250 m từ điểm đo trước để so độ vọng.');
      if (leg.readings.some((r) => r.kind === action.sensor && fieldDistance(r.at, action.at) < 150))
        throw new Error('Đổi điểm đo ít nhất 150 m.');
      pay(action.sensor === 'echo' ? 0 : action.sensor === 'range' ? 1 : 2);
      const reading: Reading = {
        kind: action.sensor,
        at: { x: Math.round(action.at.x), y: Math.round(action.at.y) },
        previous,
        precision: action.sensor === 'range' ? (leg.tuned ? 100 : 500) : 100,
        value: 0,
      };
      reading.value = measure(target, reading);
      leg.readings.push(reading);
      if (action.sensor === 'range') leg.tuned = false;
      break;
    }
    case 'verify': {
      if (!leg.pin || fieldDistance(action.at, siteFor(leg.pin)) > 85)
        throw new Error('Ghim một địa danh và đến trong 85 m để thu nguồn.');
      if (!leg.readings.some((r, i) => leg.readings.slice(i + 1).some((s) => fieldDistance(r.at, s.at) >= 250)))
        throw new Error('Cần hai vị trí đo cách nhau ít nhất 250 m.');
      if (leg.rejected.includes(leg.pin)) throw new Error('Địa danh này đã được kiểm tra.');
      if (leg.pin !== target.id) {
        leg.rejected.push(leg.pin);
        leg.pin = null;
        run.battery = Math.max(0, run.battery - 2);
        break;
      }
      const assisted = leg.assisted || leg.hint;
      run.reports.push({
        target: target.id,
        points: Math.max(
          10,
          100 + run.battery * 3 - leg.readings.length * 2 - leg.rejected.length * 12 - (assisted ? 16 : 0),
        ),
        readings: leg.readings.length,
        misses: leg.rejected.length,
        assisted,
      });
      run.stage++;
      if (run.stage === targets.length) {
        const result = {
          day: run.day,
          mode: run.mode,
          points: run.reports.reduce((sum, r) => sum + r.points, 0),
          reports: run.reports,
        };
        next.results = [result, ...next.results].slice(0, 12);
        next.run = null;
      } else {
        run.leg = freshLeg();
        run.battery = budget(run.mode);
      }
      break;
    }
  }
  return next;
}
