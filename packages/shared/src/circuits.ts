import { TICK_RATE } from './constants';
import type { Vector2D } from './types';

export const CIRCUIT_FORMATS = {
  sprint: 'Nước rút',
  endurance: 'Đường trường',
  precision: 'Dừng đúng trạm',
  elimination: 'Đua giới hạn giờ',
  regularity: 'Giữ nhịp',
} as const;
export type CircuitFormat = keyof typeof CIRCUIT_FORMATS;
export const GRID_RADIUS = 65;
export const GRID_COUNTDOWN = 3 * TICK_RATE;
export const SERVICE_TICKS = TICK_RATE;
export const VIOLATION_TICKS = 3 * TICK_RATE;

export interface CircuitCourse {
  day: string;
  format: CircuitFormat;
  reverse: boolean;
  gates: Vector2D[];
  laps: number;
  sectorTargets: number[];
}

export function dailyCircuit(day: string, format: CircuitFormat, reverse: boolean, speed: number): CircuitCourse {
  const index = Math.floor(Date.parse(day + 'T00:00:00Z') / 86400000);
  const dx = (index % 3 === 0 ? 800 : 400) * (index % 2 ? -1 : 1);
  const dy = (index % 5 === 0 ? 800 : 400) * (index % 4 < 2 ? -1 : 1);
  const grid = { x: 2050, y: 2050 };
  const turns = [
    { x: grid.x + dx, y: grid.y },
    { x: grid.x + dx, y: grid.y + dy },
    { x: grid.x, y: grid.y + dy },
  ];
  const gates = [grid, ...(reverse ? turns.reverse() : turns), grid];
  return {
    day,
    format,
    reverse,
    gates,
    laps: format === 'endurance' ? 3 : 1,
    sectorTargets: gates
      .slice(1)
      .map((gate, i) => Math.ceil((Math.hypot(gate.x - gates[i].x, gate.y - gates[i].y) / speed + 2) * TICK_RATE)),
  };
}

export interface CircuitStanding {
  name: string;
  scoreTicks: number;
  splits: number[];
}
export interface CircuitRace {
  course: CircuitCourse;
  phase: 'staging' | 'countdown' | 'racing' | 'finished' | 'eliminated' | 'interrupted';
  gridTick: number;
  startTick: number;
  splits: number[];
  violations: number;
  serviceTicks: number;
  falseStarts: number;
  scoreTicks: number;
  rival: CircuitStanding | null;
}
export interface CircuitState {
  day: string;
  race: CircuitRace | null;
  leaders: CircuitStanding[];
  bestSectors: number[];
}

export function isCircuitActive(phase: CircuitRace['phase']) {
  return phase === 'staging' || phase === 'countdown' || phase === 'racing';
}

export function circuitGate(race: CircuitRace) {
  return race.phase === 'racing' ? race.course.gates[(race.splits.length % 4) + 1] : race.course.gates[0];
}

export function circuitScore(course: CircuitCourse, splits: number[], violations: number) {
  const base =
    course.format === 'regularity'
      ? splits.reduce((sum, tick, i) => sum + Math.abs(tick - (splits[i - 1] ?? 0) - course.sectorTargets[i % 4]), 0)
      : (splits.at(-1) ?? 0);
  return base + violations * VIOLATION_TICKS;
}
