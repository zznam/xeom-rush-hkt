import { lazy, Suspense, useState, type RefObject } from 'react';
import { isCircuitActive } from '@xeom-rush/shared';
import { CargoExchange } from './CargoExchange';
import type { ShiftMode } from '../game/shift-notebook';
import type { GameplayState, PlayerState } from '@xeom-rush/shared';
import { CityCircuit } from './CityCircuit';
import { RoutePlanner } from './RoutePlanner';
import { useGameDialog } from './useGameDialog';

const ShuttlePanel = lazy(() => import('./ShuttleService').then((m) => ({ default: m.ShuttlePanel })));
const ReplayStudio = lazy(() => import('./ReplayStudio').then((module) => ({ default: module.ReplayStudio })));

export function ShiftOperations({
  open,
  onClose,
  player,
  gameplay,
  visited,
  publicCity,
  mode,
  connected,
  sampleSource,
  speed,
}: {
  open: boolean;
  onClose: () => void;
  player: PlayerState | null;
  gameplay: GameplayState | null;
  visited?: readonly string[];
  publicCity: boolean;
  mode: ShiftMode;
  connected: boolean;
  sampleSource: RefObject<{ receivedAt: number; player: PlayerState } | null>;
  speed: number;
}) {
  const ref = useGameDialog(open, onClose);
  const [openedReplay, setOpenedReplay] = useState(false);
  const [section, setSection] = useState<'route' | 'circuit' | 'cargo' | 'replay' | 'shuttle'>('route');
  return (
    <div className={open ? 'club-cover' : undefined} hidden={!open}>
      <section
        ref={ref}
        role={open ? 'dialog' : undefined}
        aria-modal={open || undefined}
        aria-label='Điều hành'
        className='club-panel'
      >
        {open && (
          <>
            <header>
              <h2>Điều hành ca xe</h2>
              <button onClick={onClose}>Đóng</button>
            </header>
            <nav aria-label='Công cụ điều hành'>
              <button aria-pressed={section === 'route'} onClick={() => setSection('route')}>
                Lộ trình
              </button>{' '}
              <button
                aria-pressed={section === 'replay'}
                onClick={() => {
                  setOpenedReplay(true);
                  setSection('replay');
                }}
              >
                Xem lại
              </button>{' '}
              {publicCity && gameplay?.shuttle && (
                <button aria-pressed={section === 'shuttle'} onClick={() => setSection('shuttle')}>
                  Xe tuyến
                </button>
              )}{' '}
              {publicCity && gameplay?.cargo && (
                <button aria-pressed={section === 'cargo'} onClick={() => setSection('cargo')}>
                  Bến hàng
                </button>
              )}{' '}
              {publicCity && (
                <button aria-pressed={section === 'circuit'} onClick={() => setSection('circuit')}>
                  Đường đua
                </button>
              )}
            </nav>
          </>
        )}
        <RoutePlanner
          speed={speed}
          player={player}
          gameplay={gameplay}
          visited={visited}
          visible={open && (section === 'route' || (!publicCity && section !== 'replay'))}
        />
        {openedReplay && (
          <Suspense fallback={open && section === 'replay' ? <p>Đang mở bản ghi…</p> : null}>
            <ReplayStudio
              sampleSource={sampleSource}
              visible={open && section === 'replay'}
              player={player}
              gameplay={gameplay}
              connected={connected}
              mode={mode}
            />
          </Suspense>
        )}
        {open && publicCity && section === 'shuttle' && (
          <Suspense fallback={<p>Đang mở xe tuyến…</p>}>
            <ShuttlePanel
              player={player}
              state={gameplay?.shuttle}
              tick={gameplay?.tick ?? 0}
              busy={
                !!player?.passengerId ||
                !!gameplay?.practice ||
                !!gameplay?.cargo?.manifest ||
                !!(gameplay?.circuit?.race && isCircuitActive(gameplay.circuit.race.phase))
              }
              onDrive={onClose}
            />
          </Suspense>
        )}
        {open && publicCity && section === 'cargo' && (
          <CargoExchange
            state={gameplay?.cargo}
            tick={gameplay?.tick ?? 0}
            busy={
              !!player?.passengerId ||
              !!gameplay?.shuttle?.run ||
              !!gameplay?.practice ||
              !!(gameplay?.circuit?.race && isCircuitActive(gameplay.circuit.race.phase))
            }
            onDrive={onClose}
          />
        )}
        {open && publicCity && section === 'circuit' && (
          <CityCircuit
            state={gameplay?.circuit}
            busy={
              !!player?.passengerId || !!gameplay?.practice || !!gameplay?.cargo?.manifest || !!gameplay?.shuttle?.run
            }
            onDrive={onClose}
          />
        )}
      </section>
    </div>
  );
}
