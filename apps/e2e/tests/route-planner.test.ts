import { test, expect } from '@playwright/test';
import { CITY_MAP, cityAtTick, isDrivablePoint, roadSegmentClear } from '@xeom-rush/shared';
import {
  allowedDistance,
  cruisingSpeed,
  emptyRoute,
  nextInstruction,
  nextStop,
  previewRoute,
  readRouteDraft,
  routeCrossings,
  routeTargets,
  RouteRoads,
  sequenceStops,
  startPlan,
  stopById,
  trackRide,
  type StopId,
} from '../../client/src/game/route-planner';

const origin = { x: 2050, y: 2050 };
function permutations<T>(items: T[]): T[][] {
  if (items.length === 0) return [[]];
  return items.flatMap((item, i) => permutations(items.filter((_, j) => i !== j)).map((rest) => [item, ...rest]));
}

test('road-distance and budget optimizers agree with exhaustive search, including the return leg', () => {
  const roads = new RouteRoads();
  const ids: StopId[] = ['post-office', 'binh-tay', 'ben-thanh', 'opera'];
  const possibilities = permutations(ids).flatMap((order) => order.map((_, i) => order.slice(0, i + 1)));
  for (const loop of [false, true]) {
    const distance = (stops: StopId[]) => previewRoute(roads, origin, routeTargets(stops, origin, loop)).distance;
    const sorted = possibilities.sort((a, b) => b.length - a.length || distance(a) - distance(b));
    for (const limit of [1, 3500, 6500, Infinity]) {
      const actual = sequenceStops(roads, origin, ids, loop, limit);
      const expected = sorted.find((s) => distance(s) <= limit) ?? [];
      expect(actual.length).toBe(expected.length);
      expect(distance(actual)).toBeCloseTo(distance(expected));
    }
  }
  expect(allowedDistance({ ...emptyRoute, timeLimit: 10, distanceLimit: 3000 }, cruisingSpeed(true))).toBe(1900);
  expect(allowedDistance({ ...emptyRoute, distanceLimit: 500, timeLimit: 10 }, cruisingSpeed(false))).toBe(500);
});

test('construction changes, off-route travel, stop arrivals and intentional skips update the itinerary', () => {
  const from = { x: 850, y: 1250 };
  const target = stopById('tan-dinh');
  const clear = new RouteRoads();
  const works = cityAtTick(5050).closure!;
  const blocked = new RouteRoads(works.rect);
  const original = trackRide(startPlan([target, stopById('ben-thanh')]), from, clear);
  const detour = trackRide(original, from, blocked);
  expect(detour.path.length).toBeGreaterThan(2);
  for (let i = 1; i < detour.path.length; i++)
    expect(roadSegmentClear(detour.path[i - 1], detour.path[i], [works.rect])).toBe(true);
  const otherStreet = { x: 1250, y: 1450 };
  const redirected = trackRide(detour, otherStreet, blocked);
  expect(redirected.path[0]).toEqual(otherStreet);
  expect(redirected.path.at(-1)).toEqual({ x: target.x, y: target.y });
  expect(isDrivablePoint(otherStreet)).toBeTruthy();
  expect(trackRide({ ...redirected, paused: true }, target, blocked).index).toBe(0);
  const arrived = trackRide(redirected, target, blocked);
  expect(arrived.index).toBe(1);
  const finished = nextStop(arrived, true);
  expect(finished.skipped).toEqual(['ben-thanh']);
  expect(trackRide(finished, origin, clear)).toBe(finished);
  const light = CITY_MAP.features.find((f) => f.kind === 'light')!;
  const through = [
    { x: light.x - 50, y: light.y },
    { x: light.x + 50, y: light.y },
  ];
  expect(
    routeCrossings([
      { target, path: through, distance: 100 },
      { target, path: [...through].reverse(), distance: 100 },
    ]).lights,
  ).toBe(1);
  expect(nextInstruction(through)).toBe('Đi về Đông · 100 m');
});

test('malformed route drafts recover without carrying invalid stops or budgets into a ride', () => {
  expect(readRouteDraft('{')).toEqual(emptyRoute);
  expect(readRouteDraft(JSON.stringify({ version: 2, stops: ['ben-thanh'] }))).toEqual(emptyRoute);
  expect(
    readRouteDraft(
      JSON.stringify({
        version: 1,
        stops: ['ben-thanh', 'lost', 'ben-thanh', 'opera'],
        timeLimit: -10,
        distanceLimit: 999999,
        loop: true,
        avoidWorks: 'true',
      }),
    ),
  ).toEqual({
    ...emptyRoute,
    stops: ['ben-thanh', 'opera'],
    distanceLimit: 100000,
    loop: true,
  });
});

test('a driver builds a loop, enforces a budget, and reaches the next landmark while the planner is closed', async ({
  page,
  request,
}) => {
  await page.addInitScript(() => localStorage.setItem('xeom:tutorial', 'done'));
  await page.goto('/');
  await page.locator('#username').fill('RouteDriver');
  await page.locator('button[type="submit"]').click();
  await expect(page.locator('.hud-summary')).toBeVisible();
  const openPlanner = async () => {
    await page.getByRole('button', { name: 'Hồ sơ', exact: true }).click();
    await page.getByRole('button', { name: 'Điều hành', exact: true }).click();
  };
  await openPlanner();
  const planner = page.getByRole('region', { name: 'Lộ trình địa danh' });
  await planner.getByRole('button', { name: 'Thêm tuyến khu phố' }).click();
  const list = planner.getByRole('list', { name: 'Thứ tự điểm dừng' });
  await expect(list.getByRole('listitem')).toHaveCount(3);
  await planner.getByLabel('Quay về điểm xuất phát').check();
  await planner.getByLabel('Giới hạn quãng đường').fill('1');
  await expect(planner.getByRole('button', { name: 'Bắt đầu dẫn đường' })).toBeDisabled();
  await planner.getByLabel('Giới hạn quãng đường').fill('');
  await planner.getByRole('button', { name: 'Tìm thứ tự ngắn nhất' }).click();
  const first = await list.getByRole('listitem').first().locator('span').innerText();
  await planner.getByRole('button', { name: 'Bắt đầu dẫn đường' }).click();
  await planner.getByRole('button', { name: 'Tạm dừng dẫn đường' }).click();
  await planner.getByRole('button', { name: 'Tiếp tục dẫn đường' }).click();
  await page.keyboard.press('Escape');
  const cue = page.getByRole('complementary', { name: 'Dẫn đường địa danh' });
  const target = (['ben-thanh', 'tan-dinh', 'cho-nho'] as const)
    .map(stopById)
    .find((stop) => first.includes(stop.name))!;
  await expect(cue).toContainText(target.name);
  const port = process.env.E2E_SERVER_PORT || '3003';
  const guest = await page.evaluate((host) => localStorage.getItem(`xeom:guest:${host}`), `localhost:${port}`);
  expect(
    (
      await request.post(`http://localhost:${port}/api/test/gameplay`, {
        data: { guest, action: 'position', x: target.x, y: target.y },
      })
    ).ok(),
  ).toBeTruthy();
  await expect(cue).not.toContainText(target.name);
  await expect(cue).toBeVisible();
});
