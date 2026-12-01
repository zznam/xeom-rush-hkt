import {
  CITY_MAP,
  LANDMARKS,
  MOTORBIKE_SPEED,
  StreetNavigator,
  advanceStreetRoute,
  movementConditions,
  type Building,
  type Vector2D,
} from '@xeom-rush/shared';

export type StopId = (typeof LANDMARKS)[number]['id'];
export type RouteStop = Vector2D & { id: string; name: string };
export type RouteDraft = {
  stops: StopId[];
  loop: boolean;
  avoidWorks: boolean;
  distanceLimit: number;
  timeLimit: number;
};
export const emptyRoute: RouteDraft = { stops: [], loop: false, avoidWorks: false, distanceLimit: 0, timeLimit: 0 };
const byId = new Map<StopId, RouteStop>(LANDMARKS.map((stop) => [stop.id, stop]));

export function readRouteDraft(raw: string): RouteDraft {
  try {
    const value = JSON.parse(raw);
    if (value?.version !== 1 || !Array.isArray(value.stops)) return emptyRoute;
    const limit = (n: unknown, max: number) =>
      typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.min(max, Math.floor(n)) : 0;
    return {
      stops: [...new Set<StopId>(value.stops.filter((id: StopId) => byId.has(id)))],
      loop: value.loop === true,
      avoidWorks: value.avoidWorks === true,
      distanceLimit: limit(value.distanceLimit, 100000),
      timeLimit: limit(value.timeLimit, 3600),
    };
  } catch {
    return emptyRoute;
  }
}

export function stopById(id: StopId) {
  return byId.get(id)!;
}

export function routeTargets(stops: StopId[], origin: Vector2D, loop: boolean): RouteStop[] {
  const targets = stops.map(stopById);
  if (loop && targets.length) targets.push({ id: 'start', name: 'Điểm xuất phát', x: origin.x, y: origin.y });
  return targets;
}

export function pathLength(path: Vector2D[]) {
  return path.reduce((sum, p, i) => sum + (i ? Math.hypot(p.x - path[i - 1].x, p.y - path[i - 1].y) : 0), 0);
}

export class RouteRoads {
  private navigator: StreetNavigator | undefined;
  private legs = new Map<string, { path: Vector2D[]; distance: number }>();
  readonly closures: Building[];
  constructor(closure?: Building) {
    this.closures = closure ? [closure] : [];
  }
  path(from: Vector2D, to: Vector2D) {
    this.navigator ??= new StreetNavigator(this.closures);
    return this.navigator.route(from, to);
  }
  // Reuse graph searches while editing, keyed by coordinates because the loop endpoint is the rider's start.
  leg(from: Vector2D, to: Vector2D) {
    const key = `${from.x},${from.y}:${to.x},${to.y}`;
    let leg = this.legs.get(key);
    if (!leg) {
      const path = this.path(from, to);
      leg = { path, distance: path.length ? pathLength(path) : Infinity };
      if (this.legs.size >= 256) this.legs.clear();
      this.legs.set(key, leg);
    }
    return leg;
  }
}

export function previewRoute(roads: RouteRoads, origin: Vector2D, targets: RouteStop[]) {
  const legs = targets.map((target, i) => ({ ...roads.leg(i === 0 ? origin : targets[i - 1], target), target }));
  return { legs, distance: legs.reduce((sum, leg) => sum + leg.distance, 0) };
}

export function cruisingSpeed(rain: boolean, speed = MOTORBIKE_SPEED) {
  return speed * movementConditions(rain).speed;
}

export function allowedDistance(draft: RouteDraft, speed: number) {
  return Math.min(draft.distanceLimit || Infinity, draft.timeLimit ? draft.timeLimit * speed : Infinity);
}

// Held–Karp over the twelve atlas landmarks. When constrained, prefer more visits, then less road distance.
export function sequenceStops(roads: RouteRoads, origin: Vector2D, stops: StopId[], loop: boolean, limit = Infinity) {
  const n = stops.length;
  if (!n) return [];
  const targets = stops.map(stopById);
  const onward = targets.map((a, i) => targets.map((b, j) => (i === j ? 0 : roads.leg(a, b).distance)));
  const returning = targets.map((target) => (loop ? roads.leg(target, origin).distance : 0));
  const masks = 1 << n;
  const costs = new Float64Array(masks * n).fill(Infinity);
  const previous = new Int8Array(masks * n).fill(-1);
  const sizes = new Uint8Array(masks);
  targets.forEach((target, i) => {
    costs[(1 << i) * n + i] = roads.leg(origin, target).distance;
  });
  let bestMask = 0,
    bestEnd = -1,
    bestDistance = Infinity;
  for (let mask = 1; mask < masks; mask++) {
    sizes[mask] = sizes[mask >> 1] + (mask & 1);
    for (let end = 0; end < n; end++) {
      const cost = costs[mask * n + end];
      if (!Number.isFinite(cost) || cost > limit) continue;
      const total = cost + returning[end];
      if (
        Number.isFinite(total) &&
        total <= limit &&
        (sizes[mask] > sizes[bestMask] || (sizes[mask] === sizes[bestMask] && total < bestDistance))
      ) {
        bestMask = mask;
        bestEnd = end;
        bestDistance = total;
      }
      for (let next = 0; next < n; next++) {
        if (mask & (1 << next)) continue;
        const index = (mask | (1 << next)) * n + next;
        const distance = cost + onward[end][next];
        if (distance < costs[index]) {
          costs[index] = distance;
          previous[index] = end;
        }
      }
    }
  }
  const result: StopId[] = [];
  while (bestEnd !== -1) {
    result.push(stops[bestEnd]);
    const prev = previous[bestMask * n + bestEnd];
    bestMask ^= 1 << bestEnd;
    bestEnd = prev;
  }
  return result.reverse();
}

export function routeCrossings(legs: ReturnType<typeof previewRoute>['legs']) {
  const crossings = new Set<string>();
  let lights = 0,
    crosswalks = 0;
  for (const { path } of legs) {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i],
        dx = b.x - a.x,
        dy = b.y - a.y;
      for (const feature of CITY_MAP.features) {
        if (feature.kind === 'roundabout' || crossings.has(feature.id)) continue;
        const t = Math.max(
          0,
          Math.min(1, ((feature.x - a.x) * dx + (feature.y - a.y) * dy) / (dx * dx + dy * dy || 1)),
        );
        if (Math.hypot(feature.x - a.x - t * dx, feature.y - a.y - t * dy) > 40) continue;
        crossings.add(feature.id);
        if (feature.kind === 'light') lights++;
        else crosswalks++;
      }
    }
  }
  return { lights, crosswalks };
}

export type RidePlan = {
  targets: RouteStop[];
  index: number;
  skipped: string[];
  paused: boolean;
  path: Vector2D[];
  sample: Vector2D | null;
  roads: RouteRoads | null;
};

export function startPlan(targets: RouteStop[]): RidePlan {
  return { targets, index: 0, skipped: [], paused: false, path: [], sample: null, roads: null };
}

export function nextStop(run: RidePlan, skip = false): RidePlan {
  const target = run.targets[run.index];
  if (!target) return run;
  return {
    ...run,
    index: run.index + 1,
    skipped: skip ? [...run.skipped, target.id] : run.skipped,
    sample: null,
    path: [],
  };
}

export function trackRide(run: RidePlan, position: Vector2D, roads: RouteRoads): RidePlan {
  const target = run.targets[run.index];
  if (!target || run.paused) return run;
  if (Math.hypot(position.x - target.x, position.y - target.y) < 80) return nextStop(run);
  if (roads === run.roads && run.sample && Math.hypot(position.x - run.sample.x, position.y - run.sample.y) < 12)
    return run;
  const trimmed = roads === run.roads ? advanceStreetRoute(position, run.path, roads.closures) : null;
  return { ...run, roads, sample: position, path: trimmed ?? roads.path(position, target) };
}

const directions = ['Đông', 'Đông Nam', 'Nam', 'Tây Nam', 'Tây', 'Tây Bắc', 'Bắc', 'Đông Bắc'];
export function nextInstruction(path: Vector2D[]) {
  const point = path.find((p) => Math.hypot(p.x - path[0].x, p.y - path[0].y) > 1);
  if (!point) return '';
  const dx = point.x - path[0].x,
    dy = point.y - path[0].y;
  const octant = (Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) + 8) % 8;
  return `Đi về ${directions[octant]} · ${Math.ceil(Math.hypot(dx, dy))} m`;
}
