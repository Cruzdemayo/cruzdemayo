import { prisma } from '../db.js';
import { env } from '../env.js';
import { formatWall } from '../time.js';

/**
 * SUTRAN GPS transmission.
 *
 * Frame format (public technical reference for the SUTRAN reception API):
 *   header HTTP `access-token`: token issued by SUTRAN to the monitoring company
 *   body: JSON array of frames { plate, geo: [lat, lng], direction, event, speed, time_device }
 *   - event: ER (en ruta), PA (parada), BP (boton de panico), EX (exceso de velocidad)
 *   - speed: km/h
 *   - time_device: "yyyy-mm-dd hh24:mi:ss" in Peru time (UTC-5)
 *
 * The official URL and token come from SUTRAN and are read from env
 * (SUTRAN_GPS_API_URL, SUTRAN_GPS_TOKEN). They are NOT hardcoded here.
 * The response parser is deliberately conservative: a frame is marked ACEPTADA
 * only when the official response explicitly confirms it.
 */

export interface GpsFrameRow {
  id: number;
  plate: string;
  lat: number;
  lng: number;
  speedKmh: number;
  direction: number | null;
  event: string;
  deviceTime: Date;
  attempts: number;
}

export function buildSutranFrame(f: GpsFrameRow) {
  return {
    plate: f.plate,
    geo: [f.lat, f.lng],
    direction: f.direction ?? 0,
    event: f.event,
    speed: Math.round(f.speedKmh),
    time_device: formatWall(f.deviceTime),
  };
}

export interface FrameResult {
  ok: boolean;
  code?: string | null;
  message?: string | null;
  ref?: string | null;
}

const ERROR_KEYS = ['error', 'errorCode', 'codigoError', 'codigo_error', 'error_code'];

function explicitSuccess(entry: Record<string, unknown>): boolean {
  for (const k of ERROR_KEYS) {
    if (entry[k] !== undefined && entry[k] !== null && entry[k] !== '' && entry[k] !== 0 && entry[k] !== '0') return false;
  }
  if (entry.success === true || entry.ok === true || entry.aceptado === true) return true;
  const estado = String(entry.estado ?? entry.status ?? entry.resultado ?? '').toUpperCase();
  if (['OK', 'ACEPTADO', 'ACEPTADA', 'RECIBIDO', 'RECIBIDA'].includes(estado)) return true;
  if (entry.crc !== undefined || entry.codigoConfirmacion !== undefined) return true;
  return false;
}

function errorCodeOf(entry: Record<string, unknown>): string | null {
  for (const k of ERROR_KEYS) {
    const v = entry[k];
    if (v !== undefined && v !== null && v !== '' && v !== 0 && v !== '0') return String(v);
  }
  return null;
}

/**
 * Parse the official SUTRAN response. Returns one result per frame (same order).
 * Only explicit confirmations are accepted; anything ambiguous stays unconfirmed.
 */
export function parseSutranResponse(frameCount: number, httpStatus: number, body: unknown): FrameResult[] {
  const failAll = (code: string, message: string): FrameResult[] =>
    Array.from({ length: frameCount }, () => ({ ok: false, code, message }));

  if (httpStatus < 200 || httpStatus >= 300) {
    return failAll(`HTTP_${httpStatus}`, 'Respuesta HTTP no exitosa del servicio SUTRAN');
  }
  const bodyObj = body as any;
  const list: any[] | null = Array.isArray(bodyObj)
    ? bodyObj
    : Array.isArray(bodyObj?.tramas)
      ? bodyObj.tramas
      : Array.isArray(bodyObj?.frames)
        ? bodyObj.frames
        : Array.isArray(bodyObj?.results)
          ? bodyObj.results
          : Array.isArray(bodyObj?.detalle)
            ? bodyObj.detalle
            : null;

  if (list && list.length === frameCount) {
    return list.map((entry) => {
      if (!entry || typeof entry !== 'object') return { ok: false, code: 'SIN_CONFIRMACION', message: 'Respuesta sin detalle' };
      const ok = explicitSuccess(entry);
      return {
        ok,
        code: ok ? String(entry.crc ?? entry.codigo ?? entry.codigoConfirmacion ?? entry.codigoRespuesta ?? '') || null : errorCodeOf(entry) ?? 'SIN_CONFIRMACION',
        message: String(entry.mensaje ?? entry.message ?? entry.descripcion ?? '' ) || null,
        ref: entry.crc !== undefined ? String(entry.crc) : null,
      };
    });
  }

  if (bodyObj && typeof bodyObj === 'object' && !Array.isArray(bodyObj)) {
    const accepted = Number(bodyObj.aceptadas ?? bodyObj.accepted ?? bodyObj.recibidas ?? Number.NaN);
    const rejected = Number(bodyObj.rechazadas ?? bodyObj.rejected ?? 0);
    if (Number.isFinite(accepted) && accepted === frameCount && rejected === 0) {
      return Array.from({ length: frameCount }, () => ({ ok: true, code: null, message: 'Confirmado por conteo oficial' }));
    }
    if (bodyObj.success === true || bodyObj.ok === true) {
      return Array.from({ length: frameCount }, () => ({ ok: true, code: null, message: 'Confirmado por el servicio' }));
    }
  }

  return failAll('SIN_CONFIRMACION', 'El servicio no confirmo las tramas de forma explicita');
}

export interface ProcessSummary {
  configured: boolean;
  processed: number;
  accepted: number;
  rejected: number;
  retryScheduled: number;
  error?: string;
}

function backoffMs(attempts: number): number {
  return Math.min(15_000 * 2 ** (attempts - 1), 15 * 60_000);
}

export async function processPendingFrames(now = new Date()): Promise<ProcessSummary> {
  const { apiUrl, token, batchSize, maxAttempts, timeoutMs } = env.sutran;
  const summary: ProcessSummary = { configured: Boolean(apiUrl && token), processed: 0, accepted: 0, rejected: 0, retryScheduled: 0 };
  if (!apiUrl || !token) return summary;

  const frames = await prisma.gpsFrame.findMany({
    where: {
      OR: [
        { status: 'PENDIENTE' },
        { status: 'ERROR_ENVIO', attempts: { lt: maxAttempts }, nextRetryAt: { lte: now } },
      ],
    },
    orderBy: { deviceTime: 'asc' },
    take: Math.min(Math.max(batchSize, 1), 149), // API v1 limit is 149 frames per request
  });
  if (frames.length === 0) return summary;

  const body = frames.map((f) => buildSutranFrame(f));
  const started = Date.now();
  let httpStatus: number | null = null;
  let rawText = '';
  let parsedBody: unknown = null;
  let networkError: string | null = null;

  try {
    const res = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'access-token': token },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    httpStatus = res.status;
    rawText = await res.text();
    try {
      parsedBody = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsedBody = null;
    }
  } catch (err: any) {
    networkError = err?.name === 'TimeoutError' ? 'Tiempo de espera agotado' : String(err?.message ?? err);
  }
  const durationMs = Date.now() - started;

  const results: FrameResult[] = networkError
    ? frames.map(() => ({ ok: false, code: 'ERROR_COMUNICACION', message: networkError }))
    : httpStatus === 2 && parsedBody === null
      ? frames.map(() => ({ ok: false, code: 'SIN_CONFIRMACION', message: 'Respuesta vacia o no JSON del servicio SUTRAN' }))
      : parseSutranResponse(frames.length, httpStatus ?? 0, parsedBody);

  // Retry only transient failures (network, timeout, 5xx, 429 or no explicit confirmation).
  // A rejection with a service error code (or 4xx) is final until a manual retry.
  const isRetryable = (code?: string | null) =>
    code === 'ERROR_COMUNICACION' || code === 'SIN_CONFIRMACION' || code === 'HTTP_429' || Boolean(code?.startsWith('HTTP_5'));

  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const r = results[i];
    const attempts = f.attempts + 1;
    summary.processed++;
    if (r.ok) {
      summary.accepted++;
      await prisma.gpsFrame.update({
        where: { id: f.id },
        data: {
          status: 'ACEPTADA',
          attempts,
          lastAttemptAt: now,
          sentAt: now,
          acceptedAt: now,
          nextRetryAt: null,
          sutranRef: r.ref ?? null,
          sutranCode: r.code ?? null,
          sutranMessage: r.message ?? null,
          responseRaw: rawText.slice(0, 4000),
        },
      });
    } else if (attempts >= maxAttempts || !isRetryable(r.code)) {
      // Final rejection: error code from the service, 4xx, or retries exhausted.
      summary.rejected++;
      await prisma.gpsFrame.update({
        where: { id: f.id },
        data: {
          status: 'RECHAZADA',
          attempts,
          lastAttemptAt: now,
          sentAt: now,
          nextRetryAt: null,
          sutranCode: r.code ?? null,
          sutranMessage: r.message ?? null,
          responseRaw: rawText.slice(0, 4000) || networkError,
        },
      });
    } else {
      summary.retryScheduled++;
      await prisma.gpsFrame.update({
        where: { id: f.id },
        data: {
          status: 'ERROR_ENVIO',
          attempts,
          lastAttemptAt: now,
          sentAt: now,
          nextRetryAt: new Date(now.getTime() + backoffMs(attempts)),
          sutranCode: r.code ?? null,
          sutranMessage: r.message ?? null,
          responseRaw: rawText.slice(0, 4000) || networkError,
        },
      });
    }
  }

  await prisma.integrationLog.create({
    data: {
      service: 'SUTRAN_GPS',
      operation: 'TRANSMITIR_TRAMAS',
      entityType: 'GpsFrame',
      entityId: frames.map((f) => f.id).join(','),
      requestJson: JSON.stringify(body),
      responseJson: rawText.slice(0, 4000) || null,
      httpStatus,
      status: networkError ? 'ERROR' : summary.rejected > 0 ? 'PARCIAL' : 'OK',
      error: networkError,
      durationMs,
    },
  });

  return summary;
}

/** Move a rejected frame back to the queue (manual retry from the control center). */
export async function requeueFrame(id: number) {
  const frame = await prisma.gpsFrame.findUnique({ where: { id } });
  if (!frame) return null;
  return prisma.gpsFrame.update({
    where: { id },
    data: { status: 'PENDIENTE', attempts: 0, nextRetryAt: null },
  });
}
