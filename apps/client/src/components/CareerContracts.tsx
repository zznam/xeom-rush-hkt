import { useEffect, useState } from 'react';
import {
  CONTRACTS,
  basePayout,
  budget,
  contractProgress,
  performContractAction,
  readContracts,
  recoverContracts,
  requiredContracts,
  rewardFor,
  runStatus,
  watchContracts,
  type ContractAction,
  type ContractBook,
  type ContractId,
} from '../game/career-contracts';
import './CareerContracts.css';

export function CareerContracts() {
  const [book, setBook] = useState<ContractBook | null>(null);
  const [terms, setTerms] = useState<'standard' | 'express'>('standard');
  const [choice, setChoice] = useState<ContractId>('apprentice');
  const [pending, setPending] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [request, setRequest] = useState(0);
  useEffect(() => {
    let mounted = true;
    const refresh = (recover = false) => {
      void (recover ? recoverContracts() : readContracts())
        .then((state) => {
          if (mounted) {
            setBook(state);
            setError('');
          }
        })
        .catch(() => {
          if (mounted) setError('Không thể đọc hợp đồng trên trình duyệt này.');
        });
    };
    const stop = watchContracts(() => refresh());
    refresh(true);
    return () => {
      mounted = false;
      stop();
    };
  }, [request]);

  async function act(action: ContractAction) {
    setPending(true);
    try {
      const next = await performContractAction(action);
      setBook(next);
      setError('');
      setConfirm(null);
    } catch {
      setError('Chưa lưu được thay đổi. Kiểm tra bộ nhớ trình duyệt rồi thử lại.');
    } finally {
      setPending(false);
    }
  }

  const run = book?.active;
  const offer = CONTRACTS[run?.contract ?? choice];
  const status = run && runStatus(run);
  const currentTerms = run?.terms ?? terms;
  const progress = run && contractProgress(run);
  const missing = book && requiredContracts(book, offer);
  const submitRun = (type: 'extend' | 'rewind' | 'claim' | 'close') => {
    if (run) void act({ type, runId: run.id, now: Date.now(), shiftId: run.shifts.at(-1)?.id });
  };
  return (
    <section className='career-contracts' aria-label='Hợp đồng bến xe'>
      <h3>Hợp đồng bến xe</h3>
      <p>
        Chọn hợp đồng trước khi kết thúc ca thành phố. Phiếu bến dùng để xử lý ca hỏng và được lưu trên trình duyệt này.
      </p>
      {error && (
        <p role='alert'>
          {error} <button onClick={() => setRequest(request + 1)}>Tải lại hợp đồng</button>
        </p>
      )}
      {!book && !error && <p role='status'>Đang mở sổ hợp đồng…</p>}
      {book && (
        <>
          <p>
            <strong>{book.vouchers} phiếu bến</strong> · Đã hoàn thành {Object.keys(book.medals).length}/
            {Object.keys(CONTRACTS).length} hợp đồng
          </p>
          <fieldset disabled={pending}>
            <legend>{run ? offer.name : 'Nhận hợp đồng'}</legend>
            {!run && (
              <>
                <label>
                  Chọn tuyến hợp đồng
                  <select value={choice} onChange={(e) => setChoice(e.target.value as ContractId)}>
                    {Object.values(CONTRACTS).map((contract) => (
                      <option key={contract.id} value={contract.id}>
                        {contract.name}
                        {requiredContracts(book, contract).length ? ' · chưa mở' : ''}
                        {book.medals[contract.id] === 'gold'
                          ? ' · huy hiệu vàng'
                          : book.medals[contract.id]
                            ? ' · huy hiệu bạc'
                            : ''}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Điều khoản
                  <select value={terms} onChange={(e) => setTerms(e.target.value as typeof terms)}>
                    <option value='standard'>Tiêu chuẩn · huy hiệu bạc</option>
                    <option value='express'>Hỏa tốc · bớt 1 ca, gấp đôi phiếu, huy hiệu vàng</option>
                  </select>
                </label>
              </>
            )}
            <p>{offer.task}</p>
            <p>
              {currentTerms === 'express' ? 'Hỏa tốc' : 'Tiêu chuẩn'} ·{' '}
              {budget(offer, currentTerms) + Number(run?.extended ?? false)} ca · {basePayout(offer, currentTerms)}{' '}
              phiếu. Xong sớm và không dùng trợ giúp được thêm 2 phiếu.
            </p>
            {!run && (
              <>
                {!!missing?.length && <p>Cần hoàn thành: {missing.map((id) => CONTRACTS[id].name).join(', ')}.</p>}
                <button
                  disabled={!!missing?.length}
                  onClick={() =>
                    void act({ type: 'accept', contract: choice, terms, id: crypto.randomUUID(), now: Date.now() })
                  }
                >
                  Ký hợp đồng
                </button>
              </>
            )}
            {run && progress && (
              <>
                <p>{progress.detail}</p>
                <progress aria-label='Tiến độ hợp đồng bến xe' max={progress.target} value={progress.value} />
                <p>
                  Đã dùng {run.shifts.length} ca{run.ignored ? ' · đã đổi ca' : ''}
                  {run.extended ? ' · đã gia hạn' : ''}.
                </p>
                {status === 'won' ? (
                  <button onClick={() => submitRun('claim')}>Nhận {rewardFor(run).total} phiếu bến</button>
                ) : (
                  <>
                    {status === 'expired' && (
                      <>
                        <p>Hết lượt. Gia hạn, đổi ca cuối hoặc đóng hợp đồng để ký lại từ đầu.</p>
                        {!run.extended && (
                          <button disabled={book.vouchers < 2} onClick={() => submitRun('extend')}>
                            Gia hạn 1 ca · 2 phiếu
                          </button>
                        )}
                      </>
                    )}
                    {run.shifts.length > 0 && !run.ignored && (
                      <button disabled={book.vouchers < 1} onClick={() => submitRun('rewind')}>
                        Bỏ kết quả ca cuối và thay ca · 1 phiếu
                      </button>
                    )}
                    {confirm === run.id ? (
                      <div>
                        <p>Đóng hợp đồng và bỏ tiến độ lần này?</p>
                        <button onClick={() => submitRun('close')}>Xác nhận đóng hợp đồng</button>
                        <button onClick={() => setConfirm(null)}>Giữ hợp đồng</button>
                      </div>
                    ) : (
                      <button onClick={() => setConfirm(run.id)}>Đóng hợp đồng</button>
                    )}
                  </>
                )}
                {!!run.shifts.length && (
                  <details>
                    <summary>Các ca tính vào hợp đồng</summary>
                    <ol>
                      {run.shifts.map((s) => (
                        <li key={s.id}>
                          {s.deliveries} chuyến · {s.cleanTrips} an toàn · {s.score.toLocaleString('vi-VN')}đ ·{' '}
                          {s.distance.toLocaleString('vi-VN')} m · phạt {s.fines.toLocaleString('vi-VN')}đ
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
              </>
            )}
          </fieldset>
          {!!book.history.length && (
            <details>
              <summary>Biên nhận hợp đồng ({book.history.length})</summary>
              <ol>
                {book.history.map((entry) => (
                  <li key={entry.run}>
                    {CONTRACTS[entry.contract].name} · {new Date(entry.endedAt).toLocaleDateString('vi-VN')} ·{' '}
                    {entry.shifts} ca · {entry.outcome === 'claimed' ? `+${entry.reward} phiếu` : 'Đã đóng'}
                  </li>
                ))}
              </ol>
            </details>
          )}
        </>
      )}
    </section>
  );
}
