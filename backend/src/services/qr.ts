import crypto from 'crypto';
// QR payload: SMCHLI:DTR:<employee no>:<random token>
// Only the SHA-256 hash of the token is used for validation; the token
// itself is stored AES-256-GCM encrypted (QR_ENCRYPTION_KEY) so a QR can
// be re-printed later without keeping the token in cleartext.
// Regenerating a QR replaces token+hash, so the old QR stops working.
export function newToken(): string { return crypto.randomBytes(16).toString('hex'); }
export function payloadFor(employeeNumber: string, token: string): string {
  return `SMCHLI:DTR:${employeeNumber}:${token}`;
}
export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}
export function parsePayload(payload: string): { employeeNumber: string; token: string } | null {
  const m = /^SMCHLI:DTR:([^:]+):([0-9a-f]{32})$/.exec(payload.trim());
  return m ? { employeeNumber: m[1], token: m[2] } : null;
}
function key(): Buffer {
  // Fail closed online: never encrypt QR tokens with the known dev key.
  if (process.env.NODE_ENV === 'production' && !process.env.QR_ENCRYPTION_KEY) {
    throw new Error('QR_ENCRYPTION_KEY is not set. Set it in the hosting dashboard (Render > Environment).');
  }
  const secret = process.env.QR_ENCRYPTION_KEY || 'dev-only-qr-key-change-in-production';
  return crypto.scryptSync(secret, 'smc-dtr-qr', 32);
}
export function encryptToken(token: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(token, 'utf8'), c.final()]);
  return `${iv.toString('hex')}:${c.getAuthTag().toString('hex')}:${enc.toString('hex')}`;
}
export function decryptToken(enc: string): string {
  const [iv, tag, data] = enc.split(':');
  const d = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'hex'));
  d.setAuthTag(Buffer.from(tag, 'hex'));
  return Buffer.concat([d.update(Buffer.from(data, 'hex')), d.final()]).toString('utf8');
}
