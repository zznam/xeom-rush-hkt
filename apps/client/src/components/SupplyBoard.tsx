import { useEffect, useState } from 'react';
import {
  SUPPLY_CLAIM_MS,
  SUPPLY_DEPOTS,
  SUPPLY_GOODS,
  SUPPLY_WAVES,
  supplyLandmark,
  type RoomState,
  type SupplyGood,
  type SupplyState,
} from '@xeom-rush/shared';
import { network } from '../game/network';

const goods = Object.keys(SUPPLY_GOODS) as SupplyGood[];
const place = (id: string) => supplyLandmark(id)?.name ?? id;

export function SupplySummary({ state }: { state: SupplyState }) {
  return (
    <section aria-label='Kết quả tiếp tế'>
      <h4>
        {state.status === 'complete'
          ? 'Đã tiếp tế đủ các trạm'
          : state.status === 'cancelled'
            ? 'Chủ phòng đã dừng tiếp tế'
            : 'Điểm đội tiếp tế'}
      </h4>
      <p>
        Đợt {state.wave + 1}/{SUPPLY_WAVES.length} · {state.points} điểm · chuỗi đúng giờ dài nhất {state.bestStreak} ·{' '}
        {state.recovered} kiện thu hồi.
      </p>
      <ul>
        {Object.entries(state.credits).map(([id, c]) => (
          <li key={id}>
            {c.name} · {c.deliveries} kiện giao · {c.assists} hỗ trợ · {c.points} điểm
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SupplyBoard({ room, id, onDrive }: { room: RoomState; id: string; onDrive: () => void }) {
  const [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState(false);
  useEffect(
    () =>
      network.registerControlCallback((c) => {
        if (c.kind === 'supply-notice' && typeof c.data === 'string') setMessage(c.data);
      }),
    [],
  );
  const send = (action: string, target?: string) => {
    setMessage('');
    network.command('supply-' + action, target);
  };
  const host = room.hostId === id;
  const s = room.supply;
  if (!s)
    return host ? (
      <button onClick={() => send('start')}>Mở đội tiếp tế</button>
    ) : (
      <p>Chủ phòng có thể mở đội tiếp tế cho tài xế tình nguyện.</p>
    );
  if (s.status !== 'running') return <SupplySummary state={s} />;
  const me = s.volunteers[id];
  const name = (rider: string) => s.credits[rider]?.name ?? 'Đồng đội';
  // Room state arrives once per second while the round runs.
  const now = Date.now();
  const seconds = (ends: number) => Math.max(0, Math.ceil((ends - now) / 1000));
  const gps = (target: string) => (
    <button
      onClick={() => {
        send('waypoint', target);
        onDrive();
      }}
    >
      GPS đến {place(target)}
    </button>
  );
  return (
    <section className='supply-board' aria-label='Đội tiếp tế'>
      <h3>
        Đội tiếp tế · Đợt {s.wave + 1}/{SUPPLY_WAVES.length}
      </h3>
      <p>
        {s.points} điểm đội · {Object.keys(s.volunteers).length} tình nguyện viên · chuỗi đúng giờ {s.streak}.
      </p>
      {!me && <button onClick={() => send('join')}>Tham gia tiếp tế</button>}
      {me && (
        <>
          <p>
            {me.cargo
              ? `Đang chở ${SUPPLY_GOODS[me.cargo.good]}${me.cargo.good === 'chilled' ? ` · còn ${seconds(me.cargo.chilledUntil)} giây lạnh` : ''}.`
              : 'Xe tiếp tế trống.'}{' '}
            Mỗi xe chở một kiện. Hai tài xế khác nhau giao hai kiện cho mỗi trạm.
          </p>
          {me.waypoint && (
            <p>
              GPS tiếp tế · {place(me.waypoint)} <button onClick={() => send('waypoint')}>Tắt GPS tiếp tế</button>
            </p>
          )}
          <details>
            <summary>Kho và bàn giao</summary>
            <p>
              Hai tình nguyện viên có mặt cùng kho để bổ sung một kiện. Mỗi loại có tối đa hai kiện trên xe và trong kho
              cộng lại.
            </p>
            {Array.from(new Set(Object.values(SUPPLY_DEPOTS))).map((depot) => (
              <section key={depot}>
                <h4>{place(depot)}</h4>
                {gps(depot)}
                <ul>
                  {goods
                    .filter((g) => SUPPLY_DEPOTS[g] === depot)
                    .map((g) => (
                      <li key={g}>
                        {SUPPLY_GOODS[g]} · còn {s.stock[g]}{' '}
                        <button disabled={!!me.cargo || !s.stock[g]} onClick={() => send('load', g)}>
                          Nhận {SUPPLY_GOODS[g]}
                        </button>{' '}
                        <button onClick={() => send('stock', g)}>Bổ sung {SUPPLY_GOODS[g]}</button>
                      </li>
                    ))}
                </ul>
              </section>
            ))}
            {me.cargo && (
              <>
                <button onClick={() => send('return')}>Trả kiện về kho</button>{' '}
                {me.cargo.good === 'chilled' && <button onClick={() => send('ice')}>Ướp đá lại tại kho</button>}
                <ul>
                  {room.players
                    .filter((p) => p.id !== id && p.connected && s.volunteers[p.id] && !s.volunteers[p.id].cargo)
                    .map((p) => (
                      <li key={p.id}>
                        <button onClick={() => send('pass', p.id)}>Bàn giao cho {p.username}</button>
                      </li>
                    ))}
                </ul>
              </>
            )}
          </details>
        </>
      )}
      {s.posts.map((p) => {
        const remaining = p.needs.filter((g) => !p.receipts.some((r) => r.good === g));
        return (
          <details key={p.site}>
            <summary>
              {place(p.site)} ·{' '}
              {remaining.length ? `thiếu ${remaining.map((g) => SUPPLY_GOODS[g]).join(', ')}` : 'đã đủ hàng'}
            </summary>
            <p>
              Thưởng đúng giờ còn {seconds(p.due)} giây. {s.focus === p.site && 'Trạm ưu tiên · thêm 30 điểm mỗi kiện.'}
            </p>
            <ul>
              {p.receipts.map((r) => (
                <li key={r.good}>
                  {SUPPLY_GOODS[r.good]} · {name(r.driver)}
                </li>
              ))}
            </ul>
            {p.reservation && (
              <p>
                {name(p.reservation.id)} giữ chỗ · còn {seconds(p.reservation.until)} giây.
              </p>
            )}
            {remaining.includes('pump') && <p>Để dỡ máy bơm, hai tình nguyện viên phải cùng đứng tại trạm.</p>}
            {me && remaining.length > 0 && (
              <>
                {gps(p.site)}{' '}
                <button disabled={!!p.reservation && p.reservation.id !== id} onClick={() => send('claim', p.site)}>
                  Giữ chỗ {SUPPLY_CLAIM_MS / 1000} giây
                </button>{' '}
                <button
                  disabled={!me.cargo || !remaining.includes(me.cargo.good)}
                  onClick={() => send('deliver', p.site)}
                >
                  Giao kiện tại {place(p.site)}
                </button>
              </>
            )}
            {host && !s.focus && remaining.length > 0 && (
              <button onClick={() => send('focus', p.site)}>Ưu tiên trạm {place(p.site)}</button>
            )}
          </details>
        );
      })}
      {message && <p role='status'>{message}</p>}
      <details>
        <summary>Đóng góp đội tiếp tế</summary>
        <SupplySummary state={s} />
      </details>
      {me && <button onClick={() => send('withdraw')}>Rút tình nguyện và trả hàng</button>}
      {host &&
        (!confirm ? (
          <button onClick={() => setConfirm(true)}>Dừng tiếp tế</button>
        ) : (
          <p>
            Kết thúc tiếp tế cho cả đội? <button onClick={() => send('cancel')}>Xác nhận dừng tiếp tế</button>{' '}
            <button onClick={() => setConfirm(false)}>Tiếp tục đợt</button>
          </p>
        ))}
    </section>
  );
}
