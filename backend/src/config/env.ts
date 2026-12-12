import dotenv from 'dotenv'; dotenv.config();
export const config = {
  port: +(process.env.PORT || 3000),
  jwtSecret: process.env.JWT_SECRET || 'dev-only-jwt-secret-change-in-production',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '8h',
  rememberMeExpiresIn: '30d',
  nodeEnv: process.env.NODE_ENV || 'development',
};
