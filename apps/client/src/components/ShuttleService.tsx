import { useState } from 'react';
import {
  SHUTTLE_BUSES,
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
  shuttleUsed,
  type ShuttleState,
  type ShuttleBus,
  type ShuttleRun,
  type ShuttleGroup,
  type Vector2D,
} from '@xeom-rush/shared';
import { network } from '../game/network';

const seconds = (ticks: number) => Math.ceil(ticks / TICK_RATE);
const pay = (value: number) => value.toLocaleString('vi-VN') + ' tín';
const clock = (delta: number) => (delta >= 0 ? `còn ${seconds(delta)}s` : `trễ ${seconds(-delta)}s`);
const partyName = (group: ShuttleGroup) =>
  ({ near: 'Khách chặng ngắn', group: 'Nhóm đi chung', ramp: 'Khách xe lăn', transfer: 'Khách nối tuyến' })[group.id] ??
  'Khách';
const command = (r: ShuttleRun, action: string, target = '') => network.command(action, target, shuttleKey(r));
export function ShuttleGuide({ state, tick, player }: { state?: ShuttleState; tick: number; player: Vector2D | null }) {
  const run = state?.run;
  if (!run || !player) return null;
  const stop = shuttleTarget(run)!;
  const distance = Math.ceil(Math.hypot(player.x - stop.x, player.y - stop.y));
  const local = run.waiting.find((g) => g.id === 'near');
  return (
    <div className='trip-guide' aria-label='Chỉ dẫn xe tuyến'>
      <small className='hud-label'>
        XE TUYẾN · TRẠM {run.call + 1}/{run.offsets.length}
      </small>
      <h3>
        {stop.name} · {distance} m
      </h3>
      <p>
        {run.doors ? 'Cửa mở' : 'Đến vòng trạm để mở cửa'} · giờ biểu đồ {clock(dueAt(run) - tick)}
      </p>
      {!run.doors ? (
        <button disabled={distance > SHUTTLE_RADIUS} onClick={() => command(run, 'shuttle-open')}>
          Mở cửa trạm
        </button>
      ) : (
        <>
          {local && tick <= local.expires && shuttleAllocation(run, local) && (
            <button onClick={() => command(run, 'shuttle-board', local.id)}>Đón khách chặng ngắn</button>
          )}{' '}
          <button disabled={tick < run.dwellUntil} onClick={() => command(run, 'shuttle-depart')}>
            Rời trạm
          </button>
        </>
      )}
    </div>
  );
}
export function ShuttlePanel({
  state,
  tick,
  busy,
  onDrive,
  player,
}: {
  state?: ShuttleState;
  tick: number;
  busy: boolean;
  onDrive: () => void;
  player?: Vector2D | null;
}) {
  const [line, setLine] = useState(0),
    [reverse, setReverse] = useState(false),
    [later, setLater] = useState(0);
  const [bus, setBus] = useState<ShuttleBus>('accessible'),
    [confirm, setConfirm] = useState(false);
  if (!state) return <p>Thành phố chưa mở xe tuyến.</p>;
  const run = state.run;
  const last = state.last;
  const stop = shuttleTarget(run);
  const distance = stop && player ? Math.ceil(Math.hypot(stop.x - player.x, stop.y - player.y)) : null;
  const used = run && shuttleUsed(run);
  const occupied = !!(state.occupied & shuttleSlotBit(line, reverse, later));
  return (
    <section aria-label='Điều độ xe tuyến'>
      <h3>Điều độ xe tuyến</h3>
      <p>
        Quỹ tuyến trong ca: <strong>{pay(state.balance)}</strong>.
      </p>
      {!run ? (
        <>
          <label>
            Tuyến phục vụ{' '}
            <select value={line} onChange={(e) => setLine(Number(e.target.value))}>
              {SHUTTLE_LINES.map((l, i) => (
                <option key={l.name} value={i}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>{' '}
          <label>
            <input type='checkbox' checked={reverse} onChange={(e) => setReverse(e.target.checked)} /> Chạy chiều về
          </label>
          <p>{SHUTTLE_LINES[line].stops.map((_, i) => shuttleStop(line, reverse, i).name).join(' → ')}</p>
          <label>
            Xe phục vụ{' '}
            <select value={bus} onChange={(e) => setBus(e.target.value as ShuttleBus)}>
              {Object.entries(SHUTTLE_BUSES).map(([k, b]) => (
                <option key={k} value={k}>
                  {b.name} · {b.seats} ghế + {b.standing} đứng
                </option>
              ))}
            </select>
          </label>
          <p>
            Xe sàn thấp có cầu lên xe. Một khách xe lăn cần hai vị trí ghế. Va chạm khi có khách đứng làm giảm tiền
            công.
          </p>
          <label>
            Suất xuất bến{' '}
            <select value={later} onChange={(e) => setLater(Number(e.target.value))}>
              <option value={0}>Suất gần nhất</option>
              <option value={1}>Suất kế tiếp</option>
            </select>
          </label>
          <p>
            {clock((state.nextSlot + later) * SHUTTLE_HEADWAY - tick)} · {occupied ? 'đã có tài xế nhận' : 'còn trống'}.
          </p>
          {busy && <p>Kết thúc hoạt động đang chạy để nhận tuyến.</p>}
          <button
            disabled={busy || occupied}
            onClick={() => {
              setConfirm(false);
              network.command('shuttle-book', [line, Number(reverse), state.nextSlot + later].join('.'), bus);
            }}
          >
            Nhận lượt xe tuyến
          </button>
        </>
      ) : (
        <>
          <h4>
            {SHUTTLE_LINES[run.line].name} · {run.reverse ? 'chiều về' : 'chiều đi'}
          </h4>
          <p>
            Trạm {run.call + 1}: {shuttleTarget(run)!.name} · {clock(dueAt(run) - tick)}. {used!.seats}/
            {SHUTTLE_BUSES[run.bus].seats} ghế đã dùng, {used!.standing} khách đứng.
          </p>
          <button onClick={onDrive}>Lái tới trạm tuyến</button>{' '}
          {!run.doors && (
            <button
              disabled={distance !== null && distance > SHUTTLE_RADIUS}
              onClick={() => command(run, 'shuttle-open')}
            >
              Mở cửa tại trạm
            </button>
          )}
          {distance !== null && !run.doors && <small> Cách trạm {distance} m.</small>}
          {run.doors && (
            <>
              <p>
                Đã xuống {run.alightedHere} khách. Đón nguyên nhóm trong thời hạn, rồi tự rời trạm hoặc chờ giờ biểu đồ.
              </p>
              <ul>
                {run.waiting.map((g) => (
                  <li key={g.id}>
                    {partyName(g)} · {g.count} người → {shuttleStop(run.line, run.reverse, g.to).name}.{' '}
                    {tick < g.ready
                      ? `Đến sau ${seconds(g.ready - tick)}s`
                      : tick > g.expires
                        ? 'Đã rời trạm'
                        : `Chờ thêm ${seconds(g.expires - tick)}s`}{' '}
                    <button
                      disabled={tick < g.ready || tick > g.expires || !shuttleAllocation(run, g)}
                      onClick={() => command(run, 'shuttle-board', g.id)}
                    >
                      Đón {partyName(g).toLowerCase()}
                    </button>
                  </li>
                ))}
              </ul>
              {SHUTTLE_BUSES[run.bus].ramp && (
                <button disabled={run.ramp} onClick={() => command(run, 'shuttle-ramp')}>
                  {run.ramp ? 'Cầu đã hạ' : 'Hạ cầu xe lăn'}
                </button>
              )}{' '}
              <button onClick={() => command(run, 'shuttle-hold', run.hold ? 'off' : 'on')}>
                {run.hold ? 'Hủy chờ giờ biểu đồ' : 'Tự rời trạm đúng giờ'}
              </button>{' '}
              <button disabled={tick < run.dwellUntil} onClick={() => command(run, 'shuttle-depart')}>
                Cho xe xuất trạm
              </button>
            </>
          )}
          {isRequestStop(run) && !run.called && (
            <p>
              <button disabled={run.riders.some((g) => g.to === run.call)} onClick={() => command(run, 'shuttle-skip')}>
                Bỏ trạm theo yêu cầu
              </button>{' '}
              Chỉ được bỏ nếu không có khách cần xuống.
            </p>
          )}
          {!!run.riders.length && (
            <details>
              <summary>Danh sách khách trên xe</summary>
              <ul>
                {run.riders.map((g) => (
                  <li key={g.from + g.id}>
                    {partyName(g)} · {g.count} khách đến {shuttleStop(run.line, run.reverse, g.to).name} · {g.standing}{' '}
                    đứng
                  </li>
                ))}
              </ul>
            </details>
          )}
          <details>
            <summary>Giờ phục vụ năm trạm</summary>
            <ol>
              {run.offsets.map((offset, i) => (
                <li key={i}>
                  {shuttleStop(run.line, run.reverse, i).name} ·{' '}
                  {i < run.call
                    ? run.logs[i].skipped
                      ? 'Đã bỏ trạm'
                      : 'Đã phục vụ'
                    : clock(run.slot * SHUTTLE_HEADWAY + offset - tick)}
                </li>
              ))}
            </ol>
            <p>
              Đúng biểu đồ trong ±3 giây: +80 tín. Cách xe trước 18 ±4 giây: +60 tín. Cần vận chuyển khách để quyết toán
              thưởng.
            </p>
          </details>
          {confirm ? (
            <p>
              Đóng lượt sớm chỉ quyết toán khách đã xuống.{' '}
              <button
                onClick={() => {
                  command(run, 'shuttle-cancel');
                  setConfirm(false);
                }}
              >
                Xác nhận dừng tuyến
              </button>{' '}
              <button onClick={() => setConfirm(false)}>Tiếp tục phục vụ</button>
            </p>
          ) : (
            <button onClick={() => setConfirm(true)}>Dừng lượt sớm</button>
          )}
        </>
      )}
      {last && (
        <details>
          <summary>Phiếu lượt tuyến · {pay(last.total)}</summary>
          <p>
            {last.finished ? 'Đã đến bến cuối' : 'Đóng sớm'} · {last.delivered} khách xuống. Vé {pay(last.tickets)}, hỗ
            trợ tiếp cận {pay(last.carePay)}, nối tuyến {pay(last.transferPay)}, đúng giờ {pay(last.timePay)}, giãn cách{' '}
            {pay(last.spacingPay)}, trừ va chạm {pay(last.discomfort)}.
          </p>
          <ol>
            {last.logs.map((l) => (
              <li key={l.stop}>
                {shuttleStop(last.line, last.reverse, l.stop).name} ·{' '}
                {l.skipped
                  ? 'Bỏ trạm'
                  : `Lên ${l.board}, xuống ${l.alight}, lệch ${Math.round((l.actual - l.target) / TICK_RATE)}s`}
                {l.spacing !== null ? ` · cách xe trước ${seconds(l.spacing)}s` : ''}
              </li>
            ))}
          </ol>
        </details>
      )}
    </section>
  );
}
