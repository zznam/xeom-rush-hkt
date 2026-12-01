export const STATIONS = [
  { name: 'Bến xe', x: 1, y: 2 },
  { name: 'Chợ hoa', x: 3, y: 1 },
  { name: 'Thư viện', x: 5, y: 1 },
  { name: 'Ga trung tâm', x: 5, y: 3 },
  { name: 'Văn phòng', x: 8, y: 2 },
  { name: 'Bệnh viện', x: 2, y: 4 },
  { name: 'Bến phà', x: 7, y: 4 },
  { name: 'Sân vận động', x: 9, y: 5 },
] as const;
export const LINES = ['Lá', 'Cam', 'Tím'] as const;
export const COLORS = ['#196747', '#b1481e', '#694391'];
export const WINDOWS = ['Sáng', 'Trưa', 'Chiều'] as const;
export const WEEK = 7;
const NATURAL_RAMPS = [0, 3, 5];
export type Policy = 'fair' | 'essential';
export interface TransitLine {
  stops: number[];
  vehicles: number;
  oneWay: boolean;
  loop: boolean;
  skip: number | null;
}
export interface Layout {
  lines: TransitLine[];
  hubs: number[];
  ramps: number[];
  policy: Policy;
}
export interface Demand {
  from: number;
  to: number;
  count: number;
  accessible: boolean;
  limit: number;
}
export interface Window {
  demands: Demand[];
  works: string | null;
  rain: boolean;
}
export interface Board {
  day: string;
  budget: number;
  windows: Window[];
}
export const dayKey = (when = Date.now()) => new Date(when + 7 * 3600000).toISOString().slice(0, 10);
export function recentDays(now = Date.now()) {
  return Array.from({ length: WEEK }, (_, i) => dayKey(now - i * 86400000));
}
export const corridor = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
const bridge = (a: number, b: number) => STATIONS[a].x <= 5 !== STATIONS[b].x <= 5;
function streetTime(a: number, b: number) {
  return Math.ceil(Math.hypot(STATIONS[a].x - STATIONS[b].x, STATIONS[a].y - STATIONS[b].y));
}
export function makeBoard(day: string): Board {
  let seed = Number(day.replaceAll('-', '')) || 1;
  const pick = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 2 ** 32) * n);
  };
  const places = [0, 1, 2, 4, 6, 7];
  for (let i = places.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    [places[i], places[j]] = [places[j], places[i]];
  }
  const [a, b, c, d, e, f] = places;
  const pairs = [
    [
      [a, 3],
      [b, d],
      [c, 5],
      [e, f],
    ],
    [
      [3, b],
      [f, a],
      [5, d],
      [e, c],
    ],
    [
      [3, a],
      [d, b],
      [e, 5],
      [f, c],
    ],
  ];
  const closed = [corridor(b, d), corridor(f, a), corridor(e, c)][pick(3)];
  return {
    day,
    budget: 86 + pick(9),
    windows: pairs.map((rows, w) => ({
      works: w === 1 ? closed : null,
      rain: w === 2,
      demands: rows.map(([from, to], i) => ({
        from,
        to,
        count: 4 + pick(4),
        accessible: i === 2,
        limit: 21 + pick(7),
      })),
    })),
  };
}
export const blankLayout = (): Layout => ({
  lines: LINES.map(() => ({ stops: [], vehicles: 1, oneWay: false, loop: false, skip: null })),
  hubs: [],
  ramps: [],
  policy: 'fair',
});
export const stepFree = (plan: Layout, s: number) => NATURAL_RAMPS.includes(s) || plan.ramps.includes(s);
function tracks(line: TransitLine): [number, number][] {
  const stops = line.stops;
  const result = stops.slice(1).map((s, i) => [stops[i], s] as [number, number]);
  if (line.loop && stops.length > 2) result.push([stops.at(-1)!, stops[0]]);
  return result;
}
export function layoutCost(plan: Layout) {
  const corridors = new Set<string>();
  let construction = 0,
    service = 0;
  for (const l of plan.lines) {
    const edges = tracks(l);
    if (!edges.length) continue;
    service += l.vehicles * (l.oneWay ? 2 : 4);
    for (const [a, b] of edges) {
      const id = corridor(a, b);
      if (corridors.has(id)) continue;
      corridors.add(id);
      construction += streetTime(a, b) + 1 + (bridge(a, b) ? 3 : 0);
    }
  }
  const access = plan.hubs.length * 4 + plan.ramps.length * 3;
  return { construction, service, access, total: construction + service + access };
}
export type Edit =
  | { type: 'append' | 'remove'; line: number; station: number }
  | { type: 'reverse' | 'oneWay' | 'loop'; line: number }
  | { type: 'vehicles'; line: number; count: number }
  | { type: 'express'; line: number; station: number | null }
  | { type: 'hub' | 'ramp'; station: number }
  | { type: 'policy'; policy: Policy };
const valid = (s: number) => Number.isInteger(s) && s >= 0 && s < STATIONS.length;
export function editLayout(source: Layout, action: Edit): Layout {
  const result = structuredClone(source);
  if ('station' in action && action.station !== null && !valid(action.station)) throw Error('Trạm không hợp lệ.');
  if (action.type === 'hub' || action.type === 'ramp') {
    if (action.type === 'ramp' && NATURAL_RAMPS.includes(action.station)) throw Error('Trạm này đã có lối tiếp cận.');
    const key = action.type === 'hub' ? 'hubs' : 'ramps';
    result[key] = result[key].includes(action.station)
      ? result[key].filter((s) => s !== action.station)
      : [...result[key], action.station];
    return result;
  }
  if (action.type === 'policy') {
    result.policy = action.policy;
    return result;
  }
  if (!('line' in action)) return result;
  const line = result.lines[action.line];
  if (!line) throw Error('Tuyến không hợp lệ.');
  switch (action.type) {
    case 'append':
      if (line.stops.includes(action.station)) throw Error('Trạm đã có trên tuyến.');
      line.stops.push(action.station);
      break;
    case 'remove':
      line.stops = line.stops.filter((s) => s !== action.station);
      if (line.skip === action.station) line.skip = null;
      if (line.stops.length < 3) line.loop = false;
      break;
    case 'reverse':
      line.stops.reverse();
      break;
    case 'oneWay':
      line.oneWay = !line.oneWay;
      break;
    case 'loop':
      if (line.stops.length < 3) throw Error('Cần ba trạm để chạy vòng.');
      line.loop = !line.loop;
      break;
    case 'vehicles':
      if (!Number.isInteger(action.count) || action.count < 1 || action.count > 3)
        throw Error('Mỗi tuyến dùng từ 1 đến 3 xe.');
      line.vehicles = action.count;
      break;
    case 'express':
      if (action.station !== null && !line.stops.slice(1, -1).includes(action.station))
        throw Error('Chọn trạm giữa tuyến để chạy nhanh.');
      line.skip = action.station;
      break;
  }
  if (line.skip !== null && !line.stops.slice(1, -1).includes(line.skip)) line.skip = null;
  return result;
}
interface Ride {
  from: number;
  to: number;
  line: number;
  time: number;
  tracks: string[];
}
const trackKey = (line: number, a: number, b: number) => `${line}:${a}>${b}`;
function serviceGraph(plan: Layout, period: Window) {
  const rides: Ride[][] = STATIONS.map(() => []);
  const capacity = new Map<string, number>();
  plan.lines.forEach((line, id) => {
    if (line.stops.length < 2) return;
    const forward = line.loop ? [...line.stops, line.stops[0]] : line.stops;
    for (const stops of line.oneWay ? [forward] : [forward, [...forward].reverse()]) {
      let from = stops[0],
        segment: string[] = [],
        time = 0,
        blocked = false;
      for (let i = 1; i < stops.length; i++) {
        const a = stops[i - 1],
          b = stops[i],
          key = trackKey(id, a, b);
        capacity.set(key, line.vehicles * 4);
        blocked ||= corridor(a, b) === period.works;
        time += streetTime(a, b) + (period.rain && bridge(a, b) ? 2 : 0);
        segment.push(key);
        if (b === line.skip) continue;
        if (!blocked) rides[from].push({ from, to: b, line: id, time: time + 1, tracks: segment });
        from = b;
        segment = [];
        time = 0;
        blocked = false;
      }
    }
  });
  return { rides, capacity };
}
function itinerary(
  plan: Layout,
  demand: Demand,
  graph: ReturnType<typeof serviceGraph>,
  remaining: Map<string, number> | null,
) {
  type Path = { at: number; line: number; minutes: number; legs: Ride[] };
  const pending: Path[] = [{ at: demand.from, line: -1, minutes: 0, legs: [] }],
    best = new Map<string, number>();
  while (pending.length) {
    pending.sort((a, b) => a.minutes - b.minutes);
    const current = pending.shift()!;
    const state = `${current.at}:${current.line}`;
    if ((best.get(state) ?? Infinity) <= current.minutes) continue;
    best.set(state, current.minutes);
    if (current.at === demand.to) return current;
    for (const leg of graph.rides[current.at]) {
      const changing = current.line !== leg.line,
        transfer = current.line !== -1 && changing;
      if (transfer && (!plan.hubs.includes(current.at) || (demand.accessible && !stepFree(plan, current.at)))) continue;
      if (remaining && leg.tracks.some((key) => (remaining.get(key) ?? 0) <= 0)) continue;
      const minutes =
        current.minutes + leg.time + (changing ? 5 - plan.lines[leg.line].vehicles : 0) + (transfer ? 2 : 0);
      if ((best.get(`${leg.to}:${leg.line}`) ?? Infinity) > minutes)
        pending.push({ at: leg.to, line: leg.line, minutes, legs: [...current.legs, leg] });
    }
  }
  return null;
}
export type Miss = 'access' | 'connection' | 'late' | 'full';
export const missLabels: Record<Miss, string> = {
  access: 'Thiếu lối tiếp cận',
  connection: 'Không có đường nối',
  late: 'Quá giờ đến',
  full: 'Hết chỗ đúng giờ',
};
export interface Flow {
  served: number;
  miss: Partial<Record<Miss, number>>;
  route: Ride[];
  time: number;
}
export function runWindow(plan: Layout, period: Window) {
  const graph = serviceGraph(plan, period),
    remaining = new Map(graph.capacity);
  const flows: Flow[] = period.demands.map(() => ({ served: 0, miss: {}, route: [], time: 0 }));
  const queue = period.demands.map((d, i) => ({ i, amount: d.count }));
  if (plan.policy === 'essential')
    queue.sort((a, b) => Number(period.demands[b.i].accessible) - Number(period.demands[a.i].accessible));
  let total = 0,
    served = 0,
    accessible = 0,
    travel = 0;
  const baselines = period.demands.map((d) => itinerary(plan, d, graph, null));
  const missingRamp = period.demands.map(
    (d, i) => d.accessible && !baselines[i] && !!itinerary(plan, { ...d, accessible: false }, graph, null),
  );
  const take = (i: number) => {
    const d = period.demands[i],
      flow = flows[i],
      base = baselines[i];
    total++;
    let why: Miss | null = null;
    if (d.accessible && (!stepFree(plan, d.from) || !stepFree(plan, d.to))) why = 'access';
    else if (!base) why = missingRamp[i] ? 'access' : 'connection';
    else if (base.minutes > d.limit) why = 'late';
    else {
      const path = itinerary(plan, d, graph, remaining);
      if (!path || path.minutes > d.limit) why = 'full';
      else {
        for (const leg of path.legs) for (const key of leg.tracks) remaining.set(key, remaining.get(key)! - 1);
        flow.served++;
        flow.route = path.legs;
        flow.time = path.minutes;
        served++;
        travel += path.minutes;
        if (d.accessible) accessible++;
      }
    }
    if (why) flow.miss[why] = (flow.miss[why] ?? 0) + 1;
  };
  if (plan.policy === 'essential') for (const q of queue) for (let j = 0; j < q.amount; j++) take(q.i);
  else
    for (let j = 0; j < Math.max(...queue.map((q) => q.amount)); j++)
      for (const q of queue) if (j < q.amount) take(q.i);
  const loads = [...remaining]
    .map(([track, left]) => ({ track, capacity: graph.capacity.get(track)!, used: graph.capacity.get(track)! - left }))
    .filter((s) => s.used > 0)
    .sort((a, b) => b.used / b.capacity - a.used / a.capacity || a.track.localeCompare(b.track));
  return { flows, total, served, accessible, travel, loads };
}
export function assess(board: Board, plan: Layout) {
  const windows = board.windows.map((w) => runWindow(plan, w)),
    total = windows.reduce((s, w) => s + w.total, 0),
    served = windows.reduce((s, w) => s + w.served, 0);
  const accessible = windows.reduce((s, w) => s + w.accessible, 0),
    accessGoal = board.windows.reduce(
      (s, w) => s + w.demands.filter((d) => d.accessible).reduce((v, d) => v + d.count, 0),
      0,
    );
  const cost = layoutCost(plan).total,
    rate = Math.floor((100 * served) / total),
    accessRate = Math.floor((100 * accessible) / accessGoal);
  return {
    windows,
    total,
    served,
    accessible,
    cost,
    rate,
    accessRate,
    win: cost <= board.budget && rate >= 45 && accessRate >= 30,
    score: !served
      ? 0
      : served * 10 +
        accessible * 5 +
        Math.max(0, board.budget - cost) -
        Math.floor(windows.reduce((s, w) => s + w.travel, 0) / served),
  };
}
