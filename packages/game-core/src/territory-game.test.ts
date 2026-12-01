import { expect, it } from 'vitest';
import {
  TERRITORY_LANDMARKS,
  TERRITORY_CAPTURE,
  TERRITORY_GOAL,
  TERRITORY_HOLD,
  ROOM_RECONNECT_MS,
  type TerritorySite,
} from '@xeom-rush/shared';
import { TerritoryGame, type TerritoryMember } from './territory-game';

function fixture() {
  const game = new TerritoryGame();
  const members: TerritoryMember[] = ['a', 'b', 'c', 'd'].map((id) => ({
    id,
    name: id,
    connected: true,
    position: { x: 2050, y: 2050 },
  }));
  let now = 1;
  const cmd = (id: string, action: string, target?: string) =>
    game.command({ version: 1, id: 'test', action: 'territory-' + action, target }, id, id === 'a', members);
  const go = (id: string, site?: TerritorySite) => {
    members.find((m) => m.id === id)!.position = site ? TERRITORY_LANDMARKS[site] : { x: 2050, y: 2050 };
  };
  const sample = (n = 1) => {
    for (let i = 0; i < n; i++) {
      now += 200;
      game.sample(members, now);
    }
  };
  expect(cmd('b', 'open')).toBeTruthy();
  expect(cmd('a', 'open')).toBeNull();
  expect(cmd('a', 'enlist', '1')).toBeNull();
  expect(cmd('b', 'enlist', '2')).toBeNull();
  return { game, cmd, go, sample, members, s: game.state! };
}
it('locks a balanced human roster and counts only authorized sampled presence at reachable posts', () => {
  const f = fixture();
  f.cmd('c', 'enlist', '1');
  expect(f.cmd('a', 'start')).toBeTruthy();
  f.cmd('d', 'enlist', '2');
  expect(f.cmd('a', 'start')).toBeNull();
  expect(f.cmd('a', 'enlist', '2')).toBeTruthy();
  f.go('a', 'duc-ba');
  f.sample(30);
  expect(f.s.posts['duc-ba'].progress).toBe(0);
  f.go('a', 'tan-dinh');
  f.sample(6);
  expect(f.s.posts['tan-dinh'].progress).toBe(6);
  f.go('a');
  f.sample(3);
  expect(f.s.posts['tan-dinh'].progress).toBe(3);
  f.go('a', 'tan-dinh');
  f.go('b', 'tan-dinh');
  f.sample(5);
  expect(f.s.posts['tan-dinh'].progress).toBe(3);
  f.go('b');
  f.go('c', 'tan-dinh');
  f.sample(9);
  expect(f.s.posts['tan-dinh'].owner).toBe(1);
  expect(f.s.riders.c.captures).toBe(1);
  expect(f.s.sides[1].linked).toContain('tan-dinh');
  expect(f.cmd('a', 'waypoint', 'ignored')).toBeTruthy();
  expect(f.cmd('a', 'waypoint', 'opera')).toBeNull();
  expect(f.s.riders.a.waypoint).toBe('opera');
});
it('requires two stages to seize an enemy post and validates local shields, counter-jamming and credit', () => {
  const f = fixture();
  f.cmd('a', 'start');
  f.go('a', 'tan-dinh');
  f.go('b', 'opera');
  f.sample(TERRITORY_CAPTURE);
  f.go('a', 'duc-ba');
  f.sample(TERRITORY_CAPTURE);
  expect(f.s.posts['duc-ba'].owner).toBe(1);
  expect(f.cmd('b', 'jam', 'duc-ba')).toBeTruthy();
  expect(f.cmd('a', 'shield', 'duc-ba')).toBeNull();
  expect(f.cmd('a', 'shield', 'duc-ba')).toBeTruthy();
  f.go('a');
  f.go('b', 'duc-ba');
  f.sample(10);
  expect(f.s.posts['duc-ba'].progress).toBe(0);
  expect(f.cmd('b', 'jam', 'duc-ba')).toBeNull();
  expect(f.cmd('b', 'jam', 'duc-ba')).toBeTruthy();
  f.sample(TERRITORY_CAPTURE);
  expect(f.s.posts['duc-ba'].owner).toBe(0);
  f.sample(TERRITORY_CAPTURE);
  expect(f.s.posts['duc-ba'].owner).toBe(2);
  expect(f.s.riders.b).toMatchObject({ captures: 2, breaks: 1, support: 1 });
});
it('isolates cut-off posts, restores their network from a field depot and expires the temporary root', () => {
  const f = fixture();
  f.cmd('a', 'start');
  f.s.posts['tan-dinh'].owner = 1;
  f.s.posts['duc-ba'].owner = 1;
  f.s.posts.opera.owner = 1;
  f.s.posts['thu-thiem'].owner = 2;
  f.sample();
  expect(f.s.sides[1].linked).toHaveLength(3);
  f.s.posts['tan-dinh'].owner = 0;
  f.s.sides[1].energy = 4;
  f.sample();
  expect(f.s.sides[1].linked).toEqual([]);
  expect(f.cmd('a', 'depot', 'duc-ba')).toBeTruthy();
  f.go('a', 'duc-ba');
  expect(f.cmd('a', 'depot', 'duc-ba')).toBeNull();
  expect(f.s.sides[1].linked.sort()).toEqual(['duc-ba', 'opera']);
  f.go('a');
  f.sample(100);
  expect(f.s.sides[1].depot).toBeNull();
  expect(f.s.sides[1].linked).toEqual([]);
});
it('pays linked income, rotates symmetrical bonuses and resolves point, domination and timed finishes', () => {
  const f = fixture();
  f.cmd('a', 'start');
  f.s.posts['tan-dinh'].owner = 1;
  f.s.posts['duc-ba'].owner = 1;
  f.s.posts.opera.owner = 2;
  f.sample(25);
  expect(f.s.sides[1]).toMatchObject({ points: 4, energy: 4 });
  expect(f.s.sides[2].points).toBe(1);
  f.sample(75);
  expect(f.s.priority).toEqual(['tan-dinh', 'opera']);
  expect(f.s.sides[1].points).toBe(16);
  f.s.sides[1].points = TERRITORY_GOAL - 1;
  f.sample(25);
  expect(f.s).toMatchObject({ phase: 'finished', winner: 1, reason: 'points' });
  const g = fixture();
  g.cmd('a', 'start');
  for (const p of Object.values(g.s.posts)) p.owner = 2;
  g.sample(TERRITORY_HOLD - 1);
  expect(g.s.phase).toBe('playing');
  g.sample();
  expect(g.s).toMatchObject({ winner: 2, reason: 'domination' });
  const h = fixture();
  h.cmd('a', 'start');
  h.s.posts.opera.owner = 2;
  h.sample();
  h.game.end();
  expect(h.s).toMatchObject({ winner: 2, reason: 'time' });
  const tie = fixture();
  tie.cmd('a', 'start');
  tie.game.end();
  expect(tie.s.winner).toBe(0);
});
it('freezes the game while a side is absent and honors its full reconnect window before forfeit', () => {
  const f = fixture();
  f.cmd('a', 'start');
  f.go('a', 'tan-dinh');
  f.sample(8);
  f.members[1].connected = false;
  f.sample(100);
  expect(f.s.elapsed).toBe(8);
  expect(f.s.posts['tan-dinh'].progress).toBe(8);
  f.members[1].connected = true;
  f.sample();
  expect(f.s.posts['tan-dinh'].progress).toBe(9);
  f.members[1].connected = false;
  f.sample(ROOM_RECONNECT_MS / 200);
  expect(f.s.phase).toBe('playing');
  f.sample();
  expect(f.s).toMatchObject({ winner: 1, reason: 'forfeit' });
});
