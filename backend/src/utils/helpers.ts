import { Db } from '../db/pool';
export async function audit(db: Db, user: { id?: string; fullName: string } | undefined, action: string, entity?: string, entityId?: string, details?: unknown): Promise<void> {
  await db.query(`INSERT INTO audit_logs(user_id, actor_name, action, entity, entity_id, details) VALUES($1,$2,$3,$4,$5,$6)`,
    [user?.id ?? null, user?.fullName ?? 'System', action, entity ?? null, entityId ?? null, details ? JSON.stringify(details) : null]);
}
export function validateEmployeeSync(employmentStatus: string, attendanceType: string): string | null {
  // Explicit guard type is not overridden; Part-time status + regular behaviour is refused.
  if (employmentStatus === 'Part-time' && attendanceType === 'regular')
    return 'A Part-time employee cannot have Regular attendance behaviour. Change Attendance type to Part-time (or Guard).';
  return null;
}
