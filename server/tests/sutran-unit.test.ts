import { describe, expect, it } from 'vitest';
import { buildSutranFrame, parseSutranResponse } from '../src/services/sutranGps.js';
import { interpretOfficialResponse } from '../src/services/mtc.js';

describe('SUTRAN GPS frame and response parsing', () => {
  it('builds a frame with the documented field names and Peru wall-clock time', () => {
    const frame = buildSutranFrame({
      id: 1,
      plate: 'ABC-123',
      lat: -12.0464,
      lng: -77.0428,
      speedKmh: 58.6,
      direction: 90,
      event: 'ER',
      deviceTime: new Date('2026-12-20T10:15:00Z'),
      attempts: 0,
    });
    expect(frame).toEqual({
      plate: 'ABC-123',
      geo: [-12.0464, -77.0428],
      direction: 90,
      event: 'ER',
      speed: 59,
      time_device: '2026-12-20 10:15:00',
    });
  });

  it('accepts frames only with explicit confirmation per frame', () => {
    const res = parseSutranResponse(2, 200, [{ crc: 'A1' }, { error: 'E_PLACA', mensaje: 'Placa invalida' }]);
    expect(res[0].ok).toBe(true);
    expect(res[0].ref).toBe('A1');
    expect(res[1].ok).toBe(false);
    expect(res[1].code).toBe('E_PLACA');
  });

  it('does not mark a frame as accepted when the response is ambiguous', () => {
    const res = parseSutranResponse(2, 200, { mensaje: 'recibido' });
    expect(res.every((r) => !r.ok)).toBe(true);
    expect(res[0].code).toBe('SIN_CONFIRMACION');
  });

  it('rejects all frames on HTTP error', () => {
    const res = parseSutranResponse(3, 503, {});
    expect(res).toHaveLength(3);
    expect(res.every((r) => !r.ok && r.code === 'HTTP_503')).toBe(true);
  });

  it('accepts by explicit acceptance count', () => {
    const res = parseSutranResponse(2, 200, { aceptadas: 2, rechazadas: 0 });
    expect(res.every((r) => r.ok)).toBe(true);
  });

  it('treats an accepted request without explicit acceptance as ENVIADO, not ACEPTADO', () => {
    expect(interpretOfficialResponse(200, { mensaje: 'en cola' }).outcome).toBe('ENVIADO');
    expect(interpretOfficialResponse(200, { estado: 'ACEPTADO', codigo: 'R-1' }).outcome).toBe('ACEPTADO');
    expect(interpretOfficialResponse(200, { estado: 'OBSERVADO' }).outcome).toBe('OBSERVADO');
    expect(interpretOfficialResponse(400, { mensaje: 'error' }).outcome).toBe('RECHAZADO');
  });
});
