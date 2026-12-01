import { useState } from 'react';
import type { GameplayState, PlayerState } from '@xeom-rush/shared';
import { CityCircuit } from './CityCircuit';
import { RoutePlanner } from './RoutePlanner';
import { useGameDialog } from './useGameDialog';

export function ShiftOperations({
  open,
  onClose,
  player,
  gameplay,
  visited,
  publicCity,
  speed,
}: {
  open: boolean;
  onClose: () => void;
  player: PlayerState | null;
  gameplay: GameplayState | null;
  visited?: readonly string[];
  publicCity: boolean;
  speed: number;
}) {
  const ref = useGameDialog(open, onClose);
  const [section, setSection] = useState<'route' | 'circuit'>('route');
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
          visible={open && (section === 'route' || !publicCity)}
        />
        {open && publicCity && section === 'circuit' && (
          <CityCircuit
            state={gameplay?.circuit}
            busy={!!player?.passengerId || !!gameplay?.practice}
            onDrive={onClose}
          />
        )}
      </section>
    </div>
  );
}
