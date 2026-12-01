import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { DISTRICTS, type PlayerState, type Vector2D } from '@xeom-rush/shared';
import { localBook } from '../game/local-book';
import {
  applyField,
  bearing,
  compass,
  dayLabel,
  describeReading,
  edition,
  emptyFieldBook,
  fieldDistance,
  possible,
  recommendStation,
  siteFor,
  sites,
  surveyDay,
  type FieldBook,
  type FieldAction,
  type FieldRun,
  type SiteId,
} from '../game/radio-hunt';
import type { FieldWaypoint } from './HUD';
import './RadioDesk.css';

const districtName = (id: string) => DISTRICTS.find((d) => d.id === id)?.name;
const sensorName = { range: 'Khoảng cách', bearing: 'Phương hướng', echo: 'Độ vọng' };
type Source = RefObject<{ receivedAt: number; player: PlayerState } | null>;
const getPosition = (source: Source) => {
  const sample = source.current;
  if (!sample || performance.now() - sample.receivedAt > 1500) return null;
  return { x: sample.player.x, y: sample.player.y };
};
function FieldMap({ run, position, selected }: { run: FieldRun; position: Vector2D | null; selected: SiteId }) {
  const paths = run.leg.readings;
  return (
    <svg className='radio-map' viewBox='0 0 4000 4000' role='img' aria-label='Bản đồ điểm đo và địa danh đã chọn'>
      {[0, 1, 2, 3].map((i) => (
        <rect
          key={i}
          x={(i % 2) * 2000}
          y={Math.floor(i / 2) * 2000}
          width='2000'
          height='2000'
          fill={DISTRICTS[i].color}
        />
      ))}
      {paths.map((r, i) => (
        <g key={i}>
          {r.kind === 'range' && (
            <g fill='none' stroke='#226758' strokeWidth='15' opacity='.65'>
              <circle cx={r.at.x} cy={r.at.y} r={r.value * r.precision} />
              <circle cx={r.at.x} cy={r.at.y} r={(r.value + 1) * r.precision} />
            </g>
          )}
          {r.kind === 'bearing' && r.value >= 0 && (
            <line
              x1={r.at.x}
              y1={r.at.y}
              x2={r.at.x + Math.sin((r.value * Math.PI) / 4) * 2500}
              y2={r.at.y - Math.cos((r.value * Math.PI) / 4) * 2500}
              stroke='#37629b'
              strokeWidth='16'
            />
          )}
          {r.kind === 'echo' && r.previous && (
            <line
              x1={r.previous.x}
              y1={r.previous.y}
              x2={r.at.x}
              y2={r.at.y}
              stroke='#523b87'
              strokeWidth='22'
              strokeDasharray='40 30'
            />
          )}
          <rect x={r.at.x - 23} y={r.at.y - 23} width='46' height='46' fill='#263e3a' />
        </g>
      ))}
      {sites.map((s) => (
        <g key={s.id}>
          <title>{s.name}</title>
          <circle
            cx={s.x}
            cy={s.y}
            r={s.id === selected ? 79 : 50}
            fill={s.id === selected ? '#932061' : '#fff8e6'}
            stroke='#263e3a'
            strokeWidth='17'
          />
          {run.leg.marked.includes(s.id) && (
            <path d={`M${s.x - 70} ${s.y - 70} l140 140 m0 -140 l-140 140`} stroke='#a32929' strokeWidth='25' />
          )}
        </g>
      ))}
      {position && <circle cx={position.x} cy={position.y} r='53' fill='#1764a1' stroke='white' strokeWidth='22' />}
    </svg>
  );
}
export function RadioDesk({
  sampleSource,
  waypoint,
  onClear,
  onDrive,
}: {
  sampleSource: Source;
  waypoint: FieldWaypoint | null;
  onClear: () => void;
  onDrive: (site: FieldWaypoint) => void;
}) {
  const [book, setBook] = useState<FieldBook | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [choice, setSelected] = useState<SiteId | null>(null);
  const selected =
    choice ?? sites.find((s) => s.x === waypoint?.x && s.y === waypoint?.y)?.id ?? book?.run?.leg.pin ?? sites[0].id;
  const [confirm, setConfirm] = useState(false);
  const channel = useRef<BroadcastChannel | null>(null);
  const show = useCallback(
    (b: FieldBook) => setBook((previous) => (!previous || b.revision >= previous.revision ? b : previous)),
    [],
  );
  const refresh = useCallback(async () => {
    try {
      show(await localBook('xeom-radio', 'casebook', emptyFieldBook));
    } catch {
      setError('Không thể mở sổ trên thiết bị này.');
    }
  }, [show]);
  useEffect(() => {
    void refresh();
    const updates = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('xeom-radio') : null;
    channel.current = updates;
    if (updates) updates.onmessage = () => void refresh();
    window.addEventListener('focus', refresh);
    return () => {
      updates?.close();
      channel.current = null;
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);
  const send = async (action: FieldAction) => {
    if (!book || busy) return;
    setBusy(true);
    setError('');
    try {
      const b = await localBook('xeom-radio', 'casebook', emptyFieldBook, {
        revision: book.revision,
        apply: (previous) => applyField(previous, action),
        conflict: 'Sổ vừa đổi ở cửa sổ khác. Xem lại rồi thử tiếp.',
      });
      if (book.run && book.run.stage !== b.run?.stage) {
        onClear();
        setSelected(null);
      }
      show(b);
      channel.current?.postMessage(b.revision);
      setConfirm(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Chưa lưu được thao tác.');
      await refresh();
    } finally {
      setBusy(false);
    }
  };
  const field = (type: 'range' | 'bearing' | 'echo' | 'calibrate' | 'verify') => {
    const at = getPosition(sampleSource);
    if (!at) {
      setError('Đợi tín hiệu vị trí mới từ thành phố.');
      return;
    }
    void send(type === 'calibrate' || type === 'verify' ? { type, at } : { type: 'scan', sensor: type, at });
  };
  const run = book?.run,
    location = getPosition(sampleSource);
  const match = useMemo(() => (run?.leg.assisted ? possible(run) : null), [run]);
  const recommend = useMemo(() => (match && run ? recommendStation(run) : null), [run, match]);
  const station = siteFor(selected);
  const renderRun = (r: FieldRun) => {
    const { beacon, targets } = edition(r.day),
      base = siteFor(beacon),
      leg = r.leg;
    return (
      <>
        <p>
          <strong>
            Nguồn {r.stage + 1}/3 · {r.battery} pin
          </strong>{' '}
          · {dayLabel(r.day)} · {r.mode === 'expert' ? 'Chuyên gia' : 'Có trợ giúp'}
        </p>
        <p>
          Ba nguồn phát nằm ở ba quận khác nhau. Quận của trạm {base.name} không có nguồn. Đo từ hai vị trí cách nhau ít
          nhất 250 m, ghim địa danh nghi vấn rồi lái đến đó thu nguồn.
        </p>
        {!!r.reports.length && <p>Đã thu {r.reports.map((v) => siteFor(v.target).name).join(', ')}.</p>}
        <FieldMap run={r} position={location} selected={selected} />
        {location && (
          <output aria-label='Vị trí máy thu'>
            Vị trí xe ({Math.round(location.x)}, {Math.round(location.y)})
          </output>
        )}
        <p className='radio-legend'>● Xanh: xe · Tím: địa danh đang xem · □ điểm đo</p>
        <fieldset disabled={busy}>
          <legend>Máy thu tại vị trí xe</legend>
          <button onClick={() => field('range')}>Đo khoảng cách · 1 pin</button>{' '}
          <button onClick={() => field('bearing')}>Đo hướng · 2 pin</button>{' '}
          <button onClick={() => field('echo')}>So độ vọng · miễn phí</button>{' '}
          <button onClick={() => field('calibrate')} disabled={leg.visitedBeacon}>
            Hiệu chuẩn và nạp pin
          </button>
          <p>Đến trong 85 m quanh {base.name} để nạp tối đa 4 pin và thu hẹp dải đo kế tiếp từ 500 m xuống 100 m.</p>
          <button onClick={() => onDrive(base)}>Đi đến trạm hiệu chuẩn</button>
        </fieldset>
        {leg.readings.length > 0 && (
          <ol aria-label='Nhật ký đo'>
            {leg.readings.map((v, i) => (
              <li key={i}>
                {sensorName[v.kind]} tại ({v.at.x}, {v.at.y}) · {describeReading(v)}
              </li>
            ))}
          </ol>
        )}
        <fieldset disabled={busy}>
          <legend>Bàn đối chiếu</legend>
          <button disabled={leg.hint} onClick={() => void send({ type: 'hint' })}>
            Giải mã quận · 3 pin
          </button>{' '}
          {r.mode === 'assisted' && (
            <button disabled={leg.assisted || !leg.readings.length} onClick={() => void send({ type: 'intersect' })}>
              Giao các số đo · 2 pin
            </button>
          )}
          {leg.hint && <p>Quận phát sóng: {districtName(siteFor(targets[r.stage]).district)}.</p>}
          {match && <p>Khớp bằng chứng: {match.map((s) => s.name).join(', ')}.</p>}
          {recommend && (
            <p>
              Đo khoảng cách ở {recommend.site.name} để còn tối đa {recommend.largest} khả năng.{' '}
              <button onClick={() => onDrive(recommend.site)}>Đi đến điểm đo</button>
            </p>
          )}
        </fieldset>
        <fieldset disabled={busy}>
          <legend>Kiểm chứng tại hiện trường</legend>
          <label>
            Địa danh nghi vấn{' '}
            <select value={selected} onChange={(e) => setSelected(e.target.value as SiteId)}>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {leg.marked.includes(s.id) ? ' · đã gạch' : ''}
                  {leg.rejected.includes(s.id) ? ' · sai vị trí' : ''}
                </option>
              ))}
            </select>
          </label>
          {location && (
            <p>
              {districtName(station.district)} · {Math.round(fieldDistance(location, station))} m ·{' '}
              {compass[bearing(location, station)]}
            </p>
          )}
          <button onClick={() => void send({ type: 'mark', site: selected })}>
            {leg.marked.includes(selected) ? 'Bỏ gạch địa danh' : 'Gạch địa danh'}
          </button>{' '}
          <button onClick={() => void send({ type: 'pin', site: selected })}>
            {leg.pin === selected ? 'Bỏ ghim giả thuyết' : 'Ghim giả thuyết'}
          </button>{' '}
          <button onClick={() => onDrive(station)}>Đi đến địa danh</button>
          {leg.pin && (
            <p>
              Đang ghim {siteFor(leg.pin).name}. <button onClick={() => field('verify')}>Thu nguồn tại chỗ</button>
            </p>
          )}
          {!!leg.rejected.length && <p>Đã kiểm tra sai: {leg.rejected.map((s) => siteFor(s).name).join(', ')}.</p>}
        </fieldset>
        {confirm ? (
          <p>
            Khép hồ sơ sẽ mất lượt đang chơi.{' '}
            <button disabled={busy} onClick={() => void send({ type: 'abandon' })}>
              Xác nhận khép
            </button>{' '}
            <button onClick={() => setConfirm(false)}>Giữ hồ sơ</button>
          </p>
        ) : (
          <button onClick={() => setConfirm(true)}>Khép hồ sơ</button>
        )}
      </>
    );
  };
  return (
    <section className='radio-desk' aria-label='Trạm dò sóng'>
      {waypoint && <button onClick={onClear}>Xóa mốc khỏi bản đồ</button>}
      <h3>Trạm dò sóng</h3>
      <p aria-live='polite'>{error}</p>
      {book ? (
        run ? (
          renderRun(run)
        ) : (
          <>
            <p>
              Tìm ba nguồn phát ẩn trong thành phố bằng phép đo tại xe. Hồ sơ đổi lúc 0 giờ Việt Nam. Hạng chuyên gia có
              7 pin mỗi nguồn và tự đối chiếu số đo.
            </p>
            <button
              disabled={busy}
              onClick={() => void send({ type: 'start', mode: 'assisted', day: surveyDay(Date.now()) })}
            >
              Mở hồ sơ hôm nay
            </button>{' '}
            <button
              disabled={busy}
              onClick={() => void send({ type: 'start', mode: 'expert', day: surveyDay(Date.now()) })}
            >
              Mở hồ sơ chuyên gia
            </button>
          </>
        )
      ) : (
        <button onClick={() => void refresh()}>Tải sổ dò sóng</button>
      )}
      {!!book?.results.length && (
        <details>
          <summary>Hồ sơ hoàn tất · {book.results.length}</summary>
          {book.results.map((v, i) => (
            <article key={i}>
              <h4>
                {dayLabel(v.day)} · {v.mode === 'expert' ? 'Chuyên gia' : 'Có trợ giúp'} · {v.points} điểm
              </h4>
              <ul>
                {v.reports.map((r) => (
                  <li key={r.target}>
                    {siteFor(r.target).name} · {r.points} điểm, {r.readings} số đo, {r.misses} lần sai
                    {r.assisted ? ' · dùng trợ giúp' : ''}
                  </li>
                ))}
              </ul>
              {!run && (
                <button disabled={busy} onClick={() => void send({ type: 'start', mode: v.mode, day: v.day })}>
                  Chơi lại hồ sơ này
                </button>
              )}
            </article>
          ))}
        </details>
      )}
    </section>
  );
}
