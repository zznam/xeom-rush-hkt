import { memo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  GOAL_LABELS,
  MODE_LABELS,
  type GoalMetric,
  type ShiftGoal,
  type ShiftMode,
  type ShiftRecord,
} from '../game/shift-notebook';
import {
  analysisPeriods,
  assessGoal,
  calibrateGoal,
  coachingNotes,
  explainChange,
  incomePattern,
  periodStats,
  planEarnings,
  referenceShifts,
  shiftStreak,
  unusualResults,
  type AnalysisPeriod,
} from '../game/shift-analysis';
import './ShiftAnalysis.css';

type Props = { shifts: ShiftRecord[]; goal: ShiftGoal | null };
const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 });
const date = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });
const value = (n: number | null, unit = '') => (n === null ? '—' : number.format(n) + unit);
const percent = (share: number | null) => value(share === null ? null : share * 100, '%');
const signed = (n: number) => (n > 0 ? '+' : '') + value(n);
const durationLabels: Record<AnalysisPeriod, string> = {
  five: '5 ca gần nhất',
  week: '7 ngày qua',
  month: '30 ngày qua',
};
const metricLabels = { ...GOAL_LABELS, fines: 'Tiền phạt (đ)' };
const metricKeys = Object.keys(metricLabels) as (keyof typeof metricLabels)[];

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className='analysis-row'>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function HistoryReport({ current, previous }: { current: ShiftRecord[]; previous: ShiftRecord[] }) {
  const now = periodStats(current);
  const before = periodStats(previous);
  const change = explainChange(now, before);
  const pattern = incomePattern(current);
  const anomalies = unusualResults(current);
  const streak = shiftStreak(current, (s) => s.fines === 0);
  const notes = coachingNotes(now);
  return (
    <>
      <h4>Hiệu quả trong kỳ</h4>
      <dl>
        <Row label='Thu nhập bình quân mỗi ca'>{value(now.perShift, 'đ')}</Row>
        <Row label='Thu nhập mỗi chuyến'>{value(now.perTrip, 'đ')}</Row>
        <Row label='Thu nhập mỗi km'>{value(now.perKm, 'đ')}</Row>
        <Row label='Tỷ lệ chuyến an toàn'>
          {percent(now.cleanRate)} ({value(now.cleanTrips)}/{value(now.deliveries)})
        </Row>
        <Row label='Phần thu nhập gộp mất do phạt'>
          {percent(now.fineShare)} · {now.fined}/{current.length} ca bị phạt
        </Row>
        <Row label='Quãng đường ở ca chưa hoàn thành chuyến'>
          {value(now.idleDistance, 'm')} · {percent(now.idleShare)}
        </Row>
        <Row label='Chuỗi ca không bị phạt'>
          {streak.current} hiện tại · {streak.longest} dài nhất
        </Row>
      </dl>
      <details>
        <summary>So với kỳ liền trước</summary>
        <p>
          {current.length} ca kỳ này · {previous.length} ca kỳ trước trong nhật ký.
        </p>
        {before.perShift === null ? (
          <p>Chưa có ca đối chiếu trong kỳ trước.</p>
        ) : (
          <dl>
            <Row label='Chênh lệch thu nhập mỗi ca'>{signed(now.perShift! - before.perShift)}đ</Row>
            {before.cleanRate !== null && now.cleanRate !== null && (
              <Row label='Chênh lệch tỷ lệ an toàn'>{signed(100 * (now.cleanRate - before.cleanRate))} điểm %</Row>
            )}
            {change && (
              <>
                <Row label='Phần chênh do số chuyến mỗi ca'>{signed(change.volume)}đ</Row>
                <Row label='Phần chênh do thu nhập mỗi chuyến'>{signed(change.yield)}đ</Row>
              </>
            )}
          </dl>
        )}
      </details>
      <details>
        <summary>Xu hướng và ca khác thường</summary>
        {pattern ? (
          <dl>
            <Row label='Thay đổi thu nhập mỗi ca (độ dốc trung vị)'>{signed(pattern.slope)}đ</Row>
            <Row label='Dự báo thu nhập ca kế theo xu hướng'>{value(pattern.estimate, 'đ')}</Row>
            <Row label='Khoảng thu nhập của 50% ca ở giữa'>
              {value(pattern.lowerQuartile, 'đ')} – {value(pattern.upperQuartile, 'đ')}
            </Row>
          </dl>
        ) : (
          <p>Cần ít nhất 3 ca trong kỳ để ước lượng xu hướng.</p>
        )}
        {current.length < 5 ? (
          <p>Cần 5 ca để kiểm tra điểm khác thường ở ca mới nhất.</p>
        ) : anomalies.length ? (
          <ul>
            {anomalies.map((a) => (
              <li key={a.metric}>
                {metricLabels[a.metric]} ở ca mới nhất lệch {signed(a.difference)} so với trung vị {value(a.typical)}{' '}
                của các ca trước.
              </li>
            ))}
          </ul>
        ) : (
          <p>Ca mới nhất nằm trong mức biến động thông thường về thu nhập, tiền phạt và quãng đường.</p>
        )}
      </details>
      <details>
        <summary>Gợi ý luyện tập</summary>
        {notes.length ? (
          <ul>
            {notes.map(({ topic, share }) => (
              <li key={topic}>
                {percent(share)}{' '}
                {
                  {
                    idle: 'quãng đường thuộc các ca chưa hoàn thành chuyến. Thử ưu tiên điểm đón gần và hoàn thành một chuyến trước khi kết thúc.',
                    fines: 'thu nhập trước phạt đã dùng trả phạt. Giảm tốc ở giao lộ và nhường người đi bộ.',
                    clean: 'chuyến chưa đạt chuẩn an toàn. Giữ khoảng cách với xe phía trước khi đang chở khách.',
                  }[topic]
                }
              </li>
            ))}
          </ul>
        ) : (
          <p>
            {now.deliveries
              ? 'Mọi chuyến đã hoàn thành đều an toàn và các ca chưa ghi nhận tiền phạt.'
              : 'Hoàn thành một chuyến để nhận gợi ý về kỹ năng lái.'}
          </p>
        )}
      </details>
    </>
  );
}

function GoalLab({ current, goal }: { current: ShiftRecord[]; goal: ShiftGoal | null }) {
  const [metric, setMetric] = useState<GoalMetric>(goal?.metric ?? 'deliveries');
  const [share, setShare] = useState(0.75);
  const [target, setTarget] = useState('1000');
  const calibration = calibrateGoal(current, metric, share);
  const plan = planEarnings(current, Number(target));
  const history = goal && assessGoal(current, goal);
  return (
    <details>
      <summary>Mô phỏng mục tiêu và kế hoạch thu nhập</summary>
      {goal && history ? (
        <>
          <p>
            Với mục tiêu hiện tại ({GOAL_LABELS[goal.metric]} ≥ {value(goal.target)}), {history.hits}/{current.length}{' '}
            ca đã đạt.
          </p>
          <dl>
            <Row label='Chuỗi đạt mục tiêu'>
              {history.streak.current} hiện tại · {history.streak.longest} dài nhất
            </Row>
            {history.hits < current.length && (
              <Row label='Mức thiếu trung vị khi trượt mục tiêu'>{value(history.typicalGap)}</Row>
            )}
          </dl>
        </>
      ) : (
        <p>Lưu mục tiêu ca xe để xem tỷ lệ đạt trong quá khứ.</p>
      )}
      <div className='analysis-inputs'>
        <label>
          Chỉ số mô phỏng
          <select value={metric} onChange={(event) => setMetric(event.target.value as GoalMetric)}>
            {Object.entries(GOAL_LABELS).map(([k, label]) => (
              <option value={k} key={k}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Tỷ lệ ca muốn đạt
          <select value={share} onChange={(event) => setShare(Number(event.target.value))}>
            <option value={0.5}>Ít nhất 50%</option>
            <option value={0.75}>Ít nhất 75%</option>
            <option value={0.9}>Ít nhất 90%</option>
          </select>
        </label>
      </div>
      {calibration && (
        <p>
          {calibration.target > 0
            ? `Mức mục tiêu gợi ý: ${value(calibration.target)} · ${calibration.hits}/${current.length} ca đã đạt.`
            : 'Chưa có mức dương đạt tỷ lệ đã chọn.'}
        </p>
      )}
      <label>
        Tổng thu nhập muốn tích lũy (đ)
        <input type='number' min='1' step='1' value={target} onChange={(event) => setTarget(event.target.value)} />
      </label>
      {plan ? (
        <p>
          Theo trung vị trong kỳ, cần khoảng {value(plan.count)} ca và {value(plan.distance, 'm')} để đạt{' '}
          {value(Number(target), 'đ')}.
        </p>
      ) : (
        <p>Nhập số tiền nguyên dương và chọn kỳ có thu nhập trung vị lớn hơn 0 để ước tính.</p>
      )}
    </details>
  );
}

function CompareShifts({ shifts }: { shifts: ShiftRecord[] }) {
  const [selectedId, setSelectedId] = useState('');
  const [baseId, setBaseId] = useState('');
  const selected = shifts.find((s) => s.id === selectedId) ?? shifts[0];
  const others = shifts.filter((s) => s.id !== selected.id);
  const base = others.find((s) => s.id === baseId) ?? others[0];
  const frontier = referenceShifts(shifts);
  const label = (s: ShiftRecord) =>
    `Ca ${shifts.length - shifts.indexOf(s)} · ${date.format(s.endedAt)} · ${value(s.score, 'đ')}`;
  return (
    <details>
      <summary>Đối chiếu hai ca và tìm ca mẫu</summary>
      {frontier.length > 0 && (
        <>
          <p>Ca mẫu cân bằng thu nhập, tỷ lệ an toàn và quãng đường. Chọn một ca làm mốc đối chiếu.</p>
          <ul className='analysis-references'>
            {frontier.map((s) => (
              <li key={s.id}>
                <button
                  type='button'
                  onClick={() => {
                    if (selected.id === s.id && base) setSelectedId(base.id);
                    setBaseId(s.id);
                  }}
                >
                  {label(s)}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className='analysis-inputs'>
        <label>
          Ca cần xem
          <select value={selected.id} onChange={(e) => setSelectedId(e.target.value)}>
            {shifts.map((s) => (
              <option key={s.id} value={s.id}>
                {label(s)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Ca làm mốc
          <select value={base.id} onChange={(e) => setBaseId(e.target.value)}>
            {others.map((s) => (
              <option key={s.id} value={s.id}>
                {label(s)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <dl>
        {metricKeys.map((key) => (
          <Row key={key} label={metricLabels[key]}>
            {value(selected[key])} · {signed(selected[key] - base[key])} so với mốc
          </Row>
        ))}
      </dl>
    </details>
  );
}

function AnalysisBody({ shifts, goal }: Props) {
  const [mode, setMode] = useState<ShiftMode>(shifts[0]?.mode ?? 'career');
  const [period, setPeriod] = useState<AnalysisPeriod>('five');
  const { current, previous } = analysisPeriods(shifts, mode, period, Date.now());
  return (
    <>
      <div className='analysis-inputs'>
        <label>
          Chế độ phân tích
          <select value={mode} onChange={(e) => setMode(e.target.value as ShiftMode)}>
            {Object.entries(MODE_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Kỳ phân tích
          <select value={period} onChange={(e) => setPeriod(e.target.value as AnalysisPeriod)}>
            {Object.entries(durationLabels).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {current.length === 0 ? (
        <p>Chưa có ca đã lưu cho chế độ và kỳ này.</p>
      ) : (
        <>
          <p>
            {current.length} ca trong kỳ · {date.format(current[current.length - 1].endedAt)} –{' '}
            {date.format(current[0].endedAt)}
          </p>
          <HistoryReport current={current} previous={previous} />
          <GoalLab current={current} goal={goal} />
          {current.length >= 2 && <CompareShifts shifts={current} />}
        </>
      )}
    </>
  );
}

export const ShiftAnalysis = memo(function ShiftAnalysis({ shifts, goal }: Props) {
  const [opened, setOpened] = useState(false);
  return (
    <details className='shift-analysis' onToggle={(event) => setOpened(event.currentTarget.open)}>
      <summary>Phân tích ca xe</summary>
      {opened && <AnalysisBody shifts={shifts} goal={goal} />}
    </details>
  );
});
