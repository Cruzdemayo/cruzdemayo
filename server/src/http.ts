import type { ZodType, ZodTypeDef } from 'zod';
import { HttpError } from './errors.js';

export function parse<T>(schema: ZodType<T, ZodTypeDef, any>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new HttpError(400, `${issue.path.join('.') || 'datos'}: ${issue.message}`);
  }
  return result.data;
}

export function intParam(raw: string | undefined, name = 'id'): number {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, `${name} invalido`);
  return n;
}
