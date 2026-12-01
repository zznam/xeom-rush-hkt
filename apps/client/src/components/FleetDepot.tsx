import { memo, useEffect, useState } from 'react';
import { DISTRICTS } from '@xeom-rush/shared';
import {
  eligibleGrant,
  FARES,
  FLEET_LIMIT,
  market,
  MODELS,
  quoteTurn,
  resale,
  SEASON_LENGTH,
  shiftGrant,
  SHOP,
  type Fare,
  type FleetAction,
  type FleetBook,
  type Order,
  type Season,
} from '../game/fleet';
import { fleetTransaction } from '../game/fleet-store';
import { loadShifts } from '../game/shift-notebook';
import './FleetDepot.css';

const tasks: [Order, string][] = [
  ['standby', 'Nghỉ lượt'],
  ['drive', 'Đón khách'],
  ['refuel', 'Nạp nhiên liệu tại trạm'],
  ['service', `Bảo dưỡng · ${SHOP.service} vốn`],
  ['train', `Đào tạo tài xế · ${SHOP.training} vốn`],
  ['tow', 'Cứu hộ về trạm gần nhất · 3 vốn'],
];
type Send = (action: FleetAction) => void;
function MarketForecast({ season }: { season: Season }) {
  const rounds = Array.from({ length: Math.min(3, SEASON_LENGTH - season.turn + 1) }, (_, i) => ({
    turn: season.turn + i,
    ...market(season.seed, season.turn + i),
  }));
  return (
    <details>
      <summary>Dự báo theo khu</summary>
      <p>Nhu cầu ở giá tiêu chuẩn. Giá tiết kiệm thêm hai khách mỗi khu, giá cao cấp giảm hai khách.</p>
      <table>
        <caption>Nhu cầu, thời tiết và giá nhiên liệu</caption>
        <thead>
          <tr>
            <th>Khu</th>
            {rounds.map((r) => (
              <th key={r.turn} scope='col'>
                Lượt {r.turn}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {DISTRICTS.map((d, i) => (
            <tr key={d.id}>
              <th scope='row'>{d.name}</th>
              {rounds.map((r) => (
                <td key={r.turn}>{r.demand[i]}</td>
              ))}
            </tr>
          ))}
          <tr>
            <th scope='row'>Thời tiết</th>
            {rounds.map((r) => (
              <td key={r.turn}>{r.rain ? 'Mưa' : 'Khô'}</td>
            ))}
          </tr>
          <tr>
            <th scope='row'>Vốn / nhiên liệu</th>
            {rounds.map((r) => (
              <td key={r.turn}>{r.fuelPrice}</td>
            ))}
          </tr>
        </tbody>
      </table>
    </details>
  );
}
function FleetOrders({ s, send }: { s: Season; send: Send }) {
  const [selling, setSelling] = useState<number | null>(null);
  return (
    <>
      <h4>Phân công xe</h4>
      <p>Xe nhận khách theo thứ tự số xe. Một lượt dùng để chở khách, điều chuyển hoặc làm việc ở trạm.</p>
      {s.vehicles.map((c) => (
        <div className='fleet-vehicle' key={c.id}>
          <b>
            Xe {c.id} · {MODELS[c.model].label} · {DISTRICTS[c.district].name}
          </b>
          <small>
            Nhiên liệu {c.fuel}/{MODELS[c.model].tank} · Hao mòn {c.wear}/6 · Sức chở{' '}
            {MODELS[c.model].capacity + Number(c.trained)} khách
          </small>
          <label>
            Lệnh xe {c.id}{' '}
            <select value={c.order} onChange={(e) => send({ type: 'order', id: c.id, order: e.target.value as Order })}>
              {tasks.map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
              {DISTRICTS.map(
                (d, i) =>
                  i !== c.district && (
                    <option value={'move' + i} key={d.id}>
                      Điều đến {d.name}
                    </option>
                  ),
              )}
            </select>
          </label>
          {s.vehicles.length > 1 &&
            (selling === c.id ? (
              <div>
                <button
                  onClick={() => {
                    send({ type: 'sell', id: c.id });
                    setSelling(null);
                  }}
                >
                  Xác nhận bán xe {c.id}
                </button>{' '}
                <button onClick={() => setSelling(null)}>Giữ xe</button>
              </div>
            ) : (
              <button onClick={() => setSelling(c.id)}>
                Bán xe {c.id} · {resale(c)} vốn
              </button>
            ))}
        </div>
      ))}
    </>
  );
}
function FleetMarket({ s, send }: { s: Season; send: Send }) {
  return (
    <details>
      <summary>Kho và đầu tư</summary>
      <p>Kho chung {s.stock}/24 đơn vị. Xe tại trạm có thể nạp từ kho trong một lượt.</p>
      <button
        disabled={s.stock > 20 || s.cash < market(s.seed, s.turn).fuelPrice * 4}
        onClick={() => send({ type: 'stock' })}
      >
        Mua 4 nhiên liệu · {market(s.seed, s.turn).fuelPrice * 4} vốn
      </button>
      <h4>Mở rộng đội xe</h4>
      {(['scooter', 'van'] as const).map((model) => (
        <button
          key={model}
          disabled={s.vehicles.length >= FLEET_LIMIT || s.cash < SHOP[model]}
          onClick={() => send({ type: 'buy', model })}
        >
          Mua {MODELS[model].label.toLowerCase()} · {SHOP[model]} vốn
        </button>
      ))}
      <p>
        Xe mới xuất phát ở Phố chợ với bình đầy. Mỗi khách dùng một đơn vị nhiên liệu cho xe máy, hai đơn vị cho xe
        nhiều chỗ.
      </p>
      <h4>Trạm dịch vụ</h4>
      <p>
        Đang hoạt động tại {s.hubs.map((i) => DISTRICTS[i].name).join(', ')}. Mở thêm trạm để bảo dưỡng, đào tạo và tiếp
        nhiên liệu trong khu.
      </p>
      {DISTRICTS.map(
        (d, i) =>
          !s.hubs.includes(i) && (
            <button key={d.id} disabled={s.cash < SHOP.workshop} onClick={() => send({ type: 'hub', district: i })}>
              Mở trạm {d.name} · {SHOP.workshop} vốn
            </button>
          ),
      )}
    </details>
  );
}
function FleetSeason({ book, send }: { book: FleetBook; send: Send }) {
  const s = book.season!;
  const [shifts, setShifts] = useState(loadShifts);
  useEffect(() => {
    const refresh = () => setShifts(loadShifts());
    const onStorage = (event: StorageEvent) => {
      if (event.key === 'xeom:shift-history' || event.key === null) refresh();
    };
    window.addEventListener('focus', refresh);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
  const grant = eligibleGrant(book, shifts);
  const preview = quoteTurn(s);
  return (
    <>
      <p>
        <strong>
          Lượt {s.turn}/{SEASON_LENGTH} · {s.cash} vốn
        </strong>{' '}
        · {s.vehicles.length}/{FLEET_LIMIT} xe
      </p>
      <MarketForecast season={s} />
      <label>
        Biểu giá{' '}
        <select value={s.fare} onChange={(e) => send({ type: 'fare', fare: e.target.value as Fare })}>
          {Object.entries(FARES).map(([key, name]) => (
            <option key={key} value={key}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <p>Giá mỗi khách lần lượt là 4, 6 và 9 vốn. Xe đạt mức hao mòn 6 cần bảo dưỡng mới được đón khách.</p>
      <label>
        <input
          type='checkbox'
          checked={s.insured}
          onChange={(e) => send({ type: 'insurance', insured: e.target.checked })}
        />{' '}
        Bảo hiểm cả đội trong lượt · {SHOP.insurance} vốn
      </label>
      <p>Xe chở khách dưới mưa khi hao mòn từ 3 cần trả 8 vốn xử lý sự cố nếu chưa mua bảo hiểm.</p>
      <FleetOrders s={s} send={send} />
      <FleetMarket s={s} send={send} />
      <details>
        <summary>Trợ cấp và phủ tuyến</summary>
        <p>Phục vụ ít nhất hai khách tại mỗi khu để nhận một lần 25 vốn.</p>
        <ul>
          {DISTRICTS.map((d, i) => (
            <li key={d.id}>
              {d.name} · {s.coverage[i]}/2
            </li>
          ))}
        </ul>
        {grant ? (
          <button onClick={() => send({ type: 'grant', shift: grant })}>
            Nhận trợ cấp ca thành phố · {shiftGrant(grant)} vốn
          </button>
        ) : (
          <p>
            Hoàn tất một ca thành phố có khách trong mùa để đổi ca mới nhất lấy vốn. Chuyến an toàn được tính gấp đôi,
            tối đa 12 vốn.
          </p>
        )}
      </details>
      <section aria-label='Dự toán lượt'>
        <h4>Dự toán lượt</h4>
        <p>
          {preview.entry.rides} khách · Thu {preview.entry.income} · Chi {preview.entry.costs} · Thưởng{' '}
          {preview.entry.grants}
        </p>
        <ul>
          {preview.entry.lines.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ul>
        {preview.errors.map((err) => (
          <p key={err}>{err}</p>
        ))}
        <button disabled={preview.errors.length > 0} onClick={() => send({ type: 'advance' })}>
          Chốt lượt {s.turn}
        </button>
      </section>
    </>
  );
}
export const FleetDepot = memo(function FleetDepot() {
  const [book, setBook] = useState<FleetBook | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    const refresh = () => {
      void fleetTransaction()
        .then((state) => {
          if (active) setBook((current) => (!current || state.revision >= current.revision ? state : current));
        })
        .catch(() => {
          if (active) setError('Không đọc được kho dữ liệu đội xe.');
        });
    };
    refresh();
    window.addEventListener('focus', refresh);
    return () => {
      active = false;
      window.removeEventListener('focus', refresh);
    };
  }, [reload]);
  async function send(action: FleetAction) {
    if (!book || busy) return;
    setBusy(true);
    setError('');
    try {
      setBook(await fleetTransaction({ revision: book.revision, action }));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không lưu được đội xe.');
      setReload((r) => r + 1);
    } finally {
      setBusy(false);
    }
  }
  const s = book?.season;
  const ended = s && s.turn > SEASON_LENGTH;
  return (
    <section className='fleet-depot' aria-label='Hợp tác xã vận tải'>
      <h3>Hợp tác xã vận tải</h3>
      {error && <p role='status'>{error}</p>}
      {!book ? (
        error ? (
          <button
            onClick={() => {
              setError('');
              setReload((r) => r + 1);
            }}
          >
            Đọc lại đội xe
          </button>
        ) : (
          <p>Đang mở sổ đội xe…</p>
        )
      ) : (
        <fieldset disabled={busy}>
          <legend>Điều hành đội xe</legend>
          {!s || ended ? (
            <>
              <p>
                Một mùa có 12 lượt. Điều xe giữa bốn khu, mua nhiên liệu và giữ vốn. Đội xe mô phỏng được lưu trên trình
                duyệt này.
              </p>
              {ended && (
                <p>
                  Đã kết mùa · {s.cash} vốn · {s.coverage.reduce((a, b) => a + b, 0)} khách.
                </p>
              )}
              <button onClick={() => void send({ type: 'start', now: Date.now() })}>
                {ended ? 'Bắt đầu mùa tiếp theo' : 'Mở mùa vận tải'}
              </button>
            </>
          ) : (
            <FleetSeason book={book} send={send} />
          )}
          {!!s?.ledger.length && (
            <details>
              <summary>Sổ thu chi từng lượt</summary>
              <ol>
                {s.ledger.map((e) => (
                  <li key={e.turn}>
                    <span>
                      Lượt {e.turn} · {e.rides} khách · Thu {e.income} · Chi {e.costs} · Thưởng {e.grants}
                    </span>
                    <small>
                      {' '}
                      · Mua sắm {e.purchases} · Bán xe {e.sales} · Trợ cấp {e.sponsorship} · Còn {e.closingCash} vốn
                    </small>
                  </li>
                ))}
              </ol>
            </details>
          )}
          {!!book.archive.length && (
            <details>
              <summary>Lịch sử mùa vận tải</summary>
              <ol>
                {book.archive.map((a) => (
                  <li key={a.started}>
                    {new Date(a.started).toLocaleDateString('vi-VN')} · {a.cash} vốn · {a.riders} khách
                    {a.coverage ? ' · Phủ đủ bốn khu' : ''}
                  </li>
                ))}
              </ol>
            </details>
          )}
        </fieldset>
      )}
    </section>
  );
});
