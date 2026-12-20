import { randomBytes } from 'node:crypto';
import { HttpError } from '../errors.js';

export const DOC_TYPES = ['DNI', 'CE', 'PASAPORTE'] as const;
export type DocType = (typeof DOC_TYPES)[number];

export const DISCOUNT_TYPES = ['NINGUNO', 'POLICIA', 'HIJO_POLICIA'] as const;
export type DiscountType = (typeof DISCOUNT_TYPES)[number];

/** Discount percentage by beneficiary group (RNAT transport staff policy of the company). */
export const DISCOUNT_PERCENT: Record<DiscountType, number> = {
  NINGUNO: 0,
  POLICIA: 40,
  HIJO_POLICIA: 30,
};

export const DISCOUNT_LABEL: Record<DiscountType, string> = {
  NINGUNO: 'Sin descuento',
  POLICIA: 'Efectivo policial (40%)',
  HIJO_POLICIA: 'Hijo de policia (30%)',
};

/** Validate and normalize an identity document according to its type. */
export function normalizeDocument(docTypeRaw: unknown, docRaw: unknown): { docType: DocType; doc: string } {
  const docType = String(docTypeRaw ?? 'DNI').trim().toUpperCase() as DocType;
  if (!DOC_TYPES.includes(docType)) throw new HttpError(400, 'Tipo de documento invalido: use DNI, CE o PASAPORTE');
  const doc = String(docRaw ?? '').trim().toUpperCase();
  if (docType === 'DNI' && !/^\d{8}$/.test(doc)) throw new HttpError(400, 'DNI invalido: debe tener 8 digitos');
  if (docType === 'CE' && !/^[A-Z0-9]{8,12}$/.test(doc)) throw new HttpError(400, 'Carnet de extranjeria invalido: use de 8 a 12 letras o numeros');
  if (docType === 'PASAPORTE' && !/^[A-Z0-9]{6,12}$/.test(doc)) throw new HttpError(400, 'Pasaporte invalido: use de 6 a 12 letras o numeros');
  return { docType, doc };
}

/** Validate the police SIP code (CIP/SIP) required for police officers and their children. */
export function normalizeSip(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === '') return null;
  const sip = String(raw).trim().toUpperCase();
  if (!/^[A-Z0-9-]{5,15}$/.test(sip)) throw new HttpError(400, 'SIP invalido: use de 5 a 15 letras, numeros o guiones');
  return sip;
}

export function normalizeDiscount(rawType: unknown, rawSip: unknown): { discountType: DiscountType; discountPercent: number; sip: string | null } {
  const discountType = String(rawType ?? 'NINGUNO').trim().toUpperCase() as DiscountType;
  if (!DISCOUNT_TYPES.includes(discountType)) throw new HttpError(400, 'Beneficio invalido: use NINGUNO, POLICIA o HIJO_POLICIA');
  const discountPercent = DISCOUNT_PERCENT[discountType];
  const sip = normalizeSip(rawSip);
  if (discountType !== 'NINGUNO' && !sip) {
    throw new HttpError(400, discountType === 'POLICIA' ? 'El efectivo policial debe registrar su SIP' : 'El hijo de policia debe registrar el SIP del padre o madre policia');
  }
  return { discountType, discountPercent, sip };
}

/** Apply the discount over the base fare of the selected seat. */
export function applyDiscount(baseFare: number, discountPercent: number) {
  const base = Math.round(Number(baseFare) * 100) / 100;
  const amount = Math.round(base * (discountPercent / 100) * 100) / 100;
  const fare = Math.round((base - amount) * 100) / 100;
  return { baseFare: base, discountAmount: amount, fare };
}

/** Unique code for children of police officers (30% discount per ticket). */
export function generateDiscountCode(): string {
  return `P30-${randomBytes(3).toString('hex').toUpperCase()}`;
}
