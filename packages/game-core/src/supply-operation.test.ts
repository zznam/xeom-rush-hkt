import { describe, it, expect } from 'vitest';
import {
  ROOM_RECONNECT_MS,
  SUPPLY_CLAIM_MS,
  SUPPLY_COLD_MS,
  SUPPLY_DEPOTS,
  supplyLandmark,
  type SupplyGood,
} from '@xeom-rush/shared';
import { SupplyOperation, type SupplyRider } from './supply-operation';

function setup() {
  const op = new SupplyOperation();
  let now = 1000;
  const riders: SupplyRider[] = ['a', 'b', 'c'].map((id) => ({
    id,
    name: id,
    connected: true,
    disconnectedAt: 0,
    position: { x: 0, y: 0 },
  }));
  const go = (id: string, site: string) => {
    riders.find((r) => r.id === id)!.position = supplyLandmark(site)!;
  };
  const cmd = (id: string, action: string, target?: string) =>
    op.command(id, id === 'a', { version: 1, id: 't', action: 'supply-' + action, target }, riders, now);
  const enter = (id: string) => expect(cmd(id, 'join')).toBeNull();
  expect(cmd('a', 'start')).toBeNull();
  return {
    op,
    riders,
    go,
    cmd,
    enter,
    advance(ms: number) {
      now += ms;
      op.updateRoster(riders, now);
    },
    now: () => now,
  };
}

describe('room supply operations', () => {
  it('validates volunteer presence, reservations, transfer proximity, stock conservation and grace recovery', () => {
    const f = setup();
    const s = f.op.state!;
    f.go('a', 'ben-thanh');
    expect(f.cmd('a', 'load', 'meals')).toBeTruthy();
    f.enter('a');
    f.enter('b');
    expect(f.cmd('a', 'claim', 'duc-ba')).toBeNull();
    expect(f.cmd('b', 'claim', 'duc-ba')).toBeTruthy();
    f.advance(SUPPLY_CLAIM_MS);
    expect(f.cmd('b', 'claim', 'duc-ba')).toBeNull();
    expect(f.cmd('a', 'load', 'meals')).toBeNull();
    expect(f.cmd('a', 'pass', 'b')).toBeTruthy();
    f.go('b', 'ben-thanh');
    expect(f.cmd('b', 'stock', 'meals')).toBeTruthy(); // shared cap includes the crate on the road
    expect(f.cmd('a', 'pass', 'b')).toBeNull();
    expect(f.cmd('a', 'pass', 'b')).toBeTruthy();
    f.riders[1].connected = false;
    f.riders[1].disconnectedAt = f.now();
    f.advance(ROOM_RECONNECT_MS - 1);
    expect(s.volunteers.b.cargo?.good).toBe('meals');
    f.riders[1].connected = true;
    f.advance(10);
    expect(s.volunteers.b.cargo?.handlers).toEqual(['a', 'b']);
    f.riders[1].connected = false;
    f.riders[1].disconnectedAt = f.now();
    f.advance(ROOM_RECONNECT_MS);
    expect(s.volunteers.b).toBeUndefined();
    expect(s.stock.meals).toBe(2);
    expect(s.recovered).toBe(1);
    f.advance(10000);
    expect(s.recovered).toBe(1);
  });
  it('guards perishable delivery, re-icing, two-driver manifests, paired lifting, and contribution awards', () => {
    const f = setup();
    const s = f.op.state!;
    f.enter('a');
    f.enter('b');
    f.enter('c');
    expect(f.cmd('a', 'focus', 'duc-ba')).toBeNull();
    expect(f.cmd('a', 'focus', 'bach-dang')).toBeTruthy();
    f.go('a', 'ben-thanh');
    expect(f.cmd('a', 'load', 'meals')).toBeNull();
    f.go('a', 'duc-ba');
    expect(f.cmd('a', 'deliver', 'duc-ba')).toBeNull();
    f.go('a', 'ben-thanh');
    expect(f.cmd('a', 'load', 'chilled')).toBeNull();
    f.go('a', 'duc-ba');
    expect(f.cmd('a', 'deliver', 'duc-ba')).toBeTruthy();
    f.go('b', 'duc-ba');
    expect(f.cmd('a', 'pass', 'b')).toBeNull();
    f.advance(SUPPLY_COLD_MS);
    expect(f.cmd('b', 'deliver', 'duc-ba')).toBeTruthy();
    f.go('b', 'ben-thanh');
    expect(f.cmd('b', 'ice')).toBeNull();
    f.go('b', 'duc-ba');
    expect(f.cmd('b', 'deliver', 'duc-ba')).toBeNull();
    expect(s.credits.a).toMatchObject({ deliveries: 1, assists: 1, points: 175 });
    expect(s.credits.b).toMatchObject({ deliveries: 1, points: 170 });
    f.go('b', 'post-office');
    expect(f.cmd('b', 'load', 'pump')).toBeNull();
    f.go('b', 'bach-dang');
    expect(f.cmd('b', 'deliver', 'bach-dang')).toBeTruthy();
    f.go('c', 'bach-dang');
    f.advance(60000);
    expect(f.cmd('b', 'deliver', 'bach-dang')).toBeNull();
    expect(s.streak).toBe(0);
    expect(s.credits.c.assists).toBe(1);
    expect(s.points).toBe(Object.values(s.credits).reduce((total, c) => total + c.points, 0));
  });
  it('arbitrates reservations and advances two waves exactly once using co-located stock teams', () => {
    const f = setup();
    const s = f.op.state!;
    f.enter('a');
    f.enter('b');
    const run = (id: string, good: SupplyGood, site: string) => {
      const partner = id === 'a' ? 'b' : 'a';
      f.go(id, SUPPLY_DEPOTS[good]);
      if (!s.stock[good]) {
        f.go(partner, site);
        expect(f.cmd(id, 'stock', good)).toBeTruthy();
        f.go(partner, SUPPLY_DEPOTS[good]);
        expect(f.cmd(id, 'stock', good)).toBeNull();
      }
      expect(f.cmd(id, 'load', good)).toBeNull();
      f.go(id, site);
      if (good === 'pump') f.go(partner, site);
      expect(f.cmd(id, 'deliver', site)).toBeNull();
      expect(f.cmd(id, 'deliver', site)).toBeTruthy();
    };
    expect(f.cmd('a', 'claim', 'duc-ba')).toBeNull();
    f.go('b', 'ben-thanh');
    expect(f.cmd('b', 'load', 'meals')).toBeNull();
    f.go('b', 'duc-ba');
    expect(f.cmd('b', 'deliver', 'duc-ba')).toBeTruthy();
    f.go('b', 'ben-thanh');
    expect(f.cmd('b', 'return')).toBeNull();
    for (let wave = 0; wave < 2; wave++) {
      for (const post of [...s.posts]) {
        run('a', post.needs[0], post.site);
        run('b', post.needs[1], post.site);
      }
      if (wave === 0) {
        expect(s.wave).toBe(1);
        expect(s.focus).toBeNull();
      }
    }
    expect(s.status).toBe('complete');
    expect(s.credits.a.deliveries).toBe(4);
    expect(s.credits.b.deliveries).toBe(4);
    expect(f.cmd('a', 'start')).toBeTruthy();
  });
});
