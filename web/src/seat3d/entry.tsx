import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import SeatPicker3D, { normalizeDecks, type SeatSelectionInfo } from '../components/SeatPicker3D';

export interface MountOptions {
  info: SeatSelectionInfo;
  selected?: number[];
  maxSeats?: number;
  continueDisabled?: boolean;
  continueLabel?: string;
  onSelectionChange?: (seats: number[]) => void;
  onContinue?: () => void;
  onLimitReached?: () => void;
}

export interface MountController {
  update: (next: Partial<MountOptions> & { info?: SeatSelectionInfo }) => void;
  getSelected: () => number[];
  setSelected: (seats: number[]) => void;
  destroy: () => void;
}

interface Store {
  opts: MountOptions;
  selected: number[];
}

function availableOnly(info: SeatSelectionInfo, seats: number[]): number[] {
  const decks = normalizeDecks(info.layout, info.capacity);
  const occupied = new Set((info.occupied || []).map(Number));
  const blocked = new Set((info.layout?.disabled || []).map(Number));
  return seats.filter((n) =>
    decks.some((d) => n >= d.startNumber && n < d.startNumber + d.seatCount) && !occupied.has(n) && !blocked.has(n),
  );
}

function Host({ initial, apiRef }: { initial: MountOptions; apiRef: { current: MountController | null } }) {
  const [store, setStore] = useState<Store>(() => ({
    opts: initial,
    selected: availableOnly(initial.info, initial.selected || []),
  }));
  const storeRef = useRef(store);
  storeRef.current = store;

  useEffect(() => {
    apiRef.current = {
      update(next) {
        const prev = storeRef.current;
        const opts = { ...prev.opts, ...next };
        let selected = prev.selected;
        let removed = false;
        if (next.info) {
          const filtered = availableOnly(opts.info, selected);
          removed = filtered.length !== selected.length;
          selected = filtered;
        }
        setStore({ opts, selected });
        if (removed) opts.onSelectionChange?.([...selected]);
      },
      getSelected() {
        return [...storeRef.current.selected];
      },
      setSelected(seats) {
        const prev = storeRef.current;
        const selected = availableOnly(prev.opts.info, seats);
        setStore({ ...prev, selected });
        prev.opts.onSelectionChange?.([...selected]);
      },
      destroy() {
        apiRef.current = null;
      },
    };
    return () => {
      apiRef.current = null;
    };
  }, [apiRef]);

  function handleChange(seats: number[]) {
    const prev = storeRef.current;
    const selected = availableOnly(prev.opts.info, seats);
    setStore({ ...prev, selected });
    prev.opts.onSelectionChange?.([...selected]);
  }

  return (
    <SeatPicker3D
      info={store.opts.info}
      selected={store.selected}
      onChange={handleChange}
      maxSeats={store.opts.maxSeats ?? 6}
      continueDisabled={Boolean(store.opts.continueDisabled)}
      continueLabel={store.opts.continueLabel || 'Continuar'}
      onContinue={store.opts.onContinue}
      onLimitReached={store.opts.onLimitReached}
    />
  );
}

/**
 * Mount the 3D seat picker inside a plain DOM container (public website).
 * The ERP imports SeatPicker3D directly as a React component.
 */
export function mount(container: HTMLElement, initial: MountOptions): MountController {
  const root = createRoot(container);
  const apiRef: { current: MountController | null } = { current: null };
  root.render(<Host initial={initial} apiRef={apiRef} />);

  const proxy: MountController = {
    update(next) {
      apiRef.current?.update(next);
    },
    getSelected() {
      return apiRef.current?.getSelected() ?? [];
    },
    setSelected(seats) {
      apiRef.current?.setSelected(seats);
    },
    destroy() {
      apiRef.current?.destroy();
      root.unmount();
    },
  };
  return proxy;
}

export { normalizeDecks };
