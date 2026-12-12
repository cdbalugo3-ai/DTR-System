import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config/env';
export type Role = 'superuser' | 'admin' | 'guard' | 'user';
export interface AuthedUser { id: string; username: string; employeeNumber?: string | null; role: Role; fullName: string; viewAs?: boolean; originalRole?: Role; }
declare global { namespace Express { interface Request { user?: AuthedUser; } } }
export function signToken(u: AuthedUser, rememberMe = false): string {
  return jwt.sign({ sub: u.id, username: u.username, role: u.role, fullName: u.fullName, employeeNumber: u.employeeNumber ?? null,
    viewAs: u.viewAs ?? false, originalRole: u.originalRole ?? u.role },
    config.jwtSecret, { expiresIn: rememberMe ? config.rememberMeExpiresIn : config.jwtExpiresIn } as jwt.SignOptions);
}
export function authenticate(req: Request, res: Response, next: NextFunction): void {
  const h = req.headers.authorization;
  if (!h?.startsWith('Bearer ')) { res.status(401).json({ error: 'Not signed in.' }); return; }
  try {
    const p = jwt.verify(h.slice(7), config.jwtSecret) as any;
    req.user = { id: p.sub, username: p.username, role: p.role, fullName: p.fullName, employeeNumber: p.employeeNumber, viewAs: !!p.viewAs, originalRole: p.originalRole };
    next();
  } catch { res.status(401).json({ error: 'Session expired. Please sign in again.' }); }
}
export function requireRoles(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) { res.status(401).json({ error: 'Not signed in.' }); return; }
    if (!roles.includes(req.user.role)) { res.status(403).json({ error: 'You do not have access to this.' }); return; }
    next();
  };
}
export const requireSuperuser = requireRoles('superuser');
// A Superuser previewing another role (View as) still counts as the
// Superuser for switching views — otherwise the first switch would lock
// them out of switching again, because their token then says e.g. "admin".
export function requireSuperuserOrViewAs(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) { res.status(401).json({ error: 'Not signed in.' }); return; }
  if (req.user.role === 'superuser' || (req.user.viewAs && req.user.originalRole === 'superuser')) { next(); return; }
  res.status(403).json({ error: 'You do not have access to this.' });
}
export const requireAdminOrSuperuser = requireRoles('superuser', 'admin');
export const requireGuardOrSuperuser = requireRoles('superuser', 'guard');
export const requireGuard = requireRoles('guard');
