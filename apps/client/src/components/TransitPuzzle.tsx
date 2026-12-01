import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  assess,
  blankLayout,
  dayKey,
  LINES,
  STATIONS,
  WINDOWS,
  layoutCost,
  makeBoard,
  missLabels,
  recentDays,
  stepFree,
  type Miss,
} from '../game/transit-puzzle';
import { applyMove, freshTransit, transitTransaction, type Move, type TransitSave } from '../game/transit-puzzle-store';
import { TransitPuzzleMap } from './TransitPuzzleMap';
import './TransitPuzzle.css';

const station = (id: number) => String.fromCharCode(65 + id) + ' · ' + STATIONS[id].name;
const road = (key: string) =>
  key
    .split('-')
    .map((s) => STATIONS[Number(s)].name)
    .join(' – ');
export function TransitPuzzle() {
  const [days, setDays] = useState(() => recentDays()),
    [day, setDay] = useState(() => dayKey());
  const [save, setSave] = useState<TransitSave | null>(null),
    [lineId, setLineId] = useState(0),
    [selected, setSelected] = useState(0),
    [period, setPeriod] = useState(0);
  const [busy, setBusy] = useState(true),
    [error, setError] = useState(''),
    [info, setInfo] = useState(''),
    [fallback, setFallback] = useState(false);
  const transient = useRef(new Map<string, TransitSave>()),
    activeDay = useRef(day);
  activeDay.current = day;
  useEffect(() => {
    const handle = globalThis.setInterval(() => {
      const dates = recentDays();
      setDays((prev) => (prev[0] === dates[0] ? prev : dates));
      setDay((d) => (dates.includes(d) ? d : dates[0]));
    }, 60000);
    return () => clearInterval(handle);
  }, []);
  useEffect(() => {
    let live = true;
    setSave(null);
    setBusy(true);
    setError('');
    setInfo('');
    transitTransaction(day)
      .then((value) => {
        if (live) {
          setSave(value);
          setFallback(false);
        }
      })
      .catch((cause: unknown) => {
        if (live) {
          if (cause instanceof Error && cause.message === 'Bản lưu chưa tương thích.')
            setError(cause.message + ' Phương án cũ được giữ trong trình duyệt.');
          setSave(transient.current.get(day) ?? freshTransit(day));
          setFallback(true);
        }
      })
      .finally(() => {
        if (live) setBusy(false);
      });
    return () => {
      live = false;
    };
  }, [day]);
  const send = useCallback(
    async (move: Move) => {
      if (!save || busy) return;
      setBusy(true);
      setError('');
      setInfo('');
      try {
        let next: TransitSave;
        if (fallback) {
          next = applyMove(save, move);
          transient.current.set(day, next);
        } else next = await transitTransaction(day, { revision: save.revision, move });
        if (activeDay.current === day) {
          setSave(next);
          if (move.type === 'submit')
            setInfo(next.last?.win ? 'Đạt mục tiêu vận tải!' : 'Đã chấm phương án. Hãy sửa mạng để tăng mức phục vụ.');
        }
      } catch (e) {
        if (activeDay.current === day) {
          setError(e instanceof Error ? e.message : 'Chưa lưu được phương án.');
          if (!fallback)
            try {
              const latest = await transitTransaction(day);
              if (activeDay.current === day) setSave(latest);
            } catch {
              /* Retain the current layout for retry. */
            }
        }
      } finally {
        if (activeDay.current === day) setBusy(false);
      }
    },
    [save, busy, day, fallback],
  );
  const board = useMemo(() => makeBoard(day), [day]);
  const plan = save?.plan;
  const simulation = useMemo(() => assess(board, plan ?? blankLayout()), [board, plan]);
  const scenario = board.windows[period],
    result = simulation.windows[period];
  if (!save || !plan)
    return (
      <section aria-label='Mạng lưới giao thông'>
        <p role='status'>Đang mở mạng lưới…</p>
      </section>
    );
  const line = plan.lines[lineId],
    cost = layoutCost(plan);
  return (
    <section className='transit-puzzle' aria-label='Mạng lưới giao thông'>
      <header>
        <h3>Mạng lưới giao thông</h3>
        <label>
          Ngày thử thách
          <select disabled={busy} value={day} onChange={(e) => setDay(e.target.value)}>
            {days.map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
        </label>
      </header>
      <p>
        Mỗi khung giờ, hành khách tìm đường tới nơi đúng hạn. Phục vụ ít nhất 45% tổng số khách và 30% khách cần lối
        tiếp cận trong ngân sách.
      </p>
      {fallback && <p role='status'>Bộ nhớ trình duyệt không khả dụng. Phương án chỉ giữ khi bảng còn mở.</p>}
      <p className='transit-budget'>
        <strong>
          Ngân sách {cost.total}/{board.budget}
        </strong>{' '}
        · Hành lang {cost.construction} · Xe {cost.service} · Trạm {cost.access}
      </p>
      <TransitPuzzleMap plan={plan} window={scenario} selected={selected} onSelect={setSelected} />
      <div className='transit-selects'>
        <label>
          Tuyến đang sửa
          <select value={lineId} onChange={(e) => setLineId(Number(e.target.value))}>
            {LINES.map((l, i) => (
              <option key={l} value={i}>
                Tuyến {l}
              </option>
            ))}
          </select>
        </label>
        <label>
          Trạm đang chọn
          <select value={selected} onChange={(e) => setSelected(Number(e.target.value))}>
            {STATIONS.map((_, i) => (
              <option key={i} value={i}>
                {station(i)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <fieldset disabled={busy}>
        <legend>Tuyến {LINES[lineId]}</legend>
        <p>
          {line.stops.length
            ? line.stops.map((s) => station(s) + (s === line.skip ? ' (chạy qua)' : '')).join(' → ')
            : 'Chọn trạm đầu tiên rồi nối các trạm tiếp theo.'}
          {line.loop ? ' ↻' : ''}
        </p>
        <div className='transit-actions'>
          <button
            disabled={line.stops.includes(selected)}
            onClick={() => void send({ type: 'append', line: lineId, station: selected })}
          >
            Nối trạm đã chọn
          </button>
          <button
            disabled={!line.stops.includes(selected)}
            onClick={() => void send({ type: 'remove', line: lineId, station: selected })}
          >
            Gỡ trạm khỏi tuyến
          </button>
          <button disabled={line.stops.length < 2} onClick={() => void send({ type: 'reverse', line: lineId })}>
            Đảo chiều tuyến
          </button>
        </div>
        <div className='transit-selects'>
          <label>
            Số xe trên tuyến
            <select
              value={line.vehicles}
              onChange={(e) => void send({ type: 'vehicles', line: lineId, count: Number(e.target.value) })}
            >
              {[1, 2, 3].map((n) => (
                <option key={n} value={n}>
                  {n} xe · {n * 4} chỗ mỗi đoạn
                </option>
              ))}
            </select>
          </label>
          <label>
            Chạy nhanh qua trạm
            <select
              value={line.skip ?? ''}
              onChange={(e) =>
                void send({
                  type: 'express',
                  line: lineId,
                  station: e.target.value === '' ? null : Number(e.target.value),
                })
              }
            >
              <option value=''>Dừng mọi trạm</option>
              {line.stops.slice(1, -1).map((s) => (
                <option key={s} value={s}>
                  {station(s)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          <input type='checkbox' checked={line.oneWay} onChange={() => void send({ type: 'oneWay', line: lineId })} />{' '}
          Chỉ chạy chiều mũi tên (giảm chi phí xe)
        </label>
        <label>
          <input
            type='checkbox'
            checked={line.loop}
            disabled={line.stops.length < 3}
            onChange={() => void send({ type: 'loop', line: lineId })}
          />{' '}
          Nối điểm cuối về đầu thành tuyến vòng
        </label>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Hạ tầng ở {STATIONS[selected].name}</legend>
        <label>
          <input
            type='checkbox'
            checked={plan.hubs.includes(selected)}
            onChange={() => void send({ type: 'hub', station: selected })}
          />{' '}
          Cho phép đổi tuyến tại trạm (4 vốn)
        </label>
        <label>
          <input
            type='checkbox'
            checked={stepFree(plan, selected)}
            disabled={stepFree(blankLayout(), selected)}
            onChange={() => void send({ type: 'ramp', station: selected })}
          />{' '}
          Lối lên không bậc (3 vốn tại trạm chưa có)
        </label>
      </fieldset>
      <fieldset disabled={busy}>
        <legend>Mô phỏng phục vụ</legend>
        <div className='transit-selects'>
          <label>
            Khung giờ
            <select value={period} onChange={(e) => setPeriod(Number(e.target.value))}>
              {WINDOWS.map((w, i) => (
                <option key={w} value={i}>
                  {w}
                </option>
              ))}
            </select>
          </label>
          <label>
            Điều phối ghế
            <select
              value={plan.policy}
              onChange={(e) =>
                void send({ type: 'policy', policy: e.target.value === 'essential' ? 'essential' : 'fair' })
              }
            >
              <option value='fair'>Luân phiên từng nhóm</option>
              <option value='essential'>Xếp khách cần tiếp cận trước</option>
            </select>
          </label>
        </div>
        <p>
          {scenario.works
            ? `Thi công · đóng đoạn ${road(scenario.works)}`
            : scenario.rain
              ? 'Mưa · mỗi lần qua sông thêm 2 phút.'
              : 'Đường thông thoáng.'}
        </p>
        <p>
          <strong>
            {result.served}/{result.total} khách đến đúng giờ
          </strong>
        </p>
        <ul className='transit-flows'>
          {scenario.demands.map((d, i) => {
            const f = result.flows[i];
            return (
              <li key={i}>
                <details>
                  <summary>
                    {STATIONS[d.from].name} → {STATIONS[d.to].name} · {f.served}/{d.count}
                    {d.accessible ? ' · cần tiếp cận' : ''}
                  </summary>
                  <p>
                    Giới hạn {d.limit} phút.{' '}
                    {f.served > 0
                      ? `Hành trình vừa xếp: ${f.route.map((r) => LINES[r.line] + ' → ' + STATIONS[r.to].name).join(' · ')} (${f.time} phút).`
                      : ''}
                  </p>
                  {Object.entries(f.miss).map(([reason, n]) => (
                    <small key={reason}>
                      {missLabels[reason as Miss]} · {n} khách{' '}
                    </small>
                  ))}
                </details>
              </li>
            );
          })}
        </ul>
        <details>
          <summary>Tải theo chiều của từng tuyến</summary>
          {result.loads.length ? (
            <ol>
              {result.loads.map((l) => {
                const [id, pair] = l.track.split(':'),
                  [a, b] = pair.split('>').map(Number);
                return (
                  <li key={l.track}>
                    {LINES[Number(id)]} · {STATIONS[a].name} → {STATIONS[b].name} · {l.used}/{l.capacity} chỗ
                  </li>
                );
              })}
            </ol>
          ) : (
            <p>Chưa có đoạn chở khách.</p>
          )}
        </details>
      </fieldset>
      <p>
        <strong>
          Cả ngày · {simulation.rate}% phục vụ · {simulation.accessRate}% tiếp cận
        </strong>{' '}
        · {simulation.score} điểm dự kiến
      </p>
      {cost.total > board.budget && (
        <p role='status'>Vượt {cost.total - board.budget} vốn. Gỡ hạ tầng hoặc giảm xe để nộp bài.</p>
      )}
      <div className='transit-actions'>
        <button
          disabled={busy || !simulation.served || cost.total > board.budget}
          onClick={() => void send({ type: 'submit' })}
        >
          Chấm cả ngày
        </button>
        <button disabled={busy || !save.undo.length} onClick={() => void send({ type: 'undo' })}>
          Hoàn tác
        </button>
        <button disabled={busy || !save.redo.length} onClick={() => void send({ type: 'redo' })}>
          Làm lại bước
        </button>
        <button
          disabled={
            busy ||
            (!plan.lines.some((l) => l.stops.length) &&
              !plan.hubs.length &&
              !plan.ramps.length &&
              plan.policy === 'fair' &&
              plan.lines.every((l) => l.vehicles === 1 && !l.oneWay))
          }
          onClick={() => void send({ type: 'reset' })}
        >
          Dựng lại từ đầu
        </button>
      </div>
      {save.best && (
        <aside>
          <p>
            <strong>Kỷ lục ngày · {save.best.score} điểm</strong> · {save.best.rate}% phục vụ · {save.best.accessRate}%
            tiếp cận · {save.best.cost} vốn
          </p>
          <p>
            {save.attempts} lần nộp · Lần gần nhất {save.last?.score} điểm · Chênh với kỷ lục{' '}
            {simulation.score - save.best.score} điểm
          </p>
          <button
            disabled={busy || JSON.stringify(plan) === JSON.stringify(save.best.plan)}
            onClick={() => void send({ type: 'restore' })}
          >
            Khôi phục phương án kỷ lục
          </button>
        </aside>
      )}
      {!!info && <p role='status'>{info}</p>}
      {!!error && <p role='alert'>{error}</p>}
      <details>
        <summary>Chi phí và cách xếp khách</summary>
        <p>
          Hai tuyến chung hành lang chỉ trả phí xây một lần. Qua sông tốn thêm 3 vốn. Mỗi xe có bốn chỗ cho từng đoạn và
          từng chiều trong một khung giờ. Thêm xe giảm thời gian chờ.
        </p>
        <p>
          Chuyển tuyến cần trạm trung chuyển. Khách cần tiếp cận phải có lối không bậc ở đầu, cuối và điểm đổi tuyến.
          Mỗi khách chọn hành trình nhanh nhất còn chỗ đáp ứng hạn đến. Điểm gồm 10 mỗi khách, thêm 5 cho khách cần tiếp
          cận, cộng vốn dư rồi trừ thời gian đi trung bình.
        </p>
      </details>
    </section>
  );
}
