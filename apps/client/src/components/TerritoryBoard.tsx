import { useState, useEffect } from 'react';
import {
  TERRITORY_CAPTURE,
  TERRITORY_GOAL,
  TERRITORY_HOLD,
  TERRITORY_LANDMARKS,
  TERRITORY_LINKS,
  TERRITORY_NAMES,
  TERRITORY_SITES,
  TERRITORY_TEAMS,
  TERRITORY_ENTRIES,
  type TerritoryState,
  type RoomState,
} from '@xeom-rush/shared';
import { network } from '../game/network';
import './TerritoryBoard.css';

const victory = {
  points: 'Đạt mốc điểm',
  domination: 'Giữ trọn mạng lưới',
  time: 'Hết giờ vòng chơi',
  forfeit: 'Đối thủ hết thời gian nối lại',
  cancelled: 'Hủy đăng ký',
  restart: 'Máy chủ phòng khởi động lại',
};
export function TerritoryResults({ state }: { state: TerritoryState }) {
  if (state.phase === 'signup' || state.phase === 'playing') return null;
  return (
    <section aria-label='Kết quả giữ địa bàn'>
      <h3>
        {state.reason === 'cancelled'
          ? 'Giải giữ địa bàn đã hủy'
          : state.phase === 'interrupted'
            ? 'Giải giữ địa bàn gián đoạn'
            : state.winner
              ? `${TERRITORY_NAMES[state.winner]} thắng địa bàn`
              : 'Hòa điểm địa bàn'}
      </h3>
      <p>
        {state.reason && victory[state.reason]} · Cam {state.sides[1].points} – Lam {state.sides[2].points} điểm.
      </p>
      <ul>
        {Object.entries(state.riders)
          .sort(([, a], [, b]) => b.captures - a.captures || b.breaks - a.breaks || b.support - a.support)
          .map(([id, r]) => (
            <li key={id}>
              {r.name} · {TERRITORY_NAMES[r.team]} · {r.captures} lần chiếm · {r.breaks} lần phá trạm · {r.support} lần
              hỗ trợ
            </li>
          ))}
      </ul>
    </section>
  );
}

export function TerritoryBoard({ room, id, onDrive }: { room: RoomState; id: string; onDrive: () => void }) {
  const [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState(false);
  useEffect(
    () =>
      network.registerControlCallback((c) => {
        if (c.kind === 'territory-notice' && typeof c.data === 'string') setMessage(c.data);
      }),
    [],
  );
  const send = (cmd: string, target?: string) => {
    setMessage('');
    network.command('territory-' + cmd, target);
  };
  const st = room.territory;
  const host = room.hostId === id;
  if (!st) return null;
  if (st.phase !== 'signup' && st.phase !== 'playing') return <TerritoryResults state={st} />;
  const me = st.riders[id];
  return (
    <section className='territory-board' aria-label='Giải giữ địa bàn'>
      <h3>Giữ địa bàn</h3>
      {st.phase === 'signup' ? (
        <>
          <p>Chọn đội. Mỗi đội cần từ một đến bốn người và hai bên có cùng số người khi xuất phát.</p>
          {TERRITORY_TEAMS.map((t) => (
            <p key={t}>
              <strong>{TERRITORY_NAMES[t]}</strong> ·{' '}
              {Object.values(st.riders)
                .filter((r) => r.team === t)
                .map((r) => r.name)
                .join(', ') || 'Chưa có tay lái'}{' '}
              <button disabled={me?.team === t} onClick={() => send('enlist', String(t))}>
                Chọn {TERRITORY_NAMES[t]}
              </button>
            </p>
          ))}
          {me && <button onClick={() => send('withdraw')}>Rút đăng ký</button>}{' '}
          {host && (
            <>
              <button onClick={() => send('start')}>Bắt đầu giữ địa bàn</button>{' '}
              {confirm ? (
                <>
                  <button onClick={() => send('cancel')}>Xác nhận hủy giải</button>{' '}
                  <button onClick={() => setConfirm(false)}>Quay lại đăng ký</button>
                </>
              ) : (
                <button onClick={() => setConfirm(true)}>Hủy giải</button>
              )}
            </>
          )}
        </>
      ) : (
        <>
          <p>
            {me ? `Bạn thuộc ${TERRITORY_NAMES[me.team]}.` : 'Bạn đang xem giải.'} Đạt {TERRITORY_GOAL} điểm hoặc nối đủ
            năm trạm trong {TERRITORY_HOLD / 5} giây để thắng.
          </p>
          {TERRITORY_TEAMS.map((t) => (
            <p key={t}>
              <strong>{TERRITORY_NAMES[t]}</strong> · {st.sides[t].points} điểm · {st.sides[t].energy}/8 năng lượng ·{' '}
              {st.sides[t].linked.length}/5 trạm nối mạng
              {st.sides[t].depot && ` · kho dã chiến tại ${TERRITORY_LANDMARKS[st.sides[t].depot!].name}`}
              {st.sides[t].domination > 0 && ` · giữ toàn mạng ${Math.floor(st.sides[t].domination / 5)}/10 giây`}
              {st.sides[t].missingSince !== null && ' · đợi nối lại, đồng hồ tranh trạm tạm dừng'}
            </p>
          ))}
          <p>
            Vòng 85 m. Một người chiếm trong 4 giây, hai người dư quân chiếm nhanh gấp đôi. Ngang quân giữ nguyên tiến
            độ. Mỗi 5 giây, trạm nối mạng sinh điểm và nạp năng lượng cho đội.
          </p>
          {me && (
            <p>
              Trạm đầu tuyến · {TERRITORY_ENTRIES[me.team].map((site) => TERRITORY_LANDMARKS[site].name).join(' hoặc ')}
              . Việc nhận khách vẫn hoạt động. GPS địa bàn hiện khi xe trống.
            </p>
          )}
          {me?.waypoint && (
            <p>
              Đang dẫn đến {TERRITORY_LANDMARKS[me.waypoint].name}{' '}
              <button onClick={() => send('waypoint')}>Tắt GPS địa bàn</button>
            </p>
          )}
          {TERRITORY_SITES.map((site) => {
            const p = st.posts[site],
              landmark = TERRITORY_LANDMARKS[site];
            return (
              <details key={site}>
                <summary>
                  {landmark.name} · {p.owner ? TERRITORY_NAMES[p.owner] : 'Trung lập'}
                  {st.priority.includes(site) && ' · thưởng +2'}
                </summary>
                <p>
                  Nối với {TERRITORY_LINKS[site].map((next) => TERRITORY_LANDMARKS[next].name).join(', ')}.
                  {p.owner !== 0 &&
                    (st.sides[p.owner].linked.includes(site) ? ' Đã nối tiếp vận.' : ' Trạm bị cô lập.')}
                  {p.shieldUntil > st.elapsed && ` Khiên còn ${Math.ceil((p.shieldUntil - st.elapsed) / 5)} giây.`}
                </p>
                <p>
                  Cam {p.presence[0]} · Lam {p.presence[1]} tại trạm.{' '}
                  {p.challenger
                    ? `${TERRITORY_NAMES[p.challenger]} ${p.owner ? 'đang phá trạm' : 'đang chiếm'} · ${Math.floor((100 * p.progress) / TERRITORY_CAPTURE)}%.`
                    : ''}
                </p>
                {me && (
                  <>
                    <button
                      onClick={() => {
                        send('waypoint', site);
                        onDrive();
                      }}
                    >
                      GPS đến {landmark.name}
                    </button>{' '}
                    {p.owner === me.team && st.sides[me.team].linked.includes(site) && (
                      <button onClick={() => send('shield', site)}>Dựng khiên · 3 năng lượng</button>
                    )}
                    {p.owner === me.team && !st.sides[me.team].linked.includes(site) && (
                      <button onClick={() => send('depot', site)}>Lập kho dã chiến 20 giây · 4 năng lượng</button>
                    )}
                    {p.owner !== me.team && p.shieldUntil > st.elapsed && (
                      <button onClick={() => send('jam', site)}>Vô hiệu khiên · 2 năng lượng</button>
                    )}
                  </>
                )}
              </details>
            );
          })}
        </>
      )}
      {message && <p role='status'>{message}</p>}
    </section>
  );
}
