import { loadShifts, type ShiftRecord } from './shift-notebook';

export type ContractId = 'apprentice' | 'guardian' | 'economist' | 'growth' | 'captain';
interface Contract {
  id: ContractId;
  name: string;
  task: string;
  requires: ContractId[];
  shifts: number;
  payout: number;
}
export const CONTRACTS: Record<ContractId, Contract> = {
  apprentice: {
    id: 'apprentice',
    name: 'Mở bến',
    task: 'Cộng dồn 3 chuyến đã trả khách.',
    requires: [],
    shifts: 4,
    payout: 3,
  },
  guardian: {
    id: 'guardian',
    name: 'Người giữ phố',
    task: 'Có chuyến an toàn và không bị phạt trong 2 ca liên tiếp.',
    requires: ['apprentice'],
    shifts: 4,
    payout: 4,
  },
  economist: {
    id: 'economist',
    name: 'Tuyến có lãi',
    task: 'Trong cùng một ca, đi ít nhất 500 m, trả 2 khách và đạt 10.000đ/km.',
    requires: ['apprentice'],
    shifts: 3,
    payout: 4,
  },
  growth: {
    id: 'growth',
    name: 'Vượt mốc thu nhập',
    task: 'Lập mốc bằng ca có khách và thu nhập dương đầu tiên. Một ca sau có khách phải vượt mốc ít nhất 10%.',
    requires: ['economist'],
    shifts: 4,
    payout: 5,
  },
  captain: {
    id: 'captain',
    name: 'Đội trưởng bến xe',
    task: 'Qua 3 chặng ở 3 ca khác nhau theo thứ tự: trả 2 khách, có 1 chuyến an toàn không bị phạt, rồi đi 1.000 m và trả khách.',
    requires: ['growth', 'guardian'],
    shifts: 5,
    payout: 7,
  },
};
type Terms = 'standard' | 'express';
export interface ContractRun {
  id: string;
  contract: ContractId;
  terms: Terms;
  eligibleAfter: number;
  shifts: ShiftRecord[];
  ignored: string | null;
  extended: boolean;
}
type Medal = 'silver' | 'gold';
interface Receipt {
  run: string;
  contract: ContractId;
  endedAt: number;
  shifts: number;
  outcome: 'claimed' | 'closed';
  reward: number;
}
export interface ContractBook {
  vouchers: number;
  medals: Partial<Record<ContractId, Medal>>;
  active: ContractRun | null;
  history: Receipt[];
}
export const initialBook = (): ContractBook => ({ vouchers: 0, medals: {}, active: null, history: [] });
export const budget = (contract: Contract, terms: Terms) => contract.shifts - Number(terms === 'express');
export const basePayout = (contract: Contract, terms: Terms) => contract.payout * (terms === 'express' ? 2 : 1);
export const requiredContracts = (book: ContractBook, contract: Contract) =>
  contract.requires.filter((id) => !book.medals[id]);

export function contractProgress(run: ContractRun) {
  const rides = run.shifts;
  const vn = (n: number) => n.toLocaleString('vi-VN');
  const safe = (s: ShiftRecord) => s.cleanTrips >= 1 && s.fines === 0;
  switch (run.contract) {
    case 'apprentice': {
      const total = rides.reduce((n, s) => n + s.deliveries, 0);
      return { value: Math.min(3, total), target: 3, detail: `${total}/3 chuyến` };
    }
    case 'guardian': {
      const streak = rides.reduce((n, s) => (safe(s) ? n + 1 : 0), 0);
      return { value: Math.min(2, streak), target: 2, detail: `${streak}/2 ca an toàn liên tiếp` };
    }
    case 'economist': {
      const qualified = rides.filter((s) => s.deliveries >= 2 && s.distance >= 500);
      const rate = Math.max(0, ...qualified.map((s) => Math.floor((s.score * 1000) / s.distance)));
      return { value: Math.min(10000, rate), target: 10000, detail: `Tốt nhất ở ca đạt điều kiện: ${vn(rate)}đ/km` };
    }
    case 'growth': {
      const eligible = rides.filter((s) => s.deliveries > 0 && s.score > 0);
      const baseline = eligible[0]?.score;
      if (!baseline) return { value: 0, target: 1, detail: 'Chưa lập mốc thu nhập.' };
      const target = Math.ceil((baseline * 11) / 10);
      const best = Math.max(0, ...eligible.slice(1).map((s) => s.score));
      return {
        value: Math.min(best, target),
        target,
        detail: `Mốc ${vn(baseline)}đ · tốt nhất sau mốc ${vn(best)}đ / ${vn(target)}đ`,
      };
    }
    case 'captain': {
      const stages = [
        (s: ShiftRecord) => s.deliveries >= 2,
        safe,
        (s: ShiftRecord) => s.deliveries >= 1 && s.distance >= 1000,
      ];
      const done = rides.reduce((n, s) => (stages[n]?.(s) ? n + 1 : n), 0);
      return {
        value: done,
        target: 3,
        detail: [
          'Chặng 1: trả 2 khách.',
          'Chặng 2: đi an toàn, không bị phạt.',
          'Chặng 3: đi 1.000 m và trả khách.',
          'Đã qua đủ 3 chặng.',
        ][done],
      };
    }
  }
}

export function runStatus(run: ContractRun) {
  const { value, target } = contractProgress(run);
  if (value >= target) return 'won';
  return run.shifts.length >= budget(CONTRACTS[run.contract], run.terms) + Number(run.extended) ? 'expired' : 'open';
}
export function rewardFor(run: ContractRun) {
  const contract = CONTRACTS[run.contract];
  const early = run.shifts.length < budget(contract, run.terms) && !run.ignored && !run.extended;
  return { early, total: basePayout(contract, run.terms) + (early ? 2 : 0) };
}

export type ContractAction =
  | { type: 'accept'; contract: ContractId; terms: Terms; id: string; now: number }
  | { type: 'shift'; shift: ShiftRecord }
  | { type: 'extend' | 'rewind' | 'claim' | 'close'; runId: string; now: number; shiftId?: string };

export function applyContract(book: ContractBook, action: ContractAction): ContractBook {
  const run = book.active;
  if (action.type === 'accept') {
    if (run || requiredContracts(book, CONTRACTS[action.contract]).length) return book;
    return {
      ...book,
      active: {
        id: action.id,
        contract: action.contract,
        terms: action.terms,
        eligibleAfter: action.now,
        shifts: [],
        ignored: null,
        extended: false,
      },
    };
  }
  if (!run) return book;
  const status = runStatus(run);
  if (action.type === 'shift') {
    const s = action.shift;
    if (
      status !== 'open' ||
      s.mode !== 'career' ||
      s.endedAt <= run.eligibleAfter ||
      s.id === run.ignored ||
      run.shifts.some((ride) => ride.id === s.id)
    )
      return book;
    return {
      ...book,
      active: { ...run, shifts: [...run.shifts, s].sort((a, b) => a.endedAt - b.endedAt || a.id.localeCompare(b.id)) },
    };
  }
  if (run.id !== action.runId) return book;
  if (action.type === 'extend') {
    if (run.extended || status !== 'expired' || book.vouchers < 2) return book;
    return { ...book, vouchers: book.vouchers - 2, active: { ...run, eligibleAfter: action.now, extended: true } };
  }
  if (action.type === 'rewind') {
    const last = run.shifts.at(-1);
    if (!last || action.shiftId !== last.id || run.ignored || status === 'won' || book.vouchers < 1) return book;
    return {
      ...book,
      vouchers: book.vouchers - 1,
      active: { ...run, eligibleAfter: action.now, ignored: last.id, shifts: run.shifts.slice(0, -1) },
    };
  }
  const claimed = action.type === 'claim';
  if (claimed !== (status === 'won')) return book;
  const reward = claimed ? rewardFor(run).total : 0;
  const medals = { ...book.medals };
  if (claimed && medals[run.contract] !== 'gold') medals[run.contract] = run.terms === 'express' ? 'gold' : 'silver';
  const receipt: Receipt = {
    run: run.id,
    contract: run.contract,
    endedAt: action.now,
    shifts: run.shifts.length,
    outcome: claimed ? 'claimed' : 'closed',
    reward,
  };
  return { vouchers: book.vouchers + reward, medals, active: null, history: [receipt, ...book.history].slice(0, 20) };
}

// Read, decide and write in one transaction so two tabs cannot claim or spend the same vouchers.
const STORE = 'contracts';
const CHANNEL = 'xeom:career-contracts';
async function transaction(change: (book: ContractBook) => ContractBook): Promise<ContractBook> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('xeom-career-contracts', 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      const read = store.get('book');
      let result: ContractBook;
      let changed = false;
      read.onsuccess = () => {
        const book: ContractBook = read.result ?? initialBook();
        result = change(book);
        changed = result !== book;
        if (changed) store.put(result, 'book');
      };
      tx.oncomplete = () => {
        db.close();
        if (changed) {
          window.dispatchEvent(new Event(CHANNEL));
          if (typeof BroadcastChannel !== 'undefined') {
            const channel = new BroadcastChannel(CHANNEL);
            channel.postMessage('changed');
            channel.close();
          }
        }
        resolve(result);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}
export const readContracts = () => transaction((book) => book);
export const performContractAction = (action: ContractAction) => transaction((book) => applyContract(book, action));
export async function settleCareerShift(record: ShiftRecord) {
  if (record.mode !== 'career') return;
  try {
    await performContractAction({ type: 'shift', shift: record });
  } catch {
    // Opening the board retries from the notebook after a temporary storage failure.
  }
}
export const recoverContracts = () =>
  transaction((book) =>
    loadShifts()
      .reverse()
      .reduce((state, shift) => applyContract(state, { type: 'shift', shift }), book),
  );
export function watchContracts(update: () => void) {
  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(CHANNEL) : null;
  channel?.addEventListener('message', update);
  window.addEventListener(CHANNEL, update);
  window.addEventListener('focus', update);
  return () => {
    channel?.close();
    window.removeEventListener(CHANNEL, update);
    window.removeEventListener('focus', update);
  };
}
