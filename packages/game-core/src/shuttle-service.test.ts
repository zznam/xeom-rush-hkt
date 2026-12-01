import { describe, expect, it } from 'vitest';
import {
  SHUTTLE_HEADWAY,
  SHUTTLE_DWELL,
  SHUTTLE_LINES,
  dueAt,
  isRoadPoint,
  shuttleKey,
  shuttleStop,
  shuttleTarget,
} from '@xeom-rush/shared';
import { ShuttleService } from './shuttle-service';
import { GameWorld } from './world';

const base = SHUTTLE_HEADWAY;
function vehicle(service: ShuttleService, id = 'a', slot = 1, line = 0, reverse = false, bus = 'accessible') {
  expect(service.book(id, [line, Number(reverse), slot].join('.'), bus, base - 1, 200)).toBe('');
  const run = () => service.view(id, base).run!;
  const act = (action: string, tick: number, target = '') =>
    service.command(id, 'shuttle-' + action, target, shuttleKey(run()), shuttleTarget(run())!, tick);
  return { run, act };
}
describe('scheduled city shuttles', () => {
  it('assigns published slots atomically and maps forward/reverse timetables to road stops', () => {
    const service = new ShuttleService();
    expect(service.book('bad', '0.0.5', 'city', 1, 200)).toBeTruthy();
    expect(service.book('bad', '0.0.1', 'constructor', 1, 200)).toBeTruthy();
    const a = vehicle(service);
    expect(service.view('b', base - 1).occupied).toBe(1);
    expect(service.book('b', '0.0.01', 'city', base - 1, 200)).toBeTruthy();
    const b = vehicle(service, 'b', 2, 1, true);
    expect(b.run().offsets[4]).toBeGreaterThan(b.run().offsets[0]);
    for (const [line, stops] of SHUTTLE_LINES.entries())
      for (let i = 0; i < stops.stops.length; i++) {
        expect(isRoadPoint(shuttleStop(line, false, i))).toBe(true);
        expect(shuttleStop(line, false, i)).toBe(shuttleStop(line, true, stops.stops.length - 1 - i));
      }
    expect(a.act('cancel', base)).toBe('');
    expect(service.book('retry', '0.0.1', 'city', base, 200)).toBe('');
  });
  it('geofences doors, preserves stop state on movement, enforces ramp capacity, dwell and guarded bypass', () => {
    const service = new ShuttleService();
    const { run, act } = vehicle(service);
    expect(service.command('a', 'shuttle-open', '', shuttleKey(run()), { x: 0, y: 0 }, base)).toBeTruthy();
    expect(act('open', base)).toBe('');
    expect(act('board', base, 'ramp')).toBeTruthy();
    expect(act('ramp', base)).toBe('');
    expect(act('board', base, 'ramp')).toBe('');
    expect(act('board', base, 'near')).toBe('');
    expect(act('board', base, 'near')).toBeTruthy();
    expect(act('depart', base + 1)).toBeTruthy();
    const token = shuttleKey(run());
    service.advance('a', { x: 0, y: 0 }, base + 3);
    expect(run().doors).toBe(false);
    act('open', base + 5);
    expect(run().waiting.map((g) => g.id)).toEqual(['group']);
    act('hold', base + 5, 'on');
    service.advance('a', shuttleTarget(run())!, base + 2 * SHUTTLE_DWELL);
    expect(run().call).toBe(1);
    expect(act('skip', base + 41)).toBeTruthy();
    expect(service.command('a', 'shuttle-open', '', token, shuttleTarget(run())!, base + 41)).toBeTruthy();
    act('open', base + 42);
    expect(run().delivered).toBe(1);
    act('depart', base + 65);
    act('open', base + 100);
    expect(run().carePay).toBe(90);
    expect(run().tickets).toBe(300);
  });
  it('uses group patience, timed feeder arrivals, standing comfort deductions, and terminal receipts', () => {
    const service = new ShuttleService();
    const { run, act } = vehicle(service, 'a', 1, 0, false, 'city');
    act('open', base);
    act('board', base, 'group');
    const waiting = vehicle(new ShuttleService());
    waiting.act('open', base);
    expect(waiting.act('board', base + 23 * 20, 'near')).toBeTruthy();
    expect(act('ramp', base + 25)).toBeTruthy();
    act('depart', base + 30);
    expect(act('skip', base + 31)).toBe('');
    const due = dueAt(run());
    act('open', due + 1);
    expect(act('board', due + 1, 'transfer')).toBeTruthy();
    expect(act('board', due + 41, 'transfer')).toBe('');
    expect(run().riders.at(-1)?.standing).toBe(2);
    service.violation('a');
    act('depart', due + 80);
    expect(act('skip', due + 81)).toBe('');
    act('open', due + 150);
    const receipt = service.view('a', due + 150).last!;
    expect(receipt).toMatchObject({ finished: true, delivered: 5, transferPay: 120, discomfort: 30 });
    expect(receipt.logs).toHaveLength(5);
    expect(receipt.tickets).toBe(3 * 400 + 2 * 200);
    expect(service.view('a', due + 150).balance).toBe(receipt.total);
    expect(service.command('a', 'shuttle-open', '', 'bad', { x: 0, y: 0 }, due + 151)).toBeTruthy();
  });
  it('rewards punctuality and line-specific headway; abandons only the unfinished portion', () => {
    const s = new ShuttleService();
    const a = vehicle(s),
      b = vehicle(s, 'b', 2);
    for (const [car, when] of [
      [a, base],
      [b, base * 2],
    ] as const) {
      car.act('open', when - 30);
      car.act('board', when - 30, 'near');
      car.act('hold', when - 29, 'on');
      s.advance(car === a ? 'a' : 'b', shuttleTarget(car.run())!, when - 1);
      expect(car.run().call).toBe(0);
      s.advance(car === a ? 'a' : 'b', shuttleTarget(car.run())!, when);
      expect(car.run().call).toBe(1);
      car.act('open', when + 100);
      car.act('cancel', when + 101);
    }
    const paid = s.view('b', base * 2 + 101).last!;
    expect(paid).toMatchObject({ finished: false, timePay: 80, spacingPay: 60, delivered: 1, total: 240 });
  });
  it('coexists with core fares, cargo, circuits, practice, retention and rollback', () => {
    const world = new GameWorld({ shuttle: true, cargo: true, circuits: true, enhanced: true });
    world.addPlayer('a', 'A', 2050, 2250);
    const book = () => world.shuttleCommand('a', 'shuttle-book', '0.0.1', 'accessible');
    expect(book()).toBe('');
    expect(world.cargoCommand('a', 'cargo-book', 'rack', '0:0')).toBeTruthy();
    expect(world.beginPractice('a')).toBe(false);
    expect(world.enterCircuit('a', 'owner', 'sprint', false)).toBe(false);
    world.tick(0.05);
    expect(world.getPlayer('a')!.passengerId).toBeNull();
    world.setConnected('a', false);
    expect(world.shuttleCommand('a', 'shuttle-open', '', '0.0.1.0')).toBeTruthy();
    world.setConnected('a', true);
    expect(world.getGameplayState('a')!.shuttle!.run).toBeTruthy();
    expect(world.shuttleCommand('a', 'shuttle-cancel', '', '0.0.1.0')).toBe('');
    expect(world.cargoCommand('a', 'cargo-book', 'rack', '0:0')).toBe('');
    expect(book()).toBeTruthy();
    world.cargoCommand('a', 'cargo-cancel');
    world.enterCircuit('a', 'owner', 'sprint', false);
    expect(book()).toBeTruthy();
    world.leaveCircuit('a');
    world.getPlayer('a')!.passengerId = 'rider';
    expect(book()).toBeTruthy();
    world.getPlayer('a')!.passengerId = null;
    world.beginPractice('a');
    expect(book()).toBeTruthy();
    world.removePlayer('a');
    const legacy = new GameWorld();
    legacy.addPlayer('a', 'A');
    expect(legacy.getGameplayState('a')!.shuttle).toBeUndefined();
    expect(legacy.shuttleCommand('a', 'shuttle-book', '0.0.0', 'city')).toBeTruthy();
  });
});
