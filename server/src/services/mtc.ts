import { prisma } from '../db.js';
import { env } from '../env.js';
import { HttpError } from '../errors.js';

/**
 * MTC integration (Hoja de Ruta Electronica and manifiesto de pasajeros).
 *
 * The MTC grants access to its systems per company (RENAT art. 81). No public
 * WSDL/endpoint is assumed here: the URL and token are read from env and are
 * empty by default. Without them a document stays GENERADO (HRE) or
 * GENERADO/ENVIADO is never faked: sending returns 503 and nothing is marked sent.
 *
 * A document is marked ACEPTADO only when the official response explicitly
 * confirms it. If the service accepts the request but gives no explicit
 * acceptance, it stays ENVIADO (sent, pending confirmation).
 */

export type OfficialOutcome = 'ACEPTADO' | 'OBSERVADO' | 'RECHAZADO' | 'ENVIADO';

export function interpretOfficialResponse(httpStatus: number, body: any): { outcome: OfficialOutcome; code: string | null; message: string | null } {
  const code = body?.codigo ?? body?.code ?? body?.numeroRegistro ?? body?.id ?? body?.expediente ?? null;
  const message = body?.mensaje ?? body?.message ?? body?.descripcion ?? null;
  if (httpStatus < 200 || httpStatus >= 300) {
    if (httpStatus >= 400 && httpStatus < 500) {
      return { outcome: 'RECHAZADO', code: code === null ? null : String(code), message: message === null ? `HTTP ${httpStatus}` : String(message) };
    }
    throw new HttpError(502, `Error del servicio MTC (HTTP ${httpStatus})`);
  }
  const estado = String(body?.estado ?? body?.status ?? body?.resultado ?? '').toUpperCase();
  if (body?.aceptado === true || ['ACEPTADO', 'ACEPTADA', 'APROBADO'].includes(estado)) {
    return { outcome: 'ACEPTADO', code: code === null ? null : String(code), message: message === null ? null : String(message) };
  }
  if (['OBSERVADO', 'OBSERVADA'].includes(estado)) {
    return { outcome: 'OBSERVADO', code: code === null ? null : String(code), message: message === null ? null : String(message) };
  }
  if (body?.rechazado === true || ['RECHAZADO', 'RECHAZADA', 'ERROR'].includes(estado) || body?.success === false || body?.ok === false) {
    return { outcome: 'RECHAZADO', code: code === null ? null : String(code), message: message === null ? null : String(message) };
  }
  return { outcome: 'ENVIADO', code: code === null ? null : String(code), message: message === null ? null : String(message) };
}

async function postOfficial(url: string, token: string, payload: unknown) {
  const started = Date.now();
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(env.mtc.timeoutMs),
    });
    const text = await res.text();
    let body: any = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = null;
    }
    return { httpStatus: res.status, text, body, durationMs: Date.now() - started };
  } catch (err: any) {
    throw Object.assign(new HttpError(502, `No se pudo contactar al servicio MTC: ${err?.message ?? err}`), { durationMs: Date.now() - started });
  }
}

export async function sendHre(docId: number) {
  const doc = await prisma.hreDocument.findUnique({ where: { id: docId } });
  if (!doc) throw new HttpError(404, 'Hoja de ruta no encontrada');
  if (doc.status === 'ACEPTADO') throw new HttpError(409, 'La hoja de ruta ya fue aceptada por el MTC');
  if (!env.mtc.hreUrl || !env.mtc.hreToken) {
    throw new HttpError(503, 'Integracion con el MTC (Hoja de Ruta Electronica) no configurada: faltan MTC_HRE_API_URL y MTC_HRE_TOKEN', 'MTC_NOT_CONFIGURED');
  }
  const payload = JSON.parse(doc.payloadJson);
  const started = Date.now();
  let httpStatus: number | null = null;
  let text = '';
  let body: any = null;
  try {
    const r = await postOfficial(env.mtc.hreUrl, env.mtc.hreToken, payload);
    httpStatus = r.httpStatus;
    text = r.text;
    body = r.body;
  } catch (err: any) {
    await prisma.integrationLog.create({
      data: { service: 'MTC_HRE', operation: 'ENVIAR_HRE', entityType: 'HreDocument', entityId: String(doc.id), requestJson: doc.payloadJson, status: 'ERROR', error: err.message, durationMs: Date.now() - started },
    });
    throw err;
  }
  const parsed = interpretOfficialResponse(httpStatus, body);
  const updated = await prisma.hreDocument.update({
    where: { id: doc.id },
    data: {
      status: parsed.outcome,
      responseJson: text.slice(0, 8000),
      officialCode: parsed.code,
      sentAt: new Date(),
    },
  });
  await prisma.integrationLog.create({
    data: { service: 'MTC_HRE', operation: 'ENVIAR_HRE', entityType: 'HreDocument', entityId: String(doc.id), requestJson: doc.payloadJson, responseJson: text.slice(0, 4000), httpStatus, status: parsed.outcome, error: parsed.message, durationMs: Date.now() - started },
  });
  return updated;
}

export async function sendManifest(manifestId: number) {
  const doc = await prisma.manifest.findUnique({ where: { id: manifestId } });
  if (!doc) throw new HttpError(404, 'Manifiesto no encontrado');
  if (doc.status === 'ACEPTADO') throw new HttpError(409, 'El manifiesto ya fue aceptado por el MTC');
  if (!env.mtc.manifestUrl || !env.mtc.manifestToken) {
    throw new HttpError(503, 'Integracion con el MTC (manifiesto de pasajeros) no configurada: faltan MTC_MANIFEST_API_URL y MTC_MANIFEST_TOKEN', 'MTC_NOT_CONFIGURED');
  }
  const payload = JSON.parse(doc.payloadJson);
  const started = Date.now();
  let httpStatus: number | null = null;
  let text = '';
  let body: any = null;
  try {
    const r = await postOfficial(env.mtc.manifestUrl, env.mtc.manifestToken, payload);
    httpStatus = r.httpStatus;
    text = r.text;
    body = r.body;
  } catch (err: any) {
    await prisma.integrationLog.create({
      data: { service: 'MTC_MANIFEST', operation: 'ENVIAR_MANIFIESTO', entityType: 'Manifest', entityId: String(doc.id), requestJson: doc.payloadJson, status: 'ERROR', error: err.message, durationMs: Date.now() - started },
    });
    throw err;
  }
  const parsed = interpretOfficialResponse(httpStatus, body);
  const updated = await prisma.manifest.update({
    where: { id: doc.id },
    data: { status: parsed.outcome, responseJson: text.slice(0, 8000), officialCode: parsed.code, sentAt: new Date() },
  });
  await prisma.integrationLog.create({
    data: { service: 'MTC_MANIFEST', operation: 'ENVIAR_MANIFIESTO', entityType: 'Manifest', entityId: String(doc.id), requestJson: doc.payloadJson, responseJson: text.slice(0, 4000), httpStatus, status: parsed.outcome, error: parsed.message, durationMs: Date.now() - started },
  });
  return updated;
}
