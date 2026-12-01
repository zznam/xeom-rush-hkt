import { describe, expect, it } from 'vitest';
import {
  CARGO_DEPOTS as depots,
  CARGO_WAVE,
  cargoCondition,
  cargoPrice,
  cargoTarget,
  type CargoManifest,
} from '@xeom-rush/shared';
import { CargoExchange } from './cargo-exchange';
import { GameWorld } from './world';

describe('city freight exchange', () => {
  it('checks real stock, rig capacity, incompatible cargo and wave prices for an atomic booking', () => {
    const market = new CargoExchange();
    for (const args of [
      ['rack', '0:1,3'],
      ['cold', '0:2,5'],
      ['__proto__', '0:0'],
      ['rack', '0:7'],
      ['rack', '0:0,0'],
      ['rack', '0:t'],
    ])
      expect(market.book('a', args[0], args[1], 0)).toBeTruthy();
    expect(market.view('a', 0).stock).toEqual(Array(6).fill(8));
    for (let i = 0; i < 8; i++) expect(market.book('r' + i, 'rack', '0:0', 0)).toBe('');
    expect(market.book('a', 'rack', '0:2,0', 0)).toBeTruthy();
    expect(market.view('a', 0).stock[2]).toBe(8);
    market.remove('r0', 0);
    expect(market.book('a', 'rack', '0:0', 0)).toBe('');
    expect(market.book('late', 'rack', '0:1', CARGO_WAVE)).toBeTruthy();
    expect(market.book('late', 'rack', '1:1', CARGO_WAVE)).toBe('');
    market.remove('a', CARGO_WAVE);
    expect(market.view('a', CARGO_WAVE).stock[0]).toBe(8);
    expect(cargoPrice(0, 0) - cargoPrice(0, 1)).toBe(750);
  });
  it('collects and consolidates at physical depots only and settles a multi-load manifest once', () => {
    const market = new CargoExchange();
    market.book('a', 'rack', '0:0,2', 0);
    const state = () => market.view('a', 0);
    const active = () => state().manifest!;
    market.advance('a', depots[3], 5);
    expect(active().items.every((i) => i.phase === 'reserved')).toBe(true);
    market.advance('a', depots[0], 10);
    expect(active().items.every((i) => i.phase === 'loaded')).toBe(true);
    market.damage('a');
    expect(active().items.map((i) => i.damage)).toEqual([10, 25]);
    expect(market.command('a', 'cargo-service', '', 11)).toBe('');
    expect(cargoTarget(active())).toEqual(depots[0]);
    market.advance('a', depots[0], 12);
    expect(active().service).toBe('used');
    expect(active().fees).toBe(250);
    expect(active().items.map((i) => i.damage)).toEqual([0, 0]);
    market.advance('a', depots[3], 20);
    market.advance('a', depots[3], 21);
    expect(state().balance).toBe(cargoPrice(0, 0) + cargoPrice(2, 0) + 400 - 250);
    expect(state().receipt?.combined).toBe(400);
    expect(state().manifest).toBeNull();
    expect(market.command('a', 'cargo-cancel', '', 22)).toBeTruthy();
  });
  it('applies cold-chain decay, padded impact and late tariffs; allows opting out of crate returns', () => {
    const market = new CargoExchange();
    for (const rig of ['cold', 'padded', 'rack']) {
      market.book(rig, rig, '0:1', 0);
      market.advance(rig, depots[0], 20);
      market.damage(rig);
    }
    const item = (rig: string) => market.view(rig, 20).manifest!.items[0];
    expect(cargoCondition(item('cold'), 'cold', 620)).toBe(85);
    expect(cargoCondition(item('rack'), 'rack', 620)).toBe(75);
    expect(item('padded').damage).toBe(4);
    market.advance('cold', depots[1], 1500);
    expect(item('cold')).toMatchObject({ phase: 'return', late: true });
    expect(item('cold').earned).toBe(Math.floor(((cargoPrice(1, 0) * item('cold').condition) / 100) * 0.65));
    const earned = item('cold').earned;
    market.advance('cold', depots[0], 1600);
    expect(market.view('cold', 1600).balance).toBe(earned + 450);
    market.advance('rack', depots[1], 21);
    const noReturn = item('rack').earned;
    expect(market.command('rack', 'cargo-waive', '1', 22)).toBe('');
    expect(market.view('rack', 22).balance).toBe(noReturn);
  });
  it('supports reprioritizing a manifest and cancelling with selective restocking', () => {
    const market = new CargoExchange();
    market.book('a', 'rack', '0:0,4', 0);
    expect(market.command('a', 'cargo-focus', '4', 1)).toBe('');
    const current = () => market.view('a', 1).manifest as CargoManifest;
    expect(cargoTarget(current())).toEqual(depots[1]);
    market.advance('a', depots[1], 2);
    expect(current().items[1].phase).toBe('loaded');
    market.command('a', 'cargo-cancel', '', 3);
    expect(market.view('a', 3)).toMatchObject({ stock: [8, 8, 8, 8, 7, 8], receipt: { cancelled: true, paid: 0 } });
  });
  it('mutually excludes fares, practice and circuits, hides cargo in rollback, cleans up on removal', () => {
    const plain = new GameWorld();
    plain.addPlayer('a', 'A');
    expect(plain.getGameplayState('a')?.cargo).toBeUndefined();
    expect(plain.cargoCommand('a', 'cargo-book', 'rack', '0:0')).toBeTruthy();
    const world = new GameWorld({ enhanced: true, circuits: true, cargo: true });
    world.addPlayer('a', 'A', depots[0].x, depots[0].y);
    expect(world.enterCircuit('a', 'owner', 'sprint', false)).toBe(true);
    expect(world.cargoCommand('a', 'cargo-book', 'rack', '0:0')).toBeTruthy();
    world.leaveCircuit('a');
    expect(world.cargoCommand('a', 'cargo-book', 'rack', '0:0')).toBe('');
    expect(world.enterCircuit('a', 'owner', 'sprint', false)).toBe(false);
    expect(world.beginPractice('a')).toBe(false);
    world.tick(0.05);
    expect(world.getGameplayState('a')?.cargo?.manifest?.items[0].phase).toBe('loaded');
    world.removePlayer('a');
    world.addPlayer('a', 'A');
    expect(world.getGameplayState('a')?.cargo?.manifest).toBeNull();
    expect(world.beginPractice('a')).toBe(true);
    expect(world.cargoCommand('a', 'cargo-book', 'rack', '0:0')).toBeTruthy();
  });
});
