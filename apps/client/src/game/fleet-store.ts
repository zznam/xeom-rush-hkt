import { applyFleet, emptyFleet, type FleetAction, type FleetBook } from './fleet';
import { localBook } from './local-book';

interface Change {
  revision: number;
  action: FleetAction;
}
export function fleetTransaction(change?: Change): Promise<FleetBook> {
  return localBook(
    'xeom-fleet',
    'seasons',
    emptyFleet,
    change && {
      revision: change.revision,
      apply: (book) => applyFleet(book, change.action),
      conflict: 'Đội xe đã cập nhật ở cửa sổ khác. Kiểm tra lại lệnh.',
    },
  );
}
