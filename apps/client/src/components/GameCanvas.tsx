import { TeamPlayPanel } from './TeamPlayPanel';
import { RoomPanel } from './RoomPanel';
import { RoomLauncher } from './RoomHub';
import { roomApiBase } from '../game/rooms';
import type { RoomState } from '@xeom-rush/shared';
import { SettingsPanel } from './SettingsPanel';
import { useGameDialog } from './useGameDialog';
import { DriverPanel } from './DriverPanel';
import { ShiftOperations } from './ShiftOperations';
import { ShiftResult } from './ShiftNotebook';
import { shiftMetrics, type ShiftRecord, type ShiftMode } from '../game/shift-notebook';
import type { CareerProfile, ShiftSummary, GameplayState } from '@xeom-rush/shared';
import { formatShiftShare } from '@xeom-rush/shared';
import React, { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { network, type ConnectionState, type ServerEnd } from '../game/network';
import { loadPreferences, savePreferences, readStored, writeStored } from '../game/preferences';
import { inputHandler } from '../game/input';
import { prediction } from '../game/prediction';
import { interpolation } from '../game/interpolation';
import { GameRenderer } from '../game/renderer';
import { soundEngine } from '../game/sound-engine';
import {
  type WorldSnapshot,
  type PlayerState,
  type PassengerState,
  type TrafficLightState,
  type PedestrianState,
  type ConfigPayload,
  type SnapshotPacketKind,
  districtAt,
  EPassengerTier,
  MOTORBIKE_SPEED,
} from '@xeom-rush/shared';
import { HUD, type FieldWaypoint } from './HUD';
import { DebugOverlay } from './DebugOverlay';
import './GameUI.css';

interface GameCanvasProps {
  username: string;
  serverUrl: string;
  cityLabel?: string;
  onDisconnect: (reason?: string) => void;
  onRoomJoin?: (url: string, name?: string) => void;
}

function ConnectionDialog({ state, onLeave }: { state: ConnectionState; onLeave: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    inputHandler.suspend();
    return () => {
      dialog.close();
      inputHandler.resume();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className='connection-cover'
      role='dialog'
      aria-labelledby='connection-title'
      aria-describedby='connection-description'
      onCancel={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        // The return button is the only action while the socket is unavailable.
        if (event.key === 'Tab') event.preventDefault();
      }}
    >
      <div className='connection-card'>
        <span aria-hidden='true' style={{ fontSize: 40 }}>
          🛵
        </span>
        <h2 id='connection-title'>{state === 'connecting' ? 'Đang lên xe…' : 'Chờ chút nha…'}</h2>
        <p id='connection-description'>
          {state === 'connecting'
            ? 'Đang tìm đường vào thành phố.'
            : 'Mạng hơi chậm. Đang kết nối lại chuyến xe của bạn.'}
        </p>
        <button className='toon-button' onClick={onLeave}>
          Về trang chủ
        </button>
      </div>
    </dialog>
  );
}

export const GameCanvas: React.FC<GameCanvasProps> = ({ username, serverUrl, cityLabel, onDisconnect, onRoomJoin }) => {
  const [fieldWaypoint, setFieldWaypoint] = useState<FieldWaypoint | null>(null);
  const [showTeam, setShowTeam] = useState(false);
  const [room, setRoom] = useState<RoomState | null>(null);
  const [gameplay, setGameplay] = useState<GameplayState | null>(null);
  const [career, setCareer] = useState<Omit<CareerProfile, 'contributions'> | null>(null);
  const [summary, setSummary] = useState<ShiftSummary | null>(null);
  const [cityRanking, setCityRanking] = useState<{ id: string; username: string; score: number; deliveries: number }[]>(
    [],
  );
  const careerCommand = useCallback((action: string, target?: string) => network.command(action, target), []);
  const [showSettings, setShowSettings] = useState(false);
  const [showOperations, setShowOperations] = useState(false);
  const [showDriver, setShowDriver] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<GameRenderer | null>(null);

  // States for HUD / Debug dashboard
  const replaySource = useRef<{ receivedAt: number; player: PlayerState } | null>(null);
  const [localPlayer, setLocalPlayer] = useState<PlayerState | null>(null);
  const [players, setPlayers] = useState<PlayerState[]>([]);
  const [passengers, setPassengers] = useState<PassengerState[]>([]);
  const passengersRef = useRef<PassengerState[]>([]);
  const trafficLightsRef = useRef<TrafficLightState[]>([]);
  const pedestriansRef = useRef<PedestrianState[]>([]);
  const [rtt, setRtt] = useState(0);
  const [tickRate, setTickRate] = useState(0);
  const [lastBytes, setLastBytes] = useState(0);
  const [lastPacketKind, setLastPacketKind] = useState<SnapshotPacketKind>('full');
  const [showDebug, setShowDebug] = useState(false);
  const showDebugRef = useRef(false);
  const [connectionState, setConnectionState] = useState<ConnectionState>('connecting');
  const [preferences, setPreferences] = useState(loadPreferences);
  const preferencesRef = useRef(preferences);
  const [deliveries, setDeliveries] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [showResults, setShowResults] = useState(false);
  const [shareStatus, setShareStatus] = useState('');
  const [playMode, setPlayMode] = useState<'career' | 'sandbox'>('career');
  const [finishedShift, setFinishedShift] = useState<ShiftRecord | null>(null);
  const shiftRef = useRef({
    score: 0,
    deliveries: 0,
    summary: null as ShiftSummary | null,
    mode: 'career' as ShiftMode,
  });
  shiftRef.current = {
    score: localPlayer?.score ?? 0,
    deliveries,
    summary,
    mode: room ? 'friends' : playMode,
  };
  const recordShift = useCallback((result?: ServerEnd['result']) => {
    const latest = shiftRef.current;
    setFinishedShift({
      id: crypto.randomUUID(),
      endedAt: Date.now(),
      mode: latest.mode === 'friends' ? 'friends' : (result?.mode ?? latest.mode),
      ...shiftMetrics(
        result?.score ?? latest.score,
        result?.deliveriesCount ?? latest.deliveries,
        result?.summary ?? latest.summary,
      ),
    });
  }, []);
  const [citySpeed, setCitySpeed] = useState(MOTORBIKE_SPEED);
  const [cityNotice, setCityNotice] = useState<string | null>(null);
  const pausedRef = useRef(false);
  const resultsRef = useGameDialog(showResults, () => {
    setShowResults(false);
    onDisconnect();
  });
  const [tutorialDone, setTutorialDone] = useState(() => readStored('tutorial') === 'done');
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const violationTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    preferencesRef.current = preferences;
    soundEngine.setEnabled(preferences.sound);
    rendererRef.current?.setReducedMotion(preferences.reducedMotion);
    inputHandler.configure(preferences);
    rendererRef.current?.setQuality(preferences.graphics);
    savePreferences(preferences);
  }, [preferences]);
  useEffect(() => {
    showDebugRef.current = showDebug;
  }, [showDebug]);
  const [violationAlert, setViolationAlert] = useState<string | null>(null);
  const previousViolationTickRef = useRef<number>(0);

  // Rush Hour state
  const [rushHour, setRushHour] = useState(false);
  const [rushHourTicksRemaining, setRushHourTicksRemaining] = useState(0);
  const previousRushHourRef = useRef(false);
  const rushHourEndsAtTickRef = useRef(0);

  // Streak state
  const [myStreak, setMyStreak] = useState(0);

  // Client-side prediction sequence counter
  const clientSeqRef = useRef(0);
  // Latency metrics tracking
  const snapshotTimesRef = useRef<number[]>([]);

  // Maintain local player position in mutable ref for requestAnimationFrame speed
  const localPlayerStateRef = useRef<PlayerState | null>(null);

  // Track previous passengerId to detect pickup/dropoff
  const previousPassengerIdRef = useRef<string | null>(null);
  // Track VIP passenger IDs we've already announced
  const announcedVIPsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!canvasRef.current || !containerRef.current) return;

    const canvas = canvasRef.current;
    const container = containerRef.current;

    // Create renderer
    const renderer = new GameRenderer(canvas);
    rendererRef.current = renderer;
    renderer.setReducedMotion(preferencesRef.current.reducedMotion);
    renderer.setQuality(preferencesRef.current.graphics);
    soundEngine.setEnabled(preferencesRef.current.sound);

    const handleResize = () => {
      renderer.resize(container.clientWidth, container.clientHeight);
    };
    handleResize();
    window.addEventListener('resize', handleResize);

    // H key → honk
    const handleHonk = (e: KeyboardEvent) => {
      if (
        !inputHandler.suspended &&
        !(e.target instanceof HTMLInputElement) &&
        !(e.target instanceof HTMLSelectElement) &&
        !e.repeat &&
        e.key.toLowerCase() === preferencesRef.current.bindings.horn
      ) {
        soundEngine.playHonk();
      }
    };
    window.addEventListener('keydown', handleHonk);

    // Track config variables from server
    let myPlayerId = '';
    let arrivalToastUntil = 0;

    // Register networking callbacks
    const unsubscribeConfig = network.registerConfigCallback((config: ConfigPayload) => {
      replaySource.current = null;
      prediction.configure();
      prediction.clear();
      interpolation.clear();
      arrivalToastUntil = 0;
      if (myPlayerId) {
        clientSeqRef.current = 0;
        previousViolationTickRef.current = 0;
        inputHandler.clear();
        setViolationAlert(null);
        localPlayerStateRef.current = null;
        previousPassengerIdRef.current = null;
        setDeliveries(0);
        setToast(myPlayerId !== config.myId ? 'Thành phố đã mở lại. Bắt đầu chuyến xe mới nhé!' : null);
        if (toastTimer.current) clearTimeout(toastTimer.current);
        toastTimer.current = setTimeout(() => setToast(null), 3500);
      }
      myPlayerId = config.myId;
      console.log('Received config from server, my player ID is:', myPlayerId);
    });

    const unsubscribeControl = network.registerControlCallback((message) => {
      if (message.kind === 'room') setRoom(message.data);
      if (message.kind === 'career') {
        setCareer(message.data);
        soundEngine.setHorn(message.data.equipped?.horn ?? 'horn-0');
      }
      if (message.kind === 'appearance') renderer.setAppearances(message.data);
      if (message.kind === 'notice') {
        setToast(message.data);
        if (toastTimer.current) clearTimeout(toastTimer.current);
        toastTimer.current = setTimeout(() => setToast(null), 3500);
      }
      if (message.kind === 'gameplay') {
        if (message.data.practiceCompleted) {
          setTutorialDone(true);
          writeStored('tutorial', 'done');
        }
        setGameplay(message.data);
        renderer.setGameplay(message.data);
        if (message.data.city) prediction.setCityLife(message.data.city);
        setSummary(message.data.summary);
        if (message.data.movement) prediction.setMovement(message.data.movement);
        setCityRanking(message.data.cityRanking);
      }
    });
    const unsubscribeCity = network.registerCityCallback((status) => {
      rushHourEndsAtTickRef.current = status.tick + status.rushHourTicksRemaining;
      setRushHourTicksRemaining(status.rushHourTicksRemaining);
      setDeliveries(status.deliveries);
      if (status.mode) setPlayMode(status.mode);
      pausedRef.current = !!status.paused;
      setCitySpeed(status.speed ?? MOTORBIKE_SPEED);
      prediction.configure(status.speed, status.paused, status.revision);
      setCityNotice(
        status.countdownSeconds != null
          ? `Bắt đầu lượt mới sau ${status.countdownSeconds}s`
          : status.paused
            ? 'Thành phố đang tạm dừng'
            : status.announcement || null,
      );
    });
    const unsubscribeSnapshot = network.registerSnapshotCallback((snapshot: WorldSnapshot, meta) => {
      prediction.setTick(snapshot.tick);
      renderer.setTick(snapshot.tick);
      inputHandler.setRain(prediction.raining);
      // 1. Calculate received package size
      setLastBytes(meta.bytes);
      setLastPacketKind(meta.kind);

      // 2. Track snapshot times for tick rate measurement
      const now = Date.now();
      snapshotTimesRef.current.push(now);
      if (snapshotTimesRef.current.length > 20) {
        snapshotTimesRef.current.shift();
      }

      // 3. Rush Hour state — play sting on transition
      const wasRushHour = previousRushHourRef.current;
      if (snapshot.rushHour && !wasRushHour) {
        soundEngine.playRushHourSting();
      }
      if (!snapshot.rushHour) {
        rushHourEndsAtTickRef.current = 0;
      }
      previousRushHourRef.current = snapshot.rushHour;
      setRushHour(snapshot.rushHour);

      setRushHourTicksRemaining(snapshot.rushHour ? Math.max(0, rushHourEndsAtTickRef.current - snapshot.tick) : 0);

      // 4. Detect new VIP passengers and announce
      for (const passenger of snapshot.passengers) {
        if (passenger.tier === EPassengerTier.VIP && !announcedVIPsRef.current.has(passenger.id)) {
          announcedVIPsRef.current.add(passenger.id);
          soundEngine.playVIPAnnounce();
          break; // Only one VIP announcement per tick
        }
      }

      // 5. Separate local player from other players
      let localStateFromServer: PlayerState | null = null;

      for (const p of snapshot.players) {
        if (p.id === myPlayerId) {
          localStateFromServer = p;
        }
      }

      // 6. Feed other players to interpolation buffer
      interpolation.addSnapshot(snapshot.players);

      // 7. Update passengers list
      passengersRef.current = snapshot.passengers;
      trafficLightsRef.current = snapshot.trafficLights;
      pedestriansRef.current = snapshot.pedestrians;
      setPassengers(snapshot.passengers);

      // 8. Perform server reconciliation on local player state
      if (localStateFromServer) {
        replaySource.current = { receivedAt: performance.now(), player: localStateFromServer };
        // Detect pickup / dropoff for sound effects
        const prevPassengerId = previousPassengerIdRef.current;
        const currPassengerId = localStateFromServer.passengerId;

        if (!prevPassengerId && currPassengerId) {
          soundEngine.playPickup();
          renderer.celebrate(localStateFromServer.x, localStateFromServer.y, 'pickup');
          // A nearby automatic pickup must not erase the completed trip's fare feedback.
          if (Date.now() >= arrivalToastUntil) {
            setToast('🙋 À, có khách rồi!');
            if (toastTimer.current) clearTimeout(toastTimer.current);
            toastTimer.current = setTimeout(() => setToast(null), 1800);
          }
        } else if (prevPassengerId && !currPassengerId) {
          arrivalToastUntil = Date.now() + 2400;
          soundEngine.playDropoff();
          renderer.celebrate(localStateFromServer.x, localStateFromServer.y, 'delivery');
          const earned = Math.max(0, localStateFromServer.score - (localPlayerStateRef.current?.score ?? 0));
          setToast(
            prevPassengerId.startsWith('pass-practice-')
              ? '✦ Tập lái hoàn thành! Thành phố đang đợi bạn.'
              : `✦ Chuyến tốt! +${earned.toLocaleString('vi-VN')}đ`,
          );

          setTutorialDone(true);
          writeStored('tutorial', 'done');
          if (toastTimer.current) clearTimeout(toastTimer.current);
          toastTimer.current = setTimeout(() => setToast(null), 2400);
        }
        previousPassengerIdRef.current = currPassengerId;

        // Update streak from snapshot
        setMyStreak(snapshot.streaks[myPlayerId] ?? 0);

        // Run prediction engine reconciliation
        const reconciled = prediction.reconcile(
          localStateFromServer.x,
          localStateFromServer.y,
          localStateFromServer.lastProcessedSeq,
        );

        const currX = localPlayerStateRef.current?.x ?? reconciled.x;
        const currY = localPlayerStateRef.current?.y ?? reconciled.y;
        const currAngle = localPlayerStateRef.current?.angle ?? localStateFromServer.angle;

        const errX = reconciled.x - currX;
        const errY = reconciled.y - currY;
        const errDist = Math.hypot(errX, errY);

        let newX = currX;
        let newY = currY;
        if (errDist > 60) {
          // Large desync or collision stun/teleport: snap immediately
          newX = reconciled.x;
          newY = reconciled.y;
        } else if (errDist > 0.5) {
          // Smooth blend towards reconciled position to eliminate micro-jitter
          newX = currX + errX * 0.35;
          newY = currY + errY * 0.35;
        }

        const updatedLocalState: PlayerState = {
          ...localStateFromServer,
          x: newX,
          y: newY,
          angle: currAngle,
        };

        if (
          updatedLocalState.lastViolation &&
          updatedLocalState.lastViolation.tick !== previousViolationTickRef.current
        ) {
          previousViolationTickRef.current = updatedLocalState.lastViolation.tick;
          rendererRef.current?.triggerShake(15);
          setViolationAlert(getViolationMessage(updatedLocalState.lastViolation));
          if (violationTimer.current) clearTimeout(violationTimer.current);
          violationTimer.current = setTimeout(() => setViolationAlert(null), 1600);
        }

        localPlayerStateRef.current = updatedLocalState;
        setLocalPlayer(updatedLocalState);
      }

      // Track all players for state listings
      setPlayers(snapshot.players);
    });

    // Connect WebSocket
    network.connect(
      serverUrl,
      username,
      () => {
        console.log('Connected to game server.');
      },
      (end) => {
        if (end?.result) {
          recordShift(end.result);
          if (end.result.summary) setSummary(end.result.summary);
          setShowSettings(false);
          setShowDriver(false);
          setShowTeam(false);
          setShowOperations(false);
          setDeliveries(end.result.deliveriesCount);
          setPlayMode(end.result.mode);
          setLocalPlayer((player) => (player ? { ...player, score: end.result!.score } : player));
          setShowResults(true);
          soundEngine.stopEngine();
          return;
        }
        console.log('Disconnected from game server.');
        soundEngine.stopEngine();
        onDisconnect(end?.message || 'Chưa kết nối được với thành phố. Thử lại sau một chút nhé!');
      },
      setConnectionState,
    );

    // Game loop requestAnimationFrame
    let animationFrameId = 0;
    let lastFrameTime = performance.now();
    let lastInputTime = lastFrameTime;

    const gameTick = (timestamp: number) => {
      const dt = Math.min((timestamp - lastFrameTime) / 1000, 0.05); // time in seconds
      lastFrameTime = timestamp;

      // 1. Capture inputs and update local client prediction
      const input = inputHandler.getInputVector(dt);

      if (
        localPlayerStateRef.current &&
        network.connected &&
        !pausedRef.current &&
        !document.hidden &&
        timestamp - lastInputTime >= 1000 / 60
      ) {
        const inputDt = Math.min((timestamp - lastInputTime) / 1000, 0.05);
        lastInputTime = timestamp;
        clientSeqRef.current++;

        // Save to pending buffer for later reconciliation
        prediction.addInput({
          seq: clientSeqRef.current,
          dx: input.dx,
          dy: input.dy,
          angle: input.angle,
          dt: inputDt,
          speed: prediction.speedMultiplier,
        });

        // Run local prediction movement immediately (gives instant local reaction at 60fps)
        const predictedPos = prediction.predict(localPlayerStateRef.current.x, localPlayerStateRef.current.y, {
          seq: clientSeqRef.current,
          dx: input.dx,
          dy: input.dy,
          angle: input.angle,
          dt: inputDt,
          speed: prediction.speedMultiplier,
        });

        localPlayerStateRef.current = {
          ...localPlayerStateRef.current,
          x: predictedPos.x,
          y: predictedPos.y,
          angle: predictedPos.angle,
        };

        // Send input payload to server
        network.sendInput(clientSeqRef.current, input.dx, input.dy, input.angle);

        // Engine hum — pitch scales with movement speed
        const isMoving = input.dx !== 0 || input.dy !== 0;
        soundEngine.ambient(districtAt(localPlayerStateRef.current).id, prediction.raining);
        soundEngine.engineHum(isMoving ? MOTORBIKE_SPEED : MOTORBIKE_SPEED * 0.15, MOTORBIKE_SPEED);

        // Sync React HUD state periodically
        if (clientSeqRef.current % 5 === 0) {
          setLocalPlayer({ ...localPlayerStateRef.current });
        }
      }

      // 2. Perform entity interpolation on other players
      const otherPlayersInterpolated = interpolation.getInterpolatedPlayers(myPlayerId);

      // 3. Draw scene
      if (rendererRef.current && localPlayerStateRef.current) {
        rendererRef.current.draw(
          localPlayerStateRef.current,
          otherPlayersInterpolated,
          passengersRef.current,
          trafficLightsRef.current,
          pedestriansRef.current,
          showDebugRef.current,
        );
      }

      // 4. Update telemetry metrics
      setRtt(network.rtt);

      // Measure ticks/sec
      if (snapshotTimesRef.current.length >= 2) {
        const times = snapshotTimesRef.current;
        const totalDuration = (times[times.length - 1] - times[0]) / 1000;
        const measuredTickRate = totalDuration > 0 ? (times.length - 1) / totalDuration : 0;
        setTickRate(measuredTickRate);
      }

      animationFrameId = requestAnimationFrame(gameTick);
    };

    animationFrameId = requestAnimationFrame(gameTick);

    // Cleanup on unmount
    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('keydown', handleHonk);
      cancelAnimationFrame(animationFrameId);
      unsubscribeConfig();
      unsubscribeSnapshot();
      unsubscribeCity();
      unsubscribeControl();
      if (toastTimer.current) clearTimeout(toastTimer.current);
      if (violationTimer.current) clearTimeout(violationTimer.current);
      network.disconnect();
      prediction.clear();
      interpolation.clear();
      arrivalToastUntil = 0;
      inputHandler.clear();
      soundEngine.stopEngine();
    };
  }, [username, serverUrl, onDisconnect, recordShift]);

  const handleSpawnBots = async () => {
    // Spawn server-side AI bots that navigate, pick up passengers, and compete with players
    const httpUrl = serverUrl.split('?')[0].replace('ws://', 'http://').replace('wss://', 'https://');
    try {
      const res = await fetch(`${httpUrl}/api/spawn-bots`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ count: 25 }),
      });
      const data = await res.json();
      console.log(`Spawned ${data.spawned} AI bots (total: ${data.totalBots})`);
    } catch (err) {
      console.error('Failed to spawn bots:', err);
    }
  };

  return (
    <div
      ref={containerRef}
      className='game-shell'
      data-handedness={preferences.handedness}
      style={
        {
          '--joystick-size': `${preferences.joystickSize}px`,
          '--joystick-offset': `${preferences.joystickOffset}px`,
          '--text-scale': preferences.textSize,
        } as React.CSSProperties
      }
    >
      {(playMode === 'sandbox' || cityNotice) && (
        <div className='city-control-notice' role='status'>
          {playMode === 'sandbox' && <strong>CHƠI THỬ · Không tính điểm sự nghiệp</strong>}
          {cityNotice && <span>{cityNotice}</span>}
        </div>
      )}
      {showTeam && room?.status === 'running' && (
        <TeamPlayPanel room={room} playerId={localPlayer?.id ?? ''} onClose={() => setShowTeam(false)} />
      )}
      {room && (
        <RoomPanel
          state={room}
          playerId={localPlayer?.id ?? ''}
          serverUrl={serverUrl}
          onLeave={() => {
            network.command('room-leave');
            network.disconnect();
            onDisconnect();
          }}
        />
      )}
      {showSettings && (
        <SettingsPanel preferences={preferences} onChange={setPreferences} onClose={() => setShowSettings(false)} />
      )}
      {!showResults && (
        <ShiftOperations
          open={showOperations && connectionState === 'connected'}
          sampleSource={replaySource}
          onClose={() => setShowOperations(false)}
          player={localPlayer}
          gameplay={gameplay}
          publicCity={!room}
          mode={room ? 'friends' : playMode}
          connected={connectionState === 'connected'}
          speed={citySpeed}
          visited={career?.summary.visited}
        />
      )}
      {showDriver && connectionState === 'connected' && (
        <DriverPanel
          waypoint={fieldWaypoint}
          onClearField={() => setFieldWaypoint(null)}
          sampleSource={replaySource}
          onFieldDrive={(site) => {
            setFieldWaypoint(site);
            setShowDriver(false);
          }}
          onOperations={() => {
            setShowDriver(false);
            setShowOperations(true);
          }}
          onCommand={careerCommand}
          career={career}
          summary={summary}
          ranking={cityRanking}
          serverUrl={roomApiBase(serverUrl)}
          score={localPlayer?.score ?? 0}
          deliveries={deliveries}
          onClose={() => setShowDriver(false)}
        />
      )}
      <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%' }} />

      {toast && (
        <div className='trip-toast' role='status'>
          {toast}
        </div>
      )}
      <footer className='game-dock glass-panel'>
        <div className='keyboard-hints' aria-label='Hướng dẫn lái xe'>
          <span>
            <kbd>
              {(['up', 'left', 'down', 'right'] as const).map((key) => keyLabel(preferences.bindings[key])).join('')}
            </kbd>
            <span className='arrow-keys'>
              {' '}
              / <kbd>↑ ← ↓ →</kbd>
            </span>{' '}
            Lái xe
          </span>
          <span>
            <kbd>{keyLabel(preferences.bindings.horn)}</kbd> Bấm còi
          </span>
          <span className='delivery-hint'>🏁 Theo dấu đỏ để trả khách</span>
        </div>
        <nav className='game-toolbar' aria-label='Điều khiển trò chơi'>
          {!room && (
            <RoomLauncher
              serverUrl={serverUrl}
              username={username}
              onJoin={(url, name) => {
                network.disconnect();
                onRoomJoin?.(url, name);
              }}
            />
          )}
          {room?.status === 'running' && (
            <button onClick={() => setShowTeam(true)} aria-label='Đồng đội và biểu cảm'>
              🤝 Đồng đội
            </button>
          )}
          <button onClick={() => soundEngine.honk()} aria-label='Bấm còi'>
            📯
          </button>
          <button onClick={() => setShowDriver(true)} aria-label='Hồ sơ'>
            🛵 Hồ sơ
          </button>
          <button aria-label='Tùy chỉnh' onClick={() => setShowSettings(true)}>
            ⚙ Tùy chỉnh
          </button>
          <button
            className='end-ride-button'
            onClick={() => {
              if (localPlayer) recordShift();
              network.disconnect();
              soundEngine.stopEngine();
              inputHandler.clear();
              setShowResults(true);
            }}
          >
            Kết thúc
          </button>
        </nav>
      </footer>
      {connectionState !== 'connected' && !showResults && (
        <ConnectionDialog state={connectionState} onLeave={() => onDisconnect()} />
      )}
      {showResults && (
        <div className='results-cover'>
          <section ref={resultsRef} className='results-card' role='dialog' aria-modal='true' aria-label='Kết quả ca xe'>
            <span style={{ fontSize: 44 }}>✦</span>
            <h2>{playMode === 'sandbox' ? 'Kết quả chơi thử' : 'Một chuyến thật vui!'}</h2>
            {playMode === 'sandbox' && <p>Điểm lượt này không cộng vào sự nghiệp.</p>}
            <strong>{(localPlayer?.score ?? 0).toLocaleString('vi-VN')}đ</strong>
            <p>
              {deliveries} chuyến hoàn thành · Combo hiện tại {myStreak}
              <br />
              Thành phố vẫn còn nhiều điều để khám phá.
            </p>
            {summary && (
              <dl className='shift-breakdown'>
                <dt>Tiền chuyến</dt>
                <dd>{summary.baseFares.toLocaleString('vi-VN')}đ</dd>
                <dt>Tiền thưởng</dt>
                <dd>{summary.bonuses.toLocaleString('vi-VN')}đ</dd>
                <dt>Tiền boa</dt>
                <dd>{summary.tips.toLocaleString('vi-VN')}đ</dd>
                <dt>Vi phạm</dt>
                <dd>{Object.values(summary.violations ?? {}).reduce((sum, n) => sum + n, 0)}</dd>
                <dt>Tiền phạt</dt>
                <dd>{summary.fines.toLocaleString('vi-VN')}đ</dd>
                <dt>Quãng đường</dt>
                <dd>{Math.round(summary.distance)}m</dd>
                <dt>Chuyến an toàn</dt>
                <dd>{summary.cleanTrips}</dd>
              </dl>
            )}
            {finishedShift && <ShiftResult record={finishedShift} />}
            <button
              className='toon-button'
              onClick={() => {
                const text = formatShiftShare(
                  {
                    score: localPlayer?.score ?? 0,
                    deliveries,
                    cleanTrips: summary?.cleanTrips,
                    sandbox: playMode === 'sandbox',
                  },
                  location.origin,
                );
                const share =
                  typeof navigator.share === 'function'
                    ? navigator.share({ text })
                    : Promise.reject(new Error('no share'));
                void share
                  .then(() => setShareStatus('Đã chia sẻ kết quả.'))
                  .catch((error: unknown) => {
                    if (error instanceof DOMException && error.name === 'AbortError') return;
                    return navigator.clipboard
                      .writeText(text)
                      .then(() => setShareStatus('Đã sao chép kết quả.'))
                      .catch(() => setShareStatus('Không chia sẻ được. Hãy chụp màn hình nhé.'));
                  });
              }}
            >
              Chia sẻ kết quả
            </button>
            <p role='status' className='share-status'>
              {shareStatus}
            </p>
            <button className='toon-button' onClick={() => onDisconnect()}>
              Chơi tiếp ↗
            </button>
          </section>
        </div>
      )}
      {/* Collision Alert Banner */}
      {violationAlert && (
        <div
          style={{
            position: 'absolute',
            top: '25%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            backgroundColor: 'rgba(239, 68, 68, 0.95)',
            border: '2.5px solid #ffffff',
            borderRadius: '12px',
            padding: '14px 28px',
            color: '#ffffff',
            fontFamily: "'Be Vietnam Pro', sans-serif",
            fontWeight: 900,
            fontSize: '24px',
            boxShadow: '0 0 25px rgba(239, 68, 68, 0.7)',
            pointerEvents: 'none',
            zIndex: 999,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            animation: preferences.reducedMotion ? 'none' : 'bounceIn 0.2s ease-out',
          }}
        >
          {violationAlert}
        </div>
      )}

      {/* Embedded Animation Styles */}
      <style>{`
        @keyframes bounceIn {
          0% { transform: translate(-50%, -50%) scale(0.3); opacity: 0; }
          50% { transform: translate(-50%, -50%) scale(1.1); }
          70% { transform: translate(-50%, -50%) scale(0.9); }
          100% { transform: translate(-50%, -50%) scale(1); opacity: 1; }
        }
      `}</style>

      {/* HUD Layer */}
      <HUD
        fieldWaypoint={fieldWaypoint}
        clearField={() => setFieldWaypoint(null)}
        room={room}
        preferences={preferences}
        localPlayer={localPlayer}
        players={players}
        passengers={passengers}
        rushHour={rushHour}
        rushHourTicksRemaining={rushHourTicksRemaining}
        myStreak={myStreak}
        deliveries={deliveries}
        tutorialDone={tutorialDone}
        gameplay={gameplay}
        cityLabel={cityLabel}
      />

      {/* Debug Telemetry Panel */}
      {import.meta.env.DEV && (
        <DebugOverlay
          rtt={rtt}
          tickRate={tickRate}
          lastSnapshotBytes={lastBytes}
          lastPacketKind={lastPacketKind}
          players={players}
          passengers={passengers}
          showDebug={showDebug}
          onToggleDebug={setShowDebug}
          onSpawnBots={handleSpawnBots}
          serverUrl={roomApiBase(serverUrl)}
        />
      )}
    </div>
  );
};

function keyLabel(key: string): string {
  return (
    ({ arrowup: '↑', arrowdown: '↓', arrowleft: '←', arrowright: '→' } as Record<string, string>)[key] ??
    key.toUpperCase()
  );
}

function getViolationMessage(violation: NonNullable<PlayerState['lastViolation']>): string {
  switch (violation.type) {
    case 'red-light':
      return '🚦 VƯỢT ĐÈN ĐỎ! PHẠT -2.000đ';
    case 'pedestrian':
      return `🚶 Chú ý người đi bộ! -${violation.amount.toLocaleString('vi-VN')}đ`;
    case 'driver-collision':
      return '💥 VA CHẠM! PHẠT -1.000đ';
    default:
      return '⚠️ VI PHẠM!';
  }
}
