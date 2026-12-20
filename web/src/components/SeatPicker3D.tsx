import { Component, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { SEAT3D_LOGO_URI } from './seat3dLogo';
import './SeatPicker3D.css';

/* ------------------------------------------------------------------ */
/* Types shared with the public site, the ERP and the API              */
/* ------------------------------------------------------------------ */

export interface SeatDeck {
  name: string;
  rows: number;
  cols: number;
  aisleAfter: number;
  rear: number;
  startNumber: number;
  seatCount: number;
}

export interface SeatLayoutInfo {
  rows?: number;
  cols?: number;
  disabled?: number[];
  decks?: SeatDeck[];
}

export interface SeatSelectionInfo {
  capacity: number;
  layout: SeatLayoutInfo;
  occupied?: number[];
  fare?: number;
  plate?: string | null;
  brand?: string | null;
  model?: string | null;
  type?: string | null;
}

export interface SeatPickerProps {
  info: SeatSelectionInfo;
  selected: number[];
  onChange: (seats: number[]) => void;
  maxSeats?: number;
  onLimitReached?: () => void;
  onContinue?: () => void;
  continueLabel?: string;
  continueDisabled?: boolean;
  onDeckChange?: (deck: SeatDeck, index: number) => void;
}

/* ------------------------------------------------------------------ */
/* Seat program: turns the layout stored in the ERP into decks & seats */
/* ------------------------------------------------------------------ */

export function normalizeDecks(layout: SeatLayoutInfo | undefined | null, capacity: number): SeatDeck[] {
  const cap = Math.max(0, Math.floor(Number(capacity) || 0));
  const raw = layout?.decks;
  if (Array.isArray(raw) && raw.length > 0) {
    let next = 1;
    const decks: SeatDeck[] = [];
    let ok = true;
    for (let i = 0; i < raw.length; i++) {
      const d: any = raw[i] ?? {};
      const cols = Math.floor(Number(d.cols) || 0);
      const rows = Math.floor(Number(d.rows) || 0);
      const rear = Math.max(0, Math.floor(Number(d.rear) || 0));
      if (rows < 1 || cols < 1) { ok = false; break; }
      const seatCount = rows * cols + rear;
      const aisleAfter = Number.isInteger(d.aisleAfter) && d.aisleAfter >= 0 && d.aisleAfter < cols ? d.aisleAfter : Math.floor(cols / 2);
      decks.push({
        name: typeof d.name === 'string' && d.name.trim() ? d.name : `Piso ${i + 1}`,
        rows, cols, aisleAfter, rear,
        startNumber: typeof d.startNumber === 'number' && d.startNumber > 0 ? d.startNumber : next,
        seatCount: typeof d.seatCount === 'number' && d.seatCount > 0 ? d.seatCount : seatCount,
      });
      next += seatCount;
    }
    if (ok && decks.length && next - 1 === cap) return decks;
  }
  const cols = Math.max(1, Math.min(6, Math.floor(Number(layout?.cols) || 4)));
  return [{
    name: 'Piso unico',
    rows: Math.max(1, Math.ceil(cap / cols)),
    cols,
    aisleAfter: Math.floor(cols / 2),
    rear: 0,
    startNumber: 1,
    seatCount: cap,
  }];
}

function seatNumberAt(deck: SeatDeck, row: number, col: number): number | null {
  const num = deck.startNumber + row * deck.cols + col;
  return num < deck.startNumber + deck.seatCount ? num : null;
}

function rearSeatNumber(deck: SeatDeck, index: number): number | null {
  const num = deck.startNumber + deck.rows * deck.cols + index;
  return index < deck.rear && num < deck.startNumber + deck.seatCount ? num : null;
}

function deckSeats(deck: SeatDeck): number[] {
  const list: number[] = [];
  for (let n = deck.startNumber; n < deck.startNumber + deck.seatCount; n++) list.push(n);
  return list;
}

/* ------------------------------------------------------------------ */
/* 3D logo texture and bus model (Cruz de Mayo livery, 1 or 2 decks)   */
/* ------------------------------------------------------------------ */

function useLogoTexture(): THREE.Texture | null {
  const [tex, setTex] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    let alive = true;
    const loader = new THREE.TextureLoader();
    const t = loader.load(SEAT3D_LOGO_URI, (loaded) => {
      loaded.colorSpace = THREE.SRGBColorSpace;
      loaded.anisotropy = 8;
      if (alive) setTex(loaded);
    });
    return () => { alive = false; t.dispose(); };
  }, []);
  return tex;
}

function LogoPlano({ position, rotation, escala }: { position: [number, number, number]; rotation?: [number, number, number]; escala?: number }) {
  const tex = useLogoTexture();
  const s = escala || 1;
  return (
    <mesh position={position} rotation={rotation || [0, 0, 0]}>
      <planeGeometry args={[5.78 * s, 1.0 * s]} />
      <meshStandardMaterial map={tex || undefined} transparent depthWrite={false} roughness={0.3} metalness={0.35} />
    </mesh>
  );
}

function Wheels() {
  const positions: [number, number][] = [[-1.35, -4.3], [1.35, -4.3], [-1.35, 4.1], [1.35, 4.1]];
  return (
    <>
      {positions.map(([x, z], i) => (
        <group key={'w' + i} position={[x, 0.45, z]} rotation={[0, 0, Math.PI / 2]}>
          <mesh>
            <cylinderGeometry args={[0.45, 0.45, 0.3, 28]} />
            <meshStandardMaterial color="#111827" roughness={0.9} />
          </mesh>
          <mesh position={[0, x > 0 ? 0.16 : -0.16, 0]}>
            <cylinderGeometry args={[0.22, 0.22, 0.05, 20]} />
            <meshStandardMaterial color="#94a3b8" metalness={0.8} roughness={0.2} />
          </mesh>
        </group>
      ))}
    </>
  );
}

function BusModel({ twoDecks }: { twoDecks: boolean }) {
  const color = '#1d4ed8';
  const top = twoDecks ? 1.8 : 0;
  return (
    <group position={[0, 0, 0]}>
      {/* Piso inferior */}
      <mesh position={[0, 1.0, 0]}>
        <boxGeometry args={[2.6, 1.9, 12]} />
        <meshStandardMaterial color={color} roughness={0.3} metalness={0.15} />
      </mesh>
      {/* Faldon inferior */}
      <mesh position={[0, 0.35, 0]}>
        <boxGeometry args={[2.7, 0.5, 12]} />
        <meshStandardMaterial color="#0f172a" roughness={0.7} />
      </mesh>
      {twoDecks && (
        <>
          {/* Piso superior blanco */}
          <mesh position={[0, 2.85, 0]}>
            <boxGeometry args={[2.6, 1.8, 12]} />
            <meshStandardMaterial color="#f8fafc" roughness={0.3} metalness={0.1} />
          </mesh>
          {/* Franja azul entre pisos */}
          <mesh position={[0, 2.05, 0]}>
            <boxGeometry args={[2.64, 0.28, 12]} />
            <meshStandardMaterial color={color} roughness={0.3} />
          </mesh>
          {/* Techo */}
          <mesh position={[0, 3.8, 0]}>
            <boxGeometry args={[2.6, 0.12, 12]} />
            <meshStandardMaterial color="#cbd5e1" roughness={0.5} />
          </mesh>
          {/* Ventanas piso superior */}
          {[-1.32, 1.32].map((x, i) => (
            <mesh key={'wu' + i} position={[x, 3.15, 0]}>
              <boxGeometry args={[0.06, 0.7, 10.4]} />
              <meshStandardMaterial color="#0b1c33" metalness={0.7} roughness={0.08} />
            </mesh>
          ))}
          {/* Parabrisas superior */}
          <mesh position={[0, 3.0, 6.05]}>
            <boxGeometry args={[2.3, 1.3, 0.06]} />
            <meshStandardMaterial color="#0b1c33" metalness={0.7} roughness={0.08} />
          </mesh>
        </>
      )}
      {!twoDecks && (
        <>
          {/* Techo de un piso */}
          <mesh position={[0, 2.05 + top, 0]}>
            <boxGeometry args={[2.6, 0.12, 12]} />
            <meshStandardMaterial color="#e2e8f0" roughness={0.5} />
          </mesh>
        </>
      )}
      {/* Paneles de marca laterales */}
      <LogoPanels twoDecks={twoDecks} />
      {/* Ventanas piso inferior */}
      {[-1.32, 1.32].map((x, i) => (
        <mesh key={'wl' + i} position={[x, 1.35, 0]}>
          <boxGeometry args={[0.06, 0.65, 10.4]} />
          <meshStandardMaterial color="#0b1c33" metalness={0.7} roughness={0.08} />
        </mesh>
      ))}
      {/* Parabrisas inferior */}
      <mesh position={[0, 1.35, 6.05]}>
        <boxGeometry args={[2.3, 0.9, 0.06]} />
        <meshStandardMaterial color="#0b1c33" metalness={0.7} roughness={0.08} />
      </mesh>
      {/* Puerta */}
      <mesh position={[1.32, 1.05, 4.6]}>
        <boxGeometry args={[0.05, 1.35, 1.0]} />
        <meshStandardMaterial color="#0b1c33" metalness={0.4} roughness={0.2} />
      </mesh>
      {/* Espejos */}
      {[-1, 1].map((s, i) => (
        <mesh key={'m' + i} position={[s * 1.55, twoDecks ? 3.1 : 1.75, 5.7]}>
          <boxGeometry args={[0.35, 0.12, 0.12]} />
          <meshStandardMaterial color="#334155" />
        </mesh>
      ))}
      <Wheels />
      {/* Faros */}
      {[-0.85, 0.85].map((x, i) => (
        <mesh key={'f' + i} position={[x, 0.75, 6.03]}>
          <boxGeometry args={[0.4, 0.18, 0.06]} />
          <meshStandardMaterial color="#fef9c3" emissive="#fde047" emissiveIntensity={0.6} />
        </mesh>
      ))}
    </group>
  );
}

function LogoPanels({ twoDecks }: { twoDecks: boolean }) {
  const panelY = twoDecks ? 1.35 : 1.3;
  return (
    <>
      {[1, -1].map((s, i) => (
        <mesh key={'brandp' + i} position={[s * 1.33, panelY, 0]}>
          <boxGeometry args={[0.04, 1.2, 4.6]} />
          <meshStandardMaterial color="#0b1c33" roughness={0.25} metalness={0.4} />
        </mesh>
      ))}
      <LogoPlano position={[1.38, panelY, 0]} rotation={[0, Math.PI / 2, 0]} escala={0.76} />
      <LogoPlano position={[-1.38, panelY, 0]} rotation={[0, -Math.PI / 2, 0]} escala={0.76} />
      <LogoPlano position={[0, twoDecks ? 2.08 : 1.95, 6.11]} escala={twoDecks ? 0.38 : 0.34} />
    </>
  );
}

class CanvasErrorBoundary extends Component<{ children: ReactNode; fallback: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function supportsWebGL(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    return Boolean(window.WebGLRenderingContext && (canvas.getContext('webgl2') || canvas.getContext('webgl')));
  } catch {
    return false;
  }
}

function BusStage({ twoDecks, label }: { twoDecks: boolean; label: string }) {
  const [webgl] = useState(supportsWebGL);
  const reduced = useMemo(() => {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
  }, []);
  const fallback = (
    <div className="s3d-stage-fallback" role="img" aria-label={`Bus Cruz de Mayo ${label}`}>
      <span className="s3d-stage-emoji" aria-hidden="true">🚌</span>
      <strong>Vista 3D no disponible en este navegador</strong>
      <small>El mapa de asientos por piso sigue disponible.</small>
    </div>
  );
  if (!webgl) return fallback;
  return (
    <CanvasErrorBoundary fallback={fallback}>
      <Canvas camera={{ position: [9, twoDecks ? 5.5 : 4.2, 11], fov: 45 }} dpr={[1, 1.5]} gl={{ antialias: true, preserveDrawingBuffer: false }}>
        <color attach="background" args={['#0d2238']} />
        <ambientLight intensity={0.8} />
        <directionalLight position={[8, 12, 6]} intensity={1.15} />
        <directionalLight position={[-7, 6, -8]} intensity={0.35} />
        <Suspense fallback={null}>
          <BusModel twoDecks={twoDecks} />
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.001, 0]}>
            <planeGeometry args={[40, 40]} />
            <meshStandardMaterial color="#16324b" />
          </mesh>
        </Suspense>
        <OrbitControls
          target={[0, twoDecks ? 2 : 1.3, 0]}
          maxPolarAngle={Math.PI / 2.05}
          minDistance={7}
          maxDistance={22}
          enablePan={false}
          autoRotate={!reduced}
          autoRotateSpeed={0.55}
        />
      </Canvas>
    </CanvasErrorBoundary>
  );
}

/* ------------------------------------------------------------------ */
/* Seat picker: 3D bus + decks + 2D map + summary                      */
/* ------------------------------------------------------------------ */

const money = (n: number) => `S/ ${Number(n || 0).toFixed(2)}`;

export default function SeatPicker3D({
  info,
  selected,
  onChange,
  maxSeats = 6,
  onLimitReached,
  onContinue,
  continueLabel = 'Continuar',
  continueDisabled = false,
  onDeckChange,
}: SeatPickerProps) {
  const decks = useMemo(() => normalizeDecks(info.layout, info.capacity), [info.layout, info.capacity]);
  const [deckIndex, setDeckIndex] = useState(0);
  const activeIndex = Math.min(Math.max(0, deckIndex), decks.length - 1);
  const deck = decks[activeIndex] ?? decks[0];

  useEffect(() => {
    if (onDeckChange && deck) onDeckChange(deck, activeIndex);
  }, [deck, activeIndex, onDeckChange]);

  const occupied = useMemo(() => new Set((info.occupied || []).map(Number)), [info.occupied]);
  const blocked = useMemo(() => new Set((info.layout?.disabled || []).map(Number)), [info.layout]);
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const fare = Number(info.fare || 0);
  const totalSeats = decks.reduce((a, d) => a + d.seatCount, 0);
  const free = useMemo(() => {
    let n = 0;
    for (const d of decks) {
      for (const s of deckSeats(d)) if (!occupied.has(s) && !blocked.has(s)) n++;
    }
    return n;
  }, [decks, occupied, blocked]);

  // Drop selected seats that are no longer available (occupied, blocked or removed).
  const validKey = selected.filter((n) => !occupied.has(n) && !blocked.has(n)).join(',');
  const lastKey = useRef(validKey);
  useEffect(() => {
    if (lastKey.current !== validKey) {
      lastKey.current = validKey;
      if (validKey !== selected.join(',')) onChange(selected.filter((n) => !occupied.has(n) && !blocked.has(n)));
    }
  }, [validKey, selected, occupied, blocked, onChange]);

  function toggle(num: number) {
    if (occupied.has(num) || blocked.has(num)) return;
    if (selectedSet.has(num)) {
      onChange(selected.filter((n) => n !== num));
      return;
    }
    if (selected.length >= maxSeats) {
      onLimitReached?.();
      return;
    }
    onChange([...selected, num].sort((a, b) => a - b));
  }

  function SeatButton({ num }: { num: number }) {
    const isOcc = occupied.has(num);
    const isBlocked = blocked.has(num);
    const isSel = selectedSet.has(num);
    const state = isOcc ? 'ocupado' : isBlocked ? 'bloqueado' : isSel ? 'seleccionado' : 'disponible';
    return (
      <button
        type="button"
        className={`s3d-seat${isSel ? ' is-selected' : ''}${isOcc ? ' is-taken' : ''}${isBlocked ? ' is-blocked' : ''}`}
        disabled={isOcc || isBlocked}
        aria-pressed={isSel}
        aria-label={`Asiento ${num} ${state}`}
        title={`Asiento ${num} · ${state}`}
        onClick={() => toggle(num)}
      >
        {num}
      </button>
    );
  }

  function renderRow(row: number, key: string) {
    const left: ReactNode[] = [];
    const right: ReactNode[] = [];
    for (let c = 0; c < deck.cols; c++) {
      const num = seatNumberAt(deck, row, c);
      if (num === null) continue;
      const cell = <SeatButton key={num} num={num} />;
      if (c < deck.aisleAfter) left.push(cell);
      else right.push(cell);
    }
    return (
      <div className="s3d-row" key={key}>
        <div className="s3d-side">{left}</div>
        <div className="s3d-aisle" aria-hidden="true" />
        <div className="s3d-side">{right}</div>
      </div>
    );
  }

  const rows: ReactNode[] = [];
  for (let r = 0; r < deck.rows; r++) rows.push(renderRow(r, `r${r}`));
  if (deck.rear > 0) {
    const rearSeats: ReactNode[] = [];
    for (let k = 0; k < deck.rear; k++) {
      const num = rearSeatNumber(deck, k);
      if (num !== null) rearSeats.push(<SeatButton key={num} num={num} />);
    }
    rows.push(
      <div className="s3d-row s3d-row-rear" key="rear">
        <div className="s3d-side s3d-side-rear">{rearSeats}</div>
      </div>,
    );
  }

  const deckFree = deckSeats(deck).filter((n) => !occupied.has(n) && !blocked.has(n)).length;
  const twoDecks = decks.length > 1;
  const vehicleLabel = [info.brand, info.model].filter(Boolean).join(' ') || (twoDecks ? 'Bus de 2 pisos' : 'Bus de 1 piso');
  const detail = selected.length ? [...selected].sort((a, b) => a - b).join(', ') : 'Ninguno';

  return (
    <div className="s3d" data-no-i18n="" data-selected={selected.join(',')}>
      <div className="s3d-stage">
        <BusStage twoDecks={twoDecks} label={`${info.plate || ''} · ${totalSeats} asientos`} />
        <div className="s3d-stage-top">
          {info.plate && <span className="s3d-plate">{info.plate}</span>}
          <span className="s3d-vehicle">{vehicleLabel} · {twoDecks ? '2 pisos' : '1 piso'} · {totalSeats} asientos</span>
        </div>
        <div className="s3d-stage-hint" aria-hidden="true">🖱 Arrastra para girar la vista 3D</div>
      </div>

      <div className="s3d-bar">
        <div className="s3d-decks" role="tablist" aria-label="Pisos del bus">
          {decks.map((d, i) => (
            <button
              key={`${d.name}-${i}`}
              type="button"
              role="tab"
              aria-selected={i === activeIndex}
              className={`s3d-deck-tab${i === activeIndex ? ' is-active' : ''}`}
              onClick={() => setDeckIndex(i)}
            >
              <b>{d.name}</b>
              <small>{d.seatCount} asientos</small>
            </button>
          ))}
        </div>
        <div className="s3d-legend" aria-label="Leyenda">
          <span><i className="lg-free" />Disponible</span>
          <span><i className="lg-selected" />Seleccionado</span>
          <span><i className="lg-taken" />Ocupado</span>
          <span><i className="lg-blocked" />Bloqueado</span>
        </div>
      </div>

      <div className="s3d-main">
        <div className="s3d-cabin" role="tabpanel" aria-label={`${deck.name} - mapa de asientos`}>
          <div className="s3d-cabin-front">
            <span>FRENTE DEL BUS</span>
            <span className="s3d-driver" aria-hidden="true">◉</span>
            <span>{deckFree} libres en {deck.name}</span>
          </div>
          <div className="s3d-map" style={{ ['--s3d-cols' as any]: deck.cols }}>
            {rows}
          </div>
          <div className="s3d-cabin-back">SALIDA · {deck.name.toUpperCase()}</div>
        </div>

        <div className="s3d-summary">
          <div className="s3d-stat"><span>Asientos elegidos</span><b className="s3d-count">{selected.length}</b></div>
          <div className="s3d-stat"><span>Disponibles en este tramo</span><b>{free}</b></div>
          <div className="s3d-stat"><span>Tu selección</span><b className="s3d-detail">{detail}</b></div>
          <div className="s3d-stat"><span>Pasajeros</span><b>{selected.length} / {maxSeats}</b></div>
          <div className="s3d-total"><span>Total</span><b>{money(fare * selected.length)}</b></div>
          {onContinue && (
            <button
              type="button"
              className="s3d-continue"
              disabled={selected.length === 0 || continueDisabled}
              onClick={onContinue}
            >
              {continueLabel} <span aria-hidden="true">↗</span>
            </button>
          )}
          <p className="s3d-note">Los asientos ocupados y bloqueados se actualizan en tiempo real desde la base del ERP.</p>
        </div>
      </div>
    </div>
  );
}
