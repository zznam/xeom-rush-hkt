import { expect, test } from '@playwright/test';
import {
  applyContract,
  contractProgress,
  initialBook,
  runStatus,
  type ContractBook,
  type ContractId,
} from '../../client/src/game/career-contracts';
import type { ShiftRecord } from '../../client/src/game/shift-notebook';

const accept = (id: ContractId, book: ContractBook = initialBook(), express = false) =>
  applyContract(book, { type: 'accept', contract: id, terms: express ? 'express' : 'standard', id: 'run', now: 10 });
const settle = (book: ContractBook, time: number, fields: Partial<ShiftRecord> = {}) =>
  applyContract(book, {
    type: 'shift',
    shift: {
      id: String(time),
      endedAt: time,
      mode: 'career',
      score: 0,
      deliveries: 0,
      cleanTrips: 0,
      distance: 0,
      fines: 0,
      ...fields,
    },
  });
const unlocked = (): ContractBook => ({
  ...initialBook(),
  medals: { apprentice: 'silver', economist: 'silver', guardian: 'silver', growth: 'silver' },
  vouchers: 3,
});

test('contracts credit new city shifts once, award express medals, and open branches on claim', () => {
  const book = accept('apprentice', initialBook(), true);
  expect(accept('economist').active).toBeNull();
  expect(settle(book, 10, { deliveries: 3 })).toBe(book);
  expect(settle(book, 11, { mode: 'friends', deliveries: 3 })).toBe(book);
  expect(settle(book, 11, { mode: 'sandbox', deliveries: 3 })).toBe(book);
  const first = settle(book, 11, { deliveries: 2 });
  expect(settle(first, 11, { deliveries: 2 })).toBe(first);
  const won = settle(first, 12, { deliveries: 1 });
  expect(runStatus(won.active!)).toBe('won');
  expect(applyContract(won, { type: 'close', runId: 'run', now: 15 })).toBe(won);
  const claimed = applyContract(won, { type: 'claim', runId: 'run', now: 15 });
  expect(claimed).toMatchObject({
    vouchers: 8,
    medals: { apprentice: 'gold' },
    active: null,
    history: [{ reward: 8, outcome: 'claimed' }],
  });
  expect(accept('economist', claimed).active?.contract).toBe('economist');
  expect(accept('captain', claimed)).toBe(claimed);
  expect(applyContract(claimed, { type: 'claim', runId: 'run', now: 16 })).toBe(claimed);
});

test('contract branches enforce streak resets, per-shift efficiency gates, a personal baseline, and ordered stages', () => {
  const safe = { cleanTrips: 1, deliveries: 1 };
  const guardian = settle(
    settle(settle(accept('guardian', unlocked()), 11, safe), 12, { ...safe, fines: 5 }),
    13,
    safe,
  );
  expect(contractProgress(guardian.active!).value).toBe(1);
  expect(runStatus(settle(guardian, 14, safe).active!)).toBe('won');
  const economy = settle(accept('economist', unlocked()), 11, { deliveries: 2, distance: 499, score: 100000 });
  expect(contractProgress(economy.active!).value).toBe(0);
  expect(runStatus(settle(economy, 12, { deliveries: 2, distance: 500, score: 5000 }).active!)).toBe('won');
  const growth = settle(settle(accept('growth', unlocked()), 11, { score: 9999 }), 12, { deliveries: 1, score: 101 });
  expect(contractProgress(growth.active!).target).toBe(112);
  expect(runStatus(settle(growth, 13, { deliveries: 1, score: 112 }).active!)).toBe('won');
  const rides = { ...safe, deliveries: 2, distance: 1000 };
  const stageOne = settle(accept('captain', unlocked()), 11, rides);
  expect(contractProgress(stageOne.active!).value).toBe(1);
  const stageTwo = settle(stageOne, 12, rides);
  expect(contractProgress(stageTwo.active!).value).toBe(2);
  expect(runStatus(settle(stageTwo, 13, rides).active!)).toBe('won');
});

test('recovery vouchers charge once, enforce fresh shifts and allow a clean retry after closure', () => {
  let state = accept('economist', unlocked(), true);
  state = settle(settle(state, 11), 12);
  expect(runStatus(state.active!)).toBe('expired');
  const extended = applyContract(state, { type: 'extend', runId: 'run', now: 14 });
  expect(extended.vouchers).toBe(1);
  expect(settle(extended, 13)).toBe(extended);
  expect(applyContract(extended, { type: 'extend', runId: 'run', now: 15 })).toBe(extended);
  const last = settle(extended, 16);
  expect(runStatus(last.active!)).toBe('expired');
  const rewind = applyContract(last, { type: 'rewind', runId: 'run', shiftId: '16', now: 18 });
  expect(rewind.vouchers).toBe(0);
  expect(settle(rewind, 19, { id: '16' })).toBe(rewind);
  expect(runStatus(rewind.active!)).toBe('open');
  const end = applyContract(rewind, { type: 'close', runId: 'run', now: 20 });
  expect(end.history[0].outcome).toBe('closed');
  const retry = applyContract(end, { type: 'accept', terms: 'standard', id: 'retry', contract: 'economist', now: 21 });
  expect(retry.active?.shifts).toEqual([]);
  expect(applyContract(retry, { type: 'close', runId: 'run', now: 22 })).toBe(retry);
});

test('replaying keeps the best medal and only early unassisted runs earn the extra vouchers', () => {
  const book = { ...unlocked(), medals: { apprentice: 'gold' as const } };
  const late = settle(settle(settle(settle(accept('apprentice', book), 11), 12), 13), 14, { deliveries: 3 });
  const done = applyContract(late, { type: 'claim', runId: 'run', now: 15 });
  expect(done.medals.apprentice).toBe('gold');
  expect(done.history[0].reward).toBe(3);
  const failed = settle(settle(settle(accept('apprentice', initialBook(), true), 11), 12), 13);
  expect(runStatus(failed.active!)).toBe('expired');
  expect(applyContract(failed, { type: 'extend', runId: 'run', now: 14 })).toBe(failed);
  expect(applyContract(failed, { type: 'rewind', runId: 'run', shiftId: '13', now: 14 })).toBe(failed);
});

test('a signed contract records an ended city shift and can be resumed or closed after rejoining', async ({ page }) => {
  test.setTimeout(60_000);
  const join = async () => {
    await page.goto('/');
    await page.locator('#username').fill('HopDong');
    await page.locator('button[type="submit"]').click();
    await expect(page.locator('.hud-summary')).toBeVisible();
  };
  const open = async () => {
    await page.getByRole('button', { name: 'Hồ sơ', exact: true }).click();
    await page.getByRole('button', { name: 'Hợp đồng nghề', exact: true }).click();
    return page.getByRole('region', { name: 'Hợp đồng bến xe' });
  };
  await page.addInitScript(() => localStorage.setItem('xeom:tutorial', 'done'));
  await join();
  const board = await open();
  await board.getByLabel('Chọn tuyến hợp đồng').selectOption('captain');
  await expect(board.getByRole('button', { name: 'Ký hợp đồng' })).toBeDisabled();
  await board.getByLabel('Chọn tuyến hợp đồng').selectOption('apprentice');
  await board.getByRole('button', { name: 'Ký hợp đồng' }).click();
  await expect(board.getByRole('progressbar')).toHaveAttribute('value', '0');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Kết thúc', exact: true }).click();
  const results = page.getByRole('dialog', { name: 'Kết quả ca xe' });
  await expect(results.getByText('Đã lưu vào nhật ký ca xe trên trình duyệt.')).toBeVisible();
  await results.getByRole('button', { name: 'Chơi tiếp ↗' }).click();
  await join();
  await open();
  await expect(board.getByText('Đã dùng 1 ca.')).toBeVisible();
  await board.getByText('Các ca tính vào hợp đồng').click();
  await expect(board.locator('details ol li').first()).toContainText('chuyến');
  await board.getByRole('button', { name: 'Đóng hợp đồng', exact: true }).click();
  await board.getByRole('button', { name: 'Giữ hợp đồng' }).click();
  await expect(board.getByText('Đã dùng 1 ca.')).toBeVisible();
  await board.getByRole('button', { name: 'Đóng hợp đồng', exact: true }).click();
  await board.getByRole('button', { name: 'Xác nhận đóng hợp đồng' }).click();
  await board.getByText('Biên nhận hợp đồng (1)').click();
  await expect(board.getByText(/Mở bến.*1 ca.*Đã đóng/)).toBeVisible();
});
