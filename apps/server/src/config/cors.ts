import type { CorsOptions } from 'cors';
import { env } from './env';

const LOCAL_DEV_ORIGIN_REGEX =
  /^https?:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/;

const VERCEL_PROJECT_ORIGIN_REGEX =
  /^https:\/\/(?:universalailearning[a-z0-9-]*|universal-ai-learning[a-z0-9-]*|[a-z0-9-]+-vidya-vigyan)\.vercel\.app$/i;

function matchesConfiguredOrigin(origin: string): boolean {
  const normalized = origin.trim().replace(/\/+$/, '');
  for (const allowed of env.corsOrigins) {
    if (allowed === normalized) return true;
    if (allowed.includes('*')) {
      const escaped = allowed
        .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
        .replace(/\*/g, '[a-z0-9-]+');
      if (new RegExp(`^${escaped}$`, 'i').test(normalized)) {
        return true;
      }
    }
  }
  return false;
}

export function isAllowedOrigin(origin: string): boolean {
  if (matchesConfiguredOrigin(origin)) return true;
  if (VERCEL_PROJECT_ORIGIN_REGEX.test(origin)) return true;
  if (!env.isProduction && LOCAL_DEV_ORIGIN_REGEX.test(origin)) return true;
  return false;
}

export const corsOptions: CorsOptions = {
  origin(origin, callback) {
    // Allow non-browser clients (Android native, curl, Supertest) with no Origin header.
    if (!origin) {
      callback(null, true);
      return;
    }

    if (isAllowedOrigin(origin)) {
      callback(null, true);
      return;
    }

    callback(new Error(`Origin ${origin} is not allowed by CORS policy`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Device-Id',
    'X-Request-Id',
    'X-Requested-With',
    'X-AI-Provider',
    'X-AI-Model',
  ],
  exposedHeaders: ['X-Request-Id', 'X-Device-Id'],
  maxAge: 600,
};
