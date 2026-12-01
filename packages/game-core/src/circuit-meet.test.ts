import { describe, expect, it } from 'vitest';
import {
  STANDARD_RULES,
  circuitGate,
  circuitScore,
  dailyCircuit,
  GRID_COUNTDOWN,
  SERVICE_TICKS,
} from '@xeom-rush/shared';
import { CircuitMeet } from './circuit-meet';
import { GameWorld } from './world';

const day = '2026-12-01';
function enter(meet: CircuitMeet, format = 'sprint', owner = 'profile', id = 'rider', reverse = false) {
  expect(meet.start(id, owner, day, format, reverse, STANDARD_RULES)).toBe(true);
  const race = meet.view(id, day).race!;
  meet.advance(id, id, race.course.gates[0], 10);
  meet.advance(id, id, race.course.gates[0], 10 + GRID_COUNTDOWN);
  expect(race.phase).toBe('racing');
  return race;
}
describe('daily city circuits', () => {
  it('uses city-day geometry with reversible streets and format-specific sector conditions', () => {
    const sprint = dailyCircuit(day, 'sprint', false, 200);
    expect(dailyCircuit(day, 'endurance', true, 200).gates).toEqual([...sprint.gates].reverse());
    expect(dailyCircuit('2026-12-02', 'sprint', false, 200).gates).not.toEqual(sprint.gates);
    expect(dailyCircuit(day, 'sprint', false, 100).sectorTargets[0]).toBeGreaterThan(sprint.sectorTargets[0]);
    expect(
      circuitScore(
        { ...sprint, format: 'regularity' },
        [sprint.sectorTargets[0] - 8, sprint.sectorTargets[0] + sprint.sectorTargets[1] + 2],
        1,
      ),
    ).toBe(78);
  });
  it('requires a continuous countdown, checks gates in order and deduplicates city times by owner', () => {
    const meet = new CircuitMeet();
    meet.start('a', 'same', day, 'sprint', false, STANDARD_RULES);
    const race = meet.view('a', day).race!;
    meet.advance('a', 'one', race.course.gates[0], 1);
    meet.advance('a', 'one', race.course.gates[1], 5);
    expect(race.falseStarts).toBe(1);
    meet.advance('a', 'one', race.course.gates[0], 10);
    meet.advance('a', 'one', race.course.gates[0], 10 + GRID_COUNTDOWN);
    meet.advance('a', 'one', race.course.gates[2], 75);
    expect(race.splits).toEqual([]);
    meet.violation('a');
    race.course.gates.slice(1).forEach((point, i) => meet.advance('a', 'one', point, 100 + i * 20));
    expect(race.scoreTicks).toBe(150);
    meet.leave('a');
    const retry = enter(meet, 'sprint', 'same', 'b');
    expect(retry.rival?.scoreTicks).toBe(150);
    retry.course.gates.slice(1).forEach((point, i) => meet.advance('b', 'two', point, 90 + i * 20));
    const view = meet.view('b', day);
    expect(view.leaders).toEqual([{ name: 'two', scoreTicks: 80, splits: [20, 40, 60, 80] }]);
    expect(view.bestSectors).toEqual([20, 20, 20, 20]);
    expect(enter(meet, 'sprint', 'other', 'c', true).rival).toBeNull();
  });
  it('keeps races and boards across fare changes and isolates standings when driving conditions change', () => {
    const meet = new CircuitMeet();
    const first = enter(meet);
    first.course.gates.slice(1).forEach((p, i) => meet.advance('rider', 'winner', p, 100 + i * 20));
    const rival = enter(meet, 'sprint', 'second', 'two');
    const fareOnly = { ...STANDARD_RULES, passengerLimit: 40, fareMultiplier: 2, driverFine: 15 };
    meet.updateRules(STANDARD_RULES, fareOnly);
    expect(rival.phase).toBe('racing');
    for (const changed of [
      { ...fareOnly, speed: 300 },
      { ...fareOnly, driverCollisions: false },
      { ...fareOnly, pedestriansPerCrosswalk: 0 },
      { ...fareOnly, greenSeconds: 14 },
      { ...fareOnly, yellowSeconds: 1 },
    ]) {
      meet.updateRules(fareOnly, changed);
      expect(meet.isActive('two')).toBe(false);
      expect(meet.view('two', day).race?.phase).toBe('interrupted');
      expect(meet.view('rider', day).leaders[0].name).toBe('winner');
      expect(meet.start('two', 'second', day, 'sprint', false, changed)).toBe(true);
      expect(meet.view('two', day).race?.rival).toBeNull();
      meet.updateRules(changed, fareOnly);
      expect(meet.start('two', 'second', day, 'sprint', false, fareOnly)).toBe(true);
      expect(meet.view('two', day).race?.rival?.name).toBe('winner');
    }
  });
  it('resets service on movement, enforces elimination deadlines and requires every endurance lap', () => {
    const meet = new CircuitMeet();
    const race = enter(meet, 'precision');
    const gate = circuitGate(race);
    for (let i = 0; i < SERVICE_TICKS; i++) meet.advance('rider', 'p', gate, 80 + i);
    expect(race.splits).toHaveLength(0);
    meet.advance('rider', 'p', { x: gate.x + 5, y: gate.y }, 100);
    expect(race.serviceTicks).toBe(0);
    for (let i = 0; i <= SERVICE_TICKS; i++) meet.advance('rider', 'p', gate, 101 + i);
    expect(race.splits).toHaveLength(1);
    meet.leave('rider');
    const knockout = enter(meet, 'elimination');
    meet.advance('rider', 'p', circuitGate(knockout), knockout.startTick + 2 * knockout.course.sectorTargets[0] + 1);
    expect(knockout.phase).toBe('eliminated');
    const distance = enter(meet, 'endurance');
    for (let i = 0; i < 12; i++) {
      expect(distance.phase).toBe('racing');
      meet.advance('rider', 'p', circuitGate(distance), 100 + i * 20);
    }
    expect(distance.phase).toBe('finished');
  });
  it('preserves ordinary worlds and resumes passenger pickup after withdrawal', () => {
    const legacy = new GameWorld();
    legacy.addPlayer('a', 'A');
    expect(legacy.getGameplayState('a')?.circuit).toBeUndefined();
    expect(legacy.enterCircuit('a', 'owner', 'sprint', false)).toBe(false);
    const world = new GameWorld({ enhanced: true, circuits: true });
    world.addPlayer('a', 'A', 2050, 2050);
    expect(world.enterCircuit('a', 'owner', 'bad', false)).toBe(false);
    expect(world.enterCircuit('a', 'owner', 'sprint', false)).toBe(true);
    expect(world.beginPractice('a')).toBe(false);
    world.tick(0.05);
    expect(world.getGameplayState('a')?.circuit?.race?.phase).toBe('countdown');
    world.setRules({ ...STANDARD_RULES, fareMultiplier: 2 });
    expect(world.getGameplayState('a')?.circuit?.race?.phase).toBe('countdown');
    world.setRules({ ...STANDARD_RULES, speed: 300 });
    expect(world.getGameplayState('a')?.circuit?.race?.phase).toBe('interrupted');
    world.leaveCircuit('a');
    expect(world.beginPractice('a')).toBe(true);
    expect(world.enterCircuit('a', 'owner', 'sprint', false)).toBe(false);
    world.removePlayer('a');
    expect(world.getGameplayState('a')).toBeNull();
  });
});
