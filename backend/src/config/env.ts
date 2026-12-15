import dotenv from 'dotenv'; dotenv.config();

// Online (NODE_ENV=production, e.g. Render) the server must fail closed:
// if a secret is missing it refuses to start instead of silently falling
// back to a known dev value that anyone could use to forge a Superuser
// token. Locally the dev fallbacks keep first-run setup simple.
const nodeEnv = process.env.NODE_ENV || 'development';
if (nodeEnv === 'production') {
  const missing = ['DATABASE_URL', 'JWT_SECRET', 'QR_ENCRYPTION_KEY']
    .filter((name) => !process.env[name]);
  if (missing.length) {
    throw new Error(
      `Missing required environment variable(s) in production: ${missing.join(', ')}. ` +
      'Set them in the hosting dashboard (Render > Environment) — never commit them to GitHub.');
  }
}
export const config = {
  port: +(process.env.PORT || 3000),
  jwtSecret: process.env.JWT_SECRET || 'dev-only-jwt-secret-change-in-production',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  rememberMeExpiresIn: '30d',
  nodeEnv,
};
