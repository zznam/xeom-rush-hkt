import { useState } from 'react';
import {
  CARGO_DEPOTS,
  CARGO_RIGS,
  CARGO_WAVE,
  TICK_RATE,
  cargoCondition,
  cargoLot,
  cargoPrice,
  cargoProblem,
  cargoTarget,
  type CargoPhase,
  type CargoRig,
  type CargoState,
  type Vector2D,
} from '@xeom-rush/shared';
import { network } from '../game/network';

const phaseLabel: Record<CargoPhase, string> = {
  reserved: 'Nhận tại kho',
  loaded: 'Giao hàng',
  return: 'Trả vỏ',
  done: 'Đã xong',
};
const kindLabel = { normal: 'Hàng thường', fresh: 'Hàng tươi', chemical: 'Hóa chất', fragile: 'Dễ vỡ' };
const credits = (n: number) => n.toLocaleString('vi-VN') + ' tín';
const timeLeft = (until: number, tick: number) => Math.ceil((until - tick) / TICK_RATE);
export function CargoGuide({ state, tick, player }: { state?: CargoState; tick: number; player: Vector2D | null }) {
  const manifest = state?.manifest;
  if (!manifest || !player) return null;
  const depot = cargoTarget(manifest);
  const item = manifest.items[manifest.focus];
  const seconds = timeLeft(item.due, tick);
  return (
    <div className='trip-guide' aria-label='Chỉ đường bến hàng'>
      <small className='hud-label'>VẬN ĐƠN · {CARGO_RIGS[manifest.rig].name}</small>
      <h3>
        {manifest.service === 'routing' ? 'Đóng gói lại' : phaseLabel[item.phase]} · {depot.name}
      </h3>
      <p>
        {cargoLot(item.lot).name} · cách {Math.ceil(Math.hypot(depot.x - player.x, depot.y - player.y))} m
      </p>
      <p>
        {item.phase === 'return'
          ? 'Hoàn vỏ nhận thêm 450 tín'
          : seconds >= 0
            ? `Còn ${seconds}s trước hạn giao`
            : `Trễ ${-seconds}s · cước còn 65%`}
      </p>
    </div>
  );
}
export function CargoExchange({
  state,
  tick,
  busy,
  onDrive,
}: {
  state?: CargoState;
  tick: number;
  busy: boolean;
  onDrive: () => void;
}) {
  const [rig, setRig] = useState<CargoRig>('rack');
  const [lots, setLots] = useState<number[]>([]);
  const [confirm, setConfirm] = useState(false);
  if (!state) return <p>Bến hàng chưa mở ở thành phố này.</p>;
  const manifest = state.manifest;
  const problem = cargoProblem(lots, rig);
  const stockOut = lots.some((i) => !state.stock[i]);
  const receipt = state.receipt;
  return (
    <section className='cargo-exchange' aria-label='Sàn bến hàng'>
      <h3>Bến hàng thành phố</h3>
      <p>
        Sổ cước trong ca: <strong>{credits(state.balance)}</strong>. Tín vận tải được quyết toán khi đóng vận đơn.
      </p>
      {manifest ? (
        <>
          <h4>Vận đơn đang chạy · {CARGO_RIGS[manifest.rig].name}</h4>
          <p>Điểm hẹn: {cargoTarget(manifest).name}. Lại gần để tự nhận, giao hoặc hoàn vỏ tất cả kiện ở đó.</p>
          <button onClick={onDrive}>Lái tới điểm hẹn</button>
          <ul>
            {manifest.items.map((item, i) => (
              <li key={item.lot}>
                <strong>{cargoLot(item.lot).name}</strong> · {phaseLabel[item.phase]} · tình trạng{' '}
                {cargoCondition(item, manifest.rig, tick)}%
                {item.phase !== 'done' && (
                  <div>
                    <button
                      disabled={manifest.focus === i && manifest.service !== 'routing'}
                      onClick={() => network.command('cargo-focus', String(item.lot))}
                    >
                      Ưu tiên {cargoLot(item.lot).name}
                    </button>
                    {item.phase === 'return' && (
                      <button onClick={() => network.command('cargo-waive', String(item.lot))}>Bỏ tiền hoàn vỏ</button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
          <p>
            {manifest.service === 'used'
              ? 'Đã dùng lượt đóng gói.'
              : 'Tại kho trung chuyển, đóng gói lại khôi phục tối đa 35 điểm hư hại mỗi kiện đang chở. Phí 250 tín.'}
          </p>
          <button
            disabled={manifest.service !== 'ready' || !manifest.items.some((i) => i.phase === 'loaded' && i.damage > 0)}
            onClick={() => network.command('cargo-service')}
          >
            Ghé kho đóng gói lại
          </button>
          {confirm ? (
            <div>
              <p>Đóng vận đơn? Kiện chưa nhận trả về kho trong cùng đợt, hàng chưa giao mất cước.</p>
              <button
                onClick={() => {
                  network.command('cargo-cancel');
                  setConfirm(false);
                }}
              >
                Xác nhận ngừng chở
              </button>{' '}
              <button onClick={() => setConfirm(false)}>Giữ vận đơn</button>
            </div>
          ) : (
            <button onClick={() => setConfirm(true)}>Ngừng chở hàng</button>
          )}
        </>
      ) : (
        <>
          <p>
            Đợt {state.wave + 1} còn {timeLeft((state.wave + 1) * CARGO_WAVE, tick)}s. Mỗi đợt có một lô được thưởng 750
            tín. Gộp hai lượt giao tại cùng điểm nhận thêm 400 tín.
          </p>
          <label>
            Thùng hàng{' '}
            <select value={rig} onChange={(e) => setRig(e.target.value as CargoRig)}>
              {Object.entries(CARGO_RIGS).map(([key, r]) => (
                <option key={key} value={key}>
                  {r.name} · {r.capacity} kg
                </option>
              ))}
            </select>
          </label>
          <p>
            {rig === 'rack'
              ? 'Giá rộng chở tối đa 8 kg.'
              : rig === 'cold'
                ? 'Thùng lạnh làm chậm hư hao hàng tươi gấp ba lần.'
                : 'Đệm chống sốc giảm khoảng hai phần ba hư hại do va đập.'}
          </p>
          <fieldset>
            <legend>
              Chọn tối đa ba lô · {lots.reduce((n, i) => n + cargoLot(i).weight, 0)}/{CARGO_RIGS[rig].capacity} kg
            </legend>
            {state.stock.map((remaining, i) => {
              const lot = cargoLot(i);
              return (
                <p key={i}>
                  <label>
                    <input
                      type='checkbox'
                      checked={lots.includes(i)}
                      disabled={!remaining && !lots.includes(i)}
                      onChange={(e) => setLots(e.target.checked ? [...lots, i] : lots.filter((l) => l !== i))}
                    />{' '}
                    {lot.name} · {kindLabel[lot.type]} · {lot.weight} kg · {credits(cargoPrice(i, state.wave))}
                  </label>
                  <br />
                  {CARGO_DEPOTS[lot.origin].name} → {CARGO_DEPOTS[lot.destination].name} · hạn {lot.seconds}s · còn{' '}
                  {remaining}
                  {lot.returns ? ' · hoàn vỏ +450 tín' : ''}
                </p>
              );
            })}
          </fieldset>
          <p role='status'>
            {busy
              ? 'Hãy hoàn tất chuyến đang chạy.'
              : stockOut
                ? 'Lô đã hết, hãy chọn lại.'
                : problem || 'Vận đơn đủ điều kiện.'}
          </p>
          <button
            disabled={busy || stockOut || !!problem}
            onClick={() => {
              network.command('cargo-book', rig, `${state.wave}:${lots.join(',')}`);
              setConfirm(false);
            }}
          >
            Chốt vận đơn
          </button>
        </>
      )}
      {receipt && (
        <details>
          <summary>Phiếu quyết toán · {credits(receipt.paid)}</summary>
          <p>
            {receipt.cancelled ? 'Đóng sớm' : 'Hoàn tất'} · thưởng gộp {credits(receipt.combined)} · phí đóng gói{' '}
            {credits(receipt.fees)}
          </p>
          <ul>
            {receipt.items.map((item) => (
              <li key={item.lot}>
                {cargoLot(item.lot).name} · {credits(item.earned)} ·{' '}
                {item.phase === 'reserved' || item.phase === 'loaded'
                  ? 'Chưa giao'
                  : item.late
                    ? 'Giao muộn'
                    : 'Đúng hạn'}{' '}
                · {item.condition}%
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
