import { localBook } from './local-book';
import { assess, blankLayout, editLayout, makeBoard, type Edit, type Layout } from './transit-puzzle';

export interface Attempt {
  score: number;
  rate: number;
  accessRate: number;
  cost: number;
  win: boolean;
  plan: Layout;
}
export interface TransitSave {
  version: 1;
  day: string;
  revision: number;
  plan: Layout;
  undo: Layout[];
  redo: Layout[];
  best: Attempt | null;
  last: Attempt | null;
  attempts: number;
}
export type Move = Edit | { type: 'undo' | 'redo' | 'reset' | 'restore' | 'submit' };
export const freshTransit = (day: string): TransitSave => ({
  version: 1,
  day,
  revision: 0,
  plan: blankLayout(),
  undo: [],
  redo: [],
  best: null,
  last: null,
  attempts: 0,
});
export function applyMove(old: TransitSave, move: Move): TransitSave {
  const next = { ...old, revision: old.revision + 1 };
  if (move.type === 'submit') {
    const board = makeBoard(old.day),
      result = assess(board, old.plan);
    if (result.cost > board.budget || !result.served)
      throw Error('Cần chở được khách và nằm trong ngân sách để nộp bài.');
    const entry: Attempt = {
      plan: old.plan,
      score: result.score,
      rate: result.rate,
      accessRate: result.accessRate,
      cost: result.cost,
      win: result.win,
    };
    next.attempts++;
    next.last = entry;
    if (
      !old.best ||
      Number(entry.win) > Number(old.best.win) ||
      (entry.win === old.best.win && entry.score > old.best.score)
    )
      next.best = entry;
    return next;
  }
  if (move.type === 'undo' || move.type === 'redo') {
    const source = move.type === 'undo' ? 'undo' : 'redo',
      other = source === 'undo' ? 'redo' : 'undo';
    const last = old[source].at(-1);
    if (!last) throw Error('Không còn bước để chuyển.');
    return { ...next, plan: last, [source]: old[source].slice(0, -1), [other]: [...old[other], old.plan].slice(-16) };
  }
  let plan: Layout;
  if (move.type === 'restore') {
    if (!old.best) throw Error('Chưa có phương án đã chấm.');
    plan = old.best.plan;
  } else if (move.type === 'reset') plan = blankLayout();
  else plan = editLayout(old.plan, move as Edit);
  if (JSON.stringify(plan) === JSON.stringify(old.plan)) return old;
  return { ...next, plan, undo: [...old.undo, old.plan].slice(-16), redo: [] };
}

export function transitTransaction(day: string, change?: { revision: number; move: Move }): Promise<TransitSave> {
  return localBook(
    'xeom-transit-puzzle',
    'days',
    () => freshTransit(day),
    change && {
      revision: change.revision,
      apply: (book) => applyMove(book, change.move),
      conflict: 'Thẻ khác vừa sửa mạng. Đã tải phương án mới.',
    },
    {
      key: day,
      validate: (book) => {
        if (
          book.version !== 1 ||
          book.day !== day ||
          !Number.isSafeInteger(book.revision) ||
          !Array.isArray(book.plan?.lines) ||
          book.plan.lines.length !== 3 ||
          !Array.isArray(book.undo) ||
          !Array.isArray(book.redo)
        )
          throw Error('Bản lưu chưa tương thích.');
      },
    },
  );
}
