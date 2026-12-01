import { TICK_RATE } from './constants';
export const SHUTTLE_HEADWAY = 18 * TICK_RATE;
export const SHUTTLE_RADIUS = 55;
export const SHUTTLE_DWELL = TICK_RATE;
export const SHUTTLE_STOPS = [
  { name: 'Bến trung tâm', x: 2050, y: 2250 },
  { name: 'Chợ sáng', x: 1650, y: 2050 },
  { name: 'Ga giao tuyến', x: 2050, y: 1850 },
  { name: 'Công viên nhỏ', x: 2450, y: 1850 },
  { name: 'Bến ven sông', x: 2450, y: 2250 },
  { name: 'Bưu cục', x: 2050, y: 2650 },
] as const;
export const SHUTTLE_LINES = [
  { name: 'Tuyến Chợ – Bờ sông', stops: [0, 1, 2, 3, 4] },
  { name: 'Tuyến Bưu cục – Công viên', stops: [5, 0, 2, 1, 3] },
];
export const SHUTTLE_BUSES = {
  city: { name: 'Xe phố', seats: 3, standing: 4, ramp: false },
  accessible: { name: 'Xe sàn thấp', seats: 5, standing: 1, ramp: true },
} as const;
export type ShuttleBus = keyof typeof SHUTTLE_BUSES;
export interface ShuttleGroup {
  id: string;
  kind: 'local' | 'accessible' | 'transfer';
  count: number;
  from: number;
  to: number;
  ready: number;
  expires: number;
}
export interface ShuttleParty extends ShuttleGroup {
  seated: number;
  standing: number;
  jolts: number;
}
export interface ShuttleCall {
  stop: number;
  target: number;
  actual: number;
  spacing: number | null;
  board: number;
  alight: number;
  skipped: boolean;
}
export interface ShuttleRun {
  line: number;
  reverse: boolean;
  bus: ShuttleBus;
  slot: number;
  call: number;
  offsets: number[];
  doors: boolean;
  hold: boolean;
  ramp: boolean;
  dwellUntil: number;
  called: boolean;
  waiting: ShuttleGroup[];
  riders: ShuttleParty[];
  logs: ShuttleCall[];
  delivered: number;
  tickets: number;
  transferPay: number;
  carePay: number;
  spacingPay: number;
  timePay: number;
  discomfort: number;
  boardedHere: number;
  alightedHere: number;
}
export interface ShuttleReceipt {
  line: number;
  reverse: boolean;
  slot: number;
  finished: boolean;
  logs: ShuttleCall[];
  delivered: number;
  tickets: number;
  transferPay: number;
  carePay: number;
  spacingPay: number;
  timePay: number;
  discomfort: number;
  total: number;
}
export interface ShuttleState {
  nextSlot: number;
  occupied: number;
  run: ShuttleRun | null;
  balance: number;
  last: ShuttleReceipt | null;
}
export const shuttleKey = (run: ShuttleRun) => [run.line, Number(run.reverse), run.slot, run.call].join('.');
export function shuttleStop(line: number, reverse: boolean, call: number) {
  const stops = SHUTTLE_LINES[line].stops;
  return SHUTTLE_STOPS[stops[reverse ? stops.length - 1 - call : call]];
}
export function shuttleTarget(run?: ShuttleRun | null) {
  return run ? shuttleStop(run.line, run.reverse, run.call) : null;
}
export const dueAt = (run: ShuttleRun) => run.slot * SHUTTLE_HEADWAY + run.offsets[run.call];
export const isRequestStop = (run: ShuttleRun) => run.call === 1 || run.call === 3;
export const shuttleUsed = (run: ShuttleRun) =>
  run.riders.reduce((s, p) => ({ seats: s.seats + p.seated, standing: s.standing + p.standing }), {
    seats: 0,
    standing: 0,
  });
export function shuttleAllocation(run: ShuttleRun, group: ShuttleGroup) {
  const vehicle = SHUTTLE_BUSES[run.bus],
    used = shuttleUsed(run);
  const freeSeats = vehicle.seats - used.seats;
  if (group.kind === 'accessible')
    return vehicle.ramp && run.ramp && freeSeats >= 2 ? { seated: 2, standing: 0 } : null;
  const seated = Math.min(freeSeats, group.count),
    standing = group.count - seated;
  return standing <= vehicle.standing - used.standing ? { seated, standing } : null;
}
export const shuttleSlotBit = (line: number, reverse: boolean, later: number) =>
  1 << (line * 4 + Number(reverse) * 2 + later);
