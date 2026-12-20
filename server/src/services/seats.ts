import { prisma } from '../db.js';
import { HttpError } from '../errors.js';

/** Ticket statuses that occupy a seat: paid tickets and pending web reservations. */
export const SEAT_BLOCKING_STATUSES = ['CONFIRMADO', 'RESERVADO'];

export interface DeckLayout {
  name: string;
  rows: number;
  cols: number;
  /** Seats on the left side of the aisle (e.g. 4 cols -> 2+2, 3 cols -> 2+1). */
  aisleAfter: number;
  /** Extra seats in the rear row of the deck. */
  rear: number;
  /** First seat number of this deck. */
  startNumber: number;
  /** Quantity of seats on this deck. */
  seatCount: number;
}

export interface SeatLayout {
  rows: number;
  cols: number;
  disabled: number[];
  decks: DeckLayout[];
}

interface DeckDef {
  name?: string;
  rows?: number;
  cols?: number;
  rear?: number;
  aisleAfter?: number;
}

function toInt(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : 0;
}

function clampAisle(cols: number, aisleAfter?: unknown): number {
  const fallback = cols >= 2 ? Math.floor(cols / 2) : 0;
  if (aisleAfter === undefined || aisleAfter === null) return fallback;
  const n = toInt(aisleAfter);
  if (n < 0 || n >= cols) return fallback;
  return n;
}

function singleDeck(capacity: number, cols = 4, name = 'Piso unico'): DeckLayout[] {
  const c = cols >= 1 && cols <= 6 ? cols : 4;
  const rows = Math.max(1, Math.ceil(capacity / c));
  return [
    {
      name,
      rows,
      cols: c,
      aisleAfter: clampAisle(c),
      rear: 0,
      startNumber: 1,
      seatCount: capacity,
    },
  ];
}

function builtDecks(rawDecks: DeckDef[], capacity: number): DeckLayout[] {
  let next = 1;
  const decks: DeckLayout[] = [];
  for (let i = 0; i < rawDecks.length; i++) {
    const d = rawDecks[i] ?? {};
    const cols = toInt(d.cols);
    const rows = toInt(d.rows);
    const rear = Math.max(0, toInt(d.rear));
    if (rows < 1 || cols < 1) return [];
    const seatCount = rows * cols + rear;
    decks.push({
      name: typeof d.name === 'string' && d.name.trim() ? d.name.trim().slice(0, 30) : `Piso ${i + 1}`,
      rows,
      cols,
      aisleAfter: clampAisle(cols, d.aisleAfter),
      rear,
      startNumber: next,
      seatCount,
    });
    next += seatCount;
  }
  return next - 1 === capacity ? decks : [];
}

/** Parse the stored seat layout (JSON text) into the canonical multi-deck layout. */
export function parseLayout(raw: string | null | undefined, capacity: number): SeatLayout {
  const fallback: SeatLayout = { rows: Math.ceil(capacity / 4), cols: 4, disabled: [], decks: singleDeck(capacity) };
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return { ...fallback, disabled: parsed.map(Number).filter((n: number) => Number.isFinite(n)) };
    }
    if (parsed && typeof parsed === 'object') {
      const disabled = Array.isArray(parsed.disabled) ? parsed.disabled.map(Number).filter((n: number) => Number.isFinite(n)) : [];
      if (Array.isArray(parsed.decks) && parsed.decks.length > 0) {
        const decks = builtDecks(parsed.decks, capacity);
        if (decks.length) {
          const first = decks[0];
          return {
            rows: first.rows,
            cols: first.cols,
            disabled,
            decks,
          };
        }
        // Stored decks do not match the vehicle capacity: fall back to a safe single-deck grid.
        return { ...fallback, disabled };
      }
      const cols = toInt(parsed.cols) || 4;
      const safeCols = cols >= 1 && cols <= 6 ? cols : 4;
      return {
        rows: Math.max(1, Math.ceil(capacity / safeCols)),
        cols: safeCols,
        disabled,
        decks: singleDeck(capacity, safeCols),
      };
    }
  } catch {
    // fall through to default
  }
  return fallback;
}

/**
 * Validate a seat layout JSON against the vehicle capacity.
 * Returns a human readable error or null when the layout is valid.
 * Supported formats:
 *  - `[1,2]` (disabled seat numbers, legacy)
 *  - `{ "rows": 10, "cols": 4, "disabled": [40] }` (single deck)
 *  - `{ "decks": [{ "name": "Piso 1", "rows": 3, "cols": 4, "rear": 0 }, { "name": "Piso 2", "rows": 12, "cols": 4, "rear": 3 }], "disabled": [] }`
 */
export function checkLayout(raw: string, capacity: number): string | null {
  let parsed: any;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return 'El diseno de asientos debe ser JSON valido';
  }
  if (Array.isArray(parsed)) {
    const bad = parsed.map(Number).find((n) => !Number.isInteger(n) || n < 1 || n > capacity);
    return bad !== undefined ? `El asiento bloqueado ${bad} no existe en la capacidad ${capacity}` : null;
  }
  if (!parsed || typeof parsed !== 'object') return 'El diseno de asientos no es valido';
  const disabled: any[] = Array.isArray(parsed.disabled) ? parsed.disabled : [];
  for (const d of disabled) {
    const n = Number(d);
    if (!Number.isInteger(n) || n < 1 || n > capacity) return `El asiento bloqueado ${d} no existe en la capacidad ${capacity}`;
  }
  if (parsed.decks !== undefined) {
    if (!Array.isArray(parsed.decks) || parsed.decks.length < 1 || parsed.decks.length > 2) {
      return 'El diseno debe tener 1 o 2 pisos';
    }
    let total = 0;
    for (let i = 0; i < parsed.decks.length; i++) {
      const d = parsed.decks[i] ?? {};
      const rows = Number(d.rows);
      const cols = Number(d.cols);
      const rear = d.rear === undefined ? 0 : Number(d.rear);
      if (!Number.isInteger(rows) || rows < 1 || rows > 20) return `Piso ${i + 1}: filas debe ser un entero entre 1 y 20`;
      if (!Number.isInteger(cols) || cols < 1 || cols > 5) return `Piso ${i + 1}: columnas debe ser un entero entre 1 y 5`;
      if (!Number.isInteger(rear) || rear < 0 || rear > cols) return `Piso ${i + 1}: la fila trasera debe estar entre 0 y ${cols}`;
      if (d.aisleAfter !== undefined && d.aisleAfter !== null) {
        const a = Number(d.aisleAfter);
        if (!Number.isInteger(a) || a < 0 || a >= cols) return `Piso ${i + 1}: el pasillo debe estar entre 0 y ${cols - 1}`;
      }
      total += rows * cols + rear;
    }
    if (total > 80) return 'El total de asientos no puede superar 80';
    if (total !== capacity) return `La capacidad (${capacity}) no coincide con los asientos programados (${total})`;
  }
  return null;
}

/** Total seats defined by a decks JSON (or null when the layout has no decks). */
export function layoutSeatTotal(raw: string | null | undefined): number | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.decks)) return null;
    let total = 0;
    for (const d of parsed.decks) {
      const rows = toInt(d.rows);
      const cols = toInt(d.cols);
      const rear = Math.max(0, toInt(d.rear));
      if (rows < 1 || cols < 1) return null;
      total += rows * cols + rear;
    }
    return total;
  } catch {
    return null;
  }
}

/** Seats blocked between two stop orders on a trip. */
export async function occupiedSeats(tripId: number, fromOrder: number, toOrder: number): Promise<number[]> {
  const tickets = await prisma.ticket.findMany({
    where: {
      tripId,
      status: { in: SEAT_BLOCKING_STATUSES },
      originOrder: { lt: toOrder },
      destinationOrder: { gt: fromOrder },
    },
    select: { seatNumber: true },
  });
  return [...new Set(tickets.map((t) => t.seatNumber))].sort((a, b) => a - b);
}

export async function assertSeatFree(
  client: Pick<typeof prisma, 'ticket'>,
  tripId: number,
  seatNumber: number,
  fromOrder: number,
  toOrder: number,
) {
  const clash = await client.ticket.findFirst({
    where: {
      tripId,
      seatNumber,
      status: { in: SEAT_BLOCKING_STATUSES },
      originOrder: { lt: toOrder },
      destinationOrder: { gt: fromOrder },
    },
  });
  if (clash) {
    throw new HttpError(409, `El asiento ${seatNumber} ya esta vendido en un tramo que se superpone`);
  }
}
