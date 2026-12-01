import {
  SHUTTLE_BUSES,
  SHUTTLE_DWELL,
  SHUTTLE_HEADWAY,
  SHUTTLE_LINES,
  SHUTTLE_RADIUS,
  TICK_RATE,
  dueAt,
  isRequestStop,
  shuttleAllocation,
  shuttleKey,
  shuttleSlotBit,
  shuttleStop,
  shuttleTarget,
  type ShuttleBus,
  type ShuttleGroup,
  type ShuttleReceipt,
  type ShuttleRun,
  type ShuttleState,
  type Vector2D,
} from '@xeom-rush/shared';

interface Account {
  run: ShuttleRun | null;
  balance: number;
  last: ShuttleReceipt | null;
}
const departureKey = (line: number, reverse: boolean, slot: number) => [line, Number(reverse), slot].join('.');
const near = (r: ShuttleRun, p: Vector2D) => {
  const stop = shuttleTarget(r)!;
  return Math.hypot(stop.x - p.x, stop.y - p.y) <= SHUTTLE_RADIUS;
};
function waitingAt(r: ShuttleRun, tick: number): ShuttleGroup[] {
  const from = r.call,
    end = r.offsets.length - 1,
    due = dueAt(r);
  if (from === end) return [];
  const cohort = (
    id: string,
    kind: ShuttleGroup['kind'],
    count: number,
    to: number,
    ready: number,
    expires: number,
  ) => ({ id, kind, count, from, to, ready, expires });
  const result = [
    cohort('near', 'local', 1, from + 1, tick, tick + 22 * TICK_RATE),
    cohort('group', 'local', 2 + ((r.slot + from) % 2), end, tick, tick + 16 * TICK_RATE),
  ];
  if (from % 2 === 0)
    result.push(cohort('ramp', 'accessible', 1, Math.min(end, from + 2), tick, tick + 30 * TICK_RATE));
  if (from === 2) result.push(cohort('transfer', 'transfer', 2, end, due + 2 * TICK_RATE, due + 10 * TICK_RATE));
  return result;
}
export class ShuttleService {
  private accounts = new Map<string, Account>();
  private slots = new Set<string>();
  private lastDeparture = new Map<string, number>();
  private wave = -1;
  private refresh(tick: number) {
    const next = Math.ceil(tick / SHUTTLE_HEADWAY);
    if (next !== this.wave) {
      this.wave = next;
      for (const key of this.slots) if (Number(key.split('.')[2]) < next) this.slots.delete(key);
    }
    return next;
  }
  active(id: string) {
    return !!this.accounts.get(id)?.run;
  }
  view(id: string, tick: number): ShuttleState {
    const next = this.refresh(tick);
    let occupied = 0;
    for (const key of this.slots) {
      const [line, dir, slot] = key.split('.').map(Number);
      if (slot >= next && slot <= next + 1) occupied |= shuttleSlotBit(line, !!dir, slot - next);
    }
    const account = this.accounts.get(id);
    return {
      nextSlot: next,
      occupied,
      run: account?.run ?? null,
      last: account?.last ?? null,
      balance: account?.balance ?? 0,
    };
  }
  book(id: string, selection: string, bus: string, tick: number, speed: number) {
    if (this.active(id) || !Object.hasOwn(SHUTTLE_BUSES, bus) || !/^\d\.[01]\.\d{1,10}$/.test(selection))
      return 'Chọn suất xe và cấu hình hợp lệ.';
    const [line, dir, slot] = selection.split('.').map(Number);
    const next = this.refresh(tick);
    if (!SHUTTLE_LINES[line] || slot < next || slot > next + 1 || this.slots.has(departureKey(line, !!dir, slot)))
      return 'Suất biểu đồ đã đổi hoặc có tài xế nhận.';
    const reverse = !!dir,
      offsets = [0];
    for (let i = 1; i < SHUTTLE_LINES[line].stops.length; i++) {
      const a = shuttleStop(line, reverse, i - 1),
        b = shuttleStop(line, reverse, i);
      offsets.push(offsets[i - 1] + Math.ceil(((Math.abs(a.x - b.x) + Math.abs(a.y - b.y)) / speed + 5) * TICK_RATE));
    }
    const account = this.accounts.get(id) ?? { run: null, balance: 0, last: null };
    account.run = {
      line,
      reverse,
      slot,
      bus: bus as ShuttleBus,
      call: 0,
      offsets,
      doors: false,
      hold: false,
      ramp: false,
      dwellUntil: 0,
      called: false,
      waiting: [],
      riders: [],
      logs: [],
      delivered: 0,
      tickets: 0,
      transferPay: 0,
      carePay: 0,
      spacingPay: 0,
      timePay: 0,
      discomfort: 0,
      boardedHere: 0,
      alightedHere: 0,
    };
    this.accounts.set(id, account);
    this.slots.add(departureKey(line, reverse, slot));
    return '';
  }
  command(id: string, action: string, target: string, token: string, p: Vector2D, tick: number) {
    const run = this.accounts.get(id)?.run;
    if (!run || token !== shuttleKey(run)) return 'Trạng thái tuyến đã đổi, hãy xem lại điểm dừng.';
    if (action === 'shuttle-cancel') {
      this.settle(id, false);
      return '';
    }
    if (action === 'shuttle-skip') {
      if (!isRequestStop(run) || run.called || run.riders.some((r) => r.to === run.call))
        return 'Trạm này cần ghé hoặc đã mở cửa.';
      this.logAndAdvance(run, tick, true);
      return '';
    }
    if (!near(run, p)) return 'Đưa xe vào vòng trạm trước khi thao tác.';
    if (action === 'shuttle-open') {
      if (run.doors) return '';
      run.doors = true;
      run.dwellUntil = Math.max(run.dwellUntil, tick + SHUTTLE_DWELL);
      run.ramp = false;
      if (!run.called) {
        run.called = true;
        for (const party of run.riders.filter((r) => r.to === run.call)) {
          run.delivered += party.count;
          run.alightedHere += party.count;
          run.tickets += party.count * (run.call - party.from) * 100;
          run.carePay += party.kind === 'accessible' ? 90 : 0;
          run.transferPay += party.kind === 'transfer' ? party.count * 60 : 0;
          run.discomfort += party.standing * party.jolts * 15;
        }
        run.riders = run.riders.filter((r) => r.to !== run.call);
        run.waiting = waitingAt(run, tick);
      }
      if (run.call === run.offsets.length - 1) {
        this.logAndAdvance(run, tick, false);
        this.settle(id, true);
      }
      return '';
    }
    if (!run.doors) return 'Mở cửa trạm để phục vụ khách.';
    if (action === 'shuttle-ramp') {
      if (!SHUTTLE_BUSES[run.bus].ramp || run.ramp) return 'Không thể hạ cầu lên xe.';
      run.ramp = true;
      run.dwellUntil = Math.max(run.dwellUntil, tick + 2 * TICK_RATE);
      return '';
    }
    if (action === 'shuttle-board') {
      const group = run.waiting.find((g) => g.id === target);
      if (!group || tick < group.ready || tick > group.expires) return 'Nhóm khách chưa đến hoặc đã rời trạm.';
      const allocation = shuttleAllocation(run, group);
      if (!allocation) return 'Thiếu chỗ phù hợp hoặc chưa hạ cầu cho xe lăn.';
      run.riders.push({ ...group, ...allocation, jolts: 0 });
      run.waiting = run.waiting.filter((g) => g.id !== target);
      run.boardedHere += group.count;
      run.dwellUntil = Math.max(run.dwellUntil, tick + Math.ceil(TICK_RATE / 2));
      return '';
    }
    if (action === 'shuttle-hold') {
      run.hold = target === 'on';
      return '';
    }
    if (action === 'shuttle-depart') {
      if (tick < run.dwellUntil) return 'Cửa đang phục vụ. Chờ hết thời gian dừng.';
      this.logAndAdvance(run, tick, false);
      return '';
    }
    return 'Lệnh tuyến không hợp lệ.';
  }
  advance(id: string, p: Vector2D, tick: number) {
    const run = this.accounts.get(id)?.run;
    if (!run?.doors) return;
    if (!near(run, p)) {
      run.doors = false;
      run.hold = false;
      run.ramp = false;
      return;
    }
    if (run.hold && tick >= Math.max(run.dwellUntil, dueAt(run))) this.logAndAdvance(run, tick, false);
  }
  violation(id: string) {
    for (const party of this.accounts.get(id)?.run?.riders ?? [])
      if (party.standing) party.jolts = Math.min(4, party.jolts + 1);
  }
  private logAndAdvance(run: ShuttleRun, tick: number, skipped: boolean) {
    const key = [run.line, Number(run.reverse), run.call].join('.');
    const prev = this.lastDeparture.get(key);
    const spacing = prev === undefined || skipped ? null : tick - prev;
    const target = dueAt(run);
    if (!skipped) {
      this.lastDeparture.set(key, tick);
      if (run.boardedHere + run.alightedHere + run.riders.length > 0) {
        if (Math.abs(tick - target) <= 3 * TICK_RATE) run.timePay += 80;
        if (spacing !== null && Math.abs(spacing - SHUTTLE_HEADWAY) <= 4 * TICK_RATE) run.spacingPay += 60;
      }
    }
    run.logs.push({
      stop: run.call,
      target,
      actual: tick,
      spacing,
      board: run.boardedHere,
      alight: run.alightedHere,
      skipped,
    });
    run.call++;
    run.boardedHere = 0;
    run.alightedHere = 0;
    run.ramp = false;
    run.called = false;
    run.doors = false;
    run.hold = false;
    run.waiting = [];
  }
  private settle(id: string, finished: boolean) {
    const account = this.accounts.get(id)!;
    const r = account.run!;
    if (!r.logs.length) this.slots.delete(departureKey(r.line, r.reverse, r.slot));
    const total = Math.max(
      0,
      r.tickets + r.carePay + r.transferPay + (r.delivered ? r.timePay + r.spacingPay : 0) - r.discomfort,
    );
    account.last = {
      line: r.line,
      reverse: r.reverse,
      slot: r.slot,
      finished,
      logs: r.logs,
      delivered: r.delivered,
      tickets: r.tickets,
      carePay: r.carePay,
      transferPay: r.transferPay,
      timePay: r.delivered ? r.timePay : 0,
      spacingPay: r.delivered ? r.spacingPay : 0,
      discomfort: r.discomfort,
      total,
    };
    account.balance += total;
    account.run = null;
  }
  remove(id: string) {
    if (this.active(id)) this.settle(id, false);
    this.accounts.delete(id);
  }
}
