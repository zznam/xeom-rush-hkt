import {
  CIRCUIT_FORMATS,
  GRID_COUNTDOWN,
  GRID_RADIUS,
  SERVICE_TICKS,
  circuitGate,
  isCircuitActive,
  type GameRules,
  circuitScore,
  dailyCircuit,
  type CircuitFormat,
  type CircuitRace,
  type CircuitStanding,
  type CircuitState,
  type Vector2D,
} from '@xeom-rush/shared';

interface Entry {
  owner: string;
  key: string;
  race: CircuitRace;
  previousPosition?: Vector2D;
}
interface Board {
  standings: (CircuitStanding & { owner: string })[];
  bestSectors: number[];
}

// Fares, passenger spawning and cash penalties do not change circuit movement or timing.
function drivingConditions(rules: GameRules) {
  return [
    rules.speed,
    rules.driverCollisions,
    rules.greenSeconds,
    rules.yellowSeconds,
    rules.pedestriansPerCrosswalk,
  ].join('/');
}

export class CircuitMeet {
  private entries = new Map<string, Entry>();
  private boards = new Map<string, Board>();

  start(id: string, owner: string, day: string, format: string, reverse: boolean, rules: GameRules) {
    if (!Object.hasOwn(CIRCUIT_FORMATS, format) || this.isActive(id)) return false;
    const key = [day, format, reverse, drivingConditions(rules)].join('/');
    const leader = this.boards.get(key)?.standings[0];
    this.entries.set(id, {
      owner,
      key,
      race: {
        course: dailyCircuit(day, format as CircuitFormat, reverse, rules.speed),
        phase: 'staging',
        gridTick: 0,
        startTick: 0,
        splits: [],
        serviceTicks: 0,
        violations: 0,
        falseStarts: 0,
        scoreTicks: 0,
        rival: leader ? { name: leader.name, splits: [...leader.splits], scoreTicks: leader.scoreTicks } : null,
      },
    });
    return true;
  }

  leave(id: string) {
    this.entries.delete(id);
  }
  isActive(id: string) {
    const race = this.entries.get(id)?.race;
    return !!race && isCircuitActive(race.phase);
  }

  updateRules(previous: GameRules, next: GameRules) {
    if (drivingConditions(previous) === drivingConditions(next)) return;
    for (const { race } of this.entries.values()) {
      if (isCircuitActive(race.phase)) race.phase = 'interrupted';
    }
  }

  violation(id: string) {
    const race = this.entries.get(id)?.race;
    if (race?.phase === 'racing') race.violations++;
  }

  advance(id: string, name: string, position: Vector2D, tick: number) {
    const entry = this.entries.get(id);
    if (!entry || !this.isActive(id)) return;
    const { race } = entry;
    const gate = circuitGate(race);
    const atGate = Math.hypot(position.x - gate.x, position.y - gate.y) <= GRID_RADIUS;
    if (race.phase === 'staging') {
      if (atGate) {
        race.phase = 'countdown';
        race.gridTick = tick;
      }
      return;
    }
    if (race.phase === 'countdown') {
      if (!atGate) {
        race.falseStarts++;
        race.phase = 'staging';
      } else if (tick - race.gridTick >= GRID_COUNTDOWN) {
        race.phase = 'racing';
        race.startTick = tick;
      }
      return;
    }
    const elapsed = tick - race.startTick;
    const sectorTime = elapsed - (race.splits.at(-1) ?? 0);
    if (race.course.format === 'elimination' && sectorTime > 2 * race.course.sectorTargets[race.splits.length % 4]) {
      race.phase = 'eliminated';
      return;
    }
    if (race.course.format === 'precision') {
      const stationary =
        entry.previousPosition &&
        Math.hypot(position.x - entry.previousPosition.x, position.y - entry.previousPosition.y) < 0.5;
      entry.previousPosition = { x: position.x, y: position.y };
      race.serviceTicks = atGate && stationary ? race.serviceTicks + 1 : 0;
      if (race.serviceTicks < SERVICE_TICKS) return;
    }
    if (!atGate) return;
    race.serviceTicks = 0;
    race.splits.push(elapsed);
    if (race.splits.length === 4 * race.course.laps) {
      race.phase = 'finished';
      race.scoreTicks = circuitScore(race.course, race.splits, race.violations);
      this.finish(entry, name);
    }
  }

  private finish({ owner, key, race }: Entry, name: string) {
    const board = this.boards.get(key) ?? { standings: [], bestSectors: [] };
    const standing = { owner, name, scoreTicks: race.scoreTicks, splits: [...race.splits] };
    const previous = board.standings.find((s) => s.owner === owner);
    if (!previous || standing.scoreTicks < previous.scoreTicks) {
      board.standings = [...board.standings.filter((s) => s.owner !== owner), standing]
        .sort((a, b) => a.scoreTicks - b.scoreTicks)
        .slice(0, 10);
    }
    race.splits.forEach((split, i) => {
      const sector = split - (race.splits[i - 1] ?? 0);
      board.bestSectors[i] = Math.min(board.bestSectors[i] ?? Infinity, sector);
    });
    this.boards.set(key, board);
    // Bound retained daily classifications even when the city stays online indefinitely.
    if (this.boards.size > 32) this.boards.delete(this.boards.keys().next().value!);
  }

  view(id: string, day: string): CircuitState {
    const entry = this.entries.get(id);
    const board = entry && this.boards.get(entry.key);
    return {
      day,
      race: entry?.race ?? null,
      bestSectors: board?.bestSectors ?? [],
      leaders: board?.standings.map(({ name, scoreTicks, splits }) => ({ name, scoreTicks, splits })) ?? [],
    };
  }
}
