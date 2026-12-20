import { HttpError } from '../errors.js';
import type { AuthUser } from '../auth.js';

/** Branch assigned to the signed-in user (null = global administrator with access to every branch). */
export function branchIdOf(user?: AuthUser | null): number | null {
  return user?.branchId ?? null;
}

/** Prisma where fragment that restricts a query to the user's branch when the user belongs to one. */
export function branchWhere(user?: AuthUser | null, field = 'branchId'): Record<string, any> {
  const branchId = branchIdOf(user);
  return branchId ? { [field]: branchId } : {};
}

/** Trips visible to the user: own branch trips plus unassigned (head office) trips. */
export function tripWhere(user?: AuthUser | null): Record<string, any> {
  const branchId = branchIdOf(user);
  if (!branchId) return {};
  return { OR: [{ branchId }, { branchId: null }] };
}

/** Resolve the branch for a new record. Branch users always write into their own branch. */
export function resolveBranchId(user: AuthUser | undefined | null, requested?: number | null): number | null {
  const own = branchIdOf(user);
  if (requested !== undefined && requested !== null) {
    if (own && requested !== own) throw new HttpError(403, 'No puede registrar datos en otra sede');
    return requested;
  }
  return own;
}

/** Throw 403 when a branch-scoped user tries to work with a record from another branch. */
export function assertBranchAccess(user: AuthUser | undefined | null, recordBranchId?: number | null) {
  const own = branchIdOf(user);
  if (own && recordBranchId && recordBranchId !== own) throw new HttpError(403, 'No tiene acceso a datos de otra sede');
}

/** Stricter check for updates: a branch user can only modify records that belong to its own branch. */
export function assertWriteAccess(user: AuthUser | undefined | null, recordBranchId?: number | null) {
  const own = branchIdOf(user);
  if (own && recordBranchId !== own) throw new HttpError(403, 'No tiene acceso a datos de otra sede');
}

/** Branch user (own) or global admin (requested). Used for writes that create branch-owned records. */
export function writeBranchId(user: AuthUser | undefined | null): number | null {
  return branchIdOf(user);
}
