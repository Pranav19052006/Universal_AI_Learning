import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

const envCandidates = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../../.env'),
];

for (const candidate of envCandidates) {
  if (fs.existsSync(candidate)) {
    dotenv.config({ path: candidate, override: false });
  }
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  API_PREFIX: z.string().startsWith('/').default('/api/v1'),
  CORS_ORIGIN: z.string().default('http://localhost:5173,http://localhost:8081'),
  WEB_APP_URL: z.string().default('http://localhost:5173'),
  DATABASE_URL: z.string().optional(),
  JWT_ACCESS_SECRET: z.string().optional(),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_SECRET: z.string().optional(),
  JWT_REFRESH_EXPIRES_IN: z.string().default('30d'),
  BCRYPT_COST: z.coerce.number().int().min(10).max(14).default(12),
  PASSWORD_PEPPER: z.string().optional(),
  COOKIE_SECURE: z.string().optional(),
  EMAIL_PROVIDER: z.string().default('smtp'),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  EMAIL_HOST: z.string().optional(),
  EMAIL_PORT: z.coerce.number().int().optional(),
  EMAIL_USER: z.string().optional(),
  EMAIL_PASS: z.string().optional(),
  EMAIL_FROM: z.string().default('UNIVERSAL AI LEARNING <no-reply@example.com>'),
  SMS_PROVIDER: z.string().default('disabled'),
  SMS_API_KEY: z.string().optional(),
  SMS_SENDER_ID: z.string().optional(),
  FIREBASE_PROJECT_ID: z.string().optional(),
  FIREBASE_CLIENT_EMAIL: z.string().optional(),
  FIREBASE_PRIVATE_KEY: z.string().optional(),
  MAX_RESOURCE_FILE_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .max(100 * 1024 * 1024)
    .default(26214400),
  MAX_MEDIA_FILE_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .max(250 * 1024 * 1024)
    .default(104857600),
  STT_PROVIDER: z
    .enum(['auto', 'groq_whisper', 'gemini'])
    .default('auto'),
  STT_GROQ_MODEL: z.string().default('whisper-large-v3-turbo'),
  STT_GEMINI_MODEL: z.string().optional(),
  FFMPEG_PATH: z.string().optional(),
  UPLOAD_ROOT: z.string().optional(),
  AI_DEFAULT_PROVIDER: z.enum(['gemini', 'groq', 'openrouter']).optional(),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_DEFAULT_MODEL: z.string().default('gemini-3.5-flash'),
  GEMINI_REASONING_MODEL: z.string().default('gemini-3.8-flash'),
  GROQ_API_KEY: z.string().optional(),
  GROQ_BASE_URL: z.string().default('https://api.groq.com/openai/v1'),
  GROQ_DEFAULT_MODEL: z.string().default('qwen/qwen3.8-27b'),
  GROQ_REASONING_MODEL: z.string().default('openai/gpt-oss-120b'),
  OPENROUTER_API_KEY: z.string().optional(),
  OPENROUTER_BASE_URL: z.string().default('https://openrouter.ai/api/v1'),
  OPENROUTER_DEFAULT_MODEL: z.string().default('openrouter/free'),
  OPENROUTER_REASONING_MODEL: z.string().default('google/gemma-4-31b-it:free'),
  AI_ALLOW_PAID_MODELS: z.string().optional(),
  AI_DAILY_REQUEST_LIMIT: z.coerce.number().int().min(1).max(10000).default(100),
  AI_GLOBAL_DAILY_REQUEST_LIMIT: z.coerce.number().int().min(1).max(100000).default(2000),
  AI_DAILY_BUDGET_USD: z.coerce.number().min(0).max(10000).default(2.0),
  AI_MONTHLY_BUDGET_USD: z.coerce.number().min(0).max(50000).default(25.0),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const formatted = parsed.error.issues
    .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
    .join('; ');
  throw new Error(`Invalid environment configuration: ${formatted}`);
}

const raw = parsed.data;

if (raw.NODE_ENV === 'production') {
  if (!raw.DATABASE_URL?.trim()) {
    throw new Error('DATABASE_URL is required in production.');
  }
  if (!raw.JWT_ACCESS_SECRET || raw.JWT_ACCESS_SECRET.length < 32) {
    throw new Error('JWT_ACCESS_SECRET (min 32 chars) is required in production.');
  }
  if (!raw.JWT_REFRESH_SECRET || raw.JWT_REFRESH_SECRET.length < 32) {
    throw new Error('JWT_REFRESH_SECRET (min 32 chars) is required in production.');
  }
}

export const env = {
  nodeEnv: raw.NODE_ENV,
  isProduction: raw.NODE_ENV === 'production',
  isTest: raw.NODE_ENV === 'test',
  port: raw.PORT,
  apiPrefix: raw.API_PREFIX,
  corsOrigins: raw.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean),
  webAppUrl: raw.WEB_APP_URL.trim().replace(/\/+$/, ''),
  databaseUrl: raw.DATABASE_URL?.trim() || undefined,
  jwtAccessSecret:
    raw.JWT_ACCESS_SECRET?.trim() ||
    'dev-only-insecure-access-secret-replace-in-env',
  jwtAccessExpiresIn: raw.JWT_ACCESS_EXPIRES_IN,
  jwtRefreshSecret:
    raw.JWT_REFRESH_SECRET?.trim() ||
    'dev-only-insecure-refresh-secret-replace-in-env',
  jwtRefreshExpiresIn: raw.JWT_REFRESH_EXPIRES_IN,
  bcryptCost: raw.BCRYPT_COST,
  passwordPepper: raw.PASSWORD_PEPPER?.trim() || '',
  cookieSecure:
    raw.COOKIE_SECURE !== undefined
      ? raw.COOKIE_SECURE === 'true'
      : raw.NODE_ENV === 'production',
  email: {
    provider: raw.EMAIL_PROVIDER,
    host: (raw.SMTP_HOST ?? raw.EMAIL_HOST)?.trim() || undefined,
    port: raw.SMTP_PORT ?? raw.EMAIL_PORT ?? 587,
    user: (raw.SMTP_USER ?? raw.EMAIL_USER)?.trim() || undefined,
    pass: (raw.SMTP_PASS ?? raw.EMAIL_PASS)?.trim() || undefined,
    from: raw.EMAIL_FROM,
  },
  sms: {
    provider: raw.SMS_PROVIDER,
    apiKey: raw.SMS_API_KEY?.trim() || undefined,
    senderId: raw.SMS_SENDER_ID?.trim() || undefined,
  },
  firebase: {
    projectId: raw.FIREBASE_PROJECT_ID?.trim() || undefined,
    clientEmail: raw.FIREBASE_CLIENT_EMAIL?.trim() || undefined,
    privateKey: raw.FIREBASE_PRIVATE_KEY
      ? raw.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n').trim()
      : undefined,
  },
  maxResourceFileBytes: raw.MAX_RESOURCE_FILE_BYTES,
  maxMediaFileBytes: raw.MAX_MEDIA_FILE_BYTES,
  uploadRoot:
    raw.UPLOAD_ROOT?.trim() || path.resolve(process.cwd(), 'uploads'),
  stt: {
    provider: raw.STT_PROVIDER,
    groqWhisperModel: raw.STT_GROQ_MODEL,
    geminiModel: raw.STT_GEMINI_MODEL?.trim() || raw.GEMINI_DEFAULT_MODEL,
    ffmpegPath: raw.FFMPEG_PATH?.trim() || undefined,
  },
  ai: {
    defaultProvider: raw.AI_DEFAULT_PROVIDER,
    geminiApiKey: raw.GEMINI_API_KEY?.trim() || undefined,
    defaultModel: raw.GEMINI_DEFAULT_MODEL,
    reasoningModel: raw.GEMINI_REASONING_MODEL,
    groqApiKey: raw.GROQ_API_KEY?.trim() || undefined,
    groqBaseUrl: raw.GROQ_BASE_URL.replace(/\/+$/, ''),
    groqDefaultModel: raw.GROQ_DEFAULT_MODEL,
    groqReasoningModel: raw.GROQ_REASONING_MODEL,
    openrouterApiKey: raw.OPENROUTER_API_KEY?.trim() || undefined,
    openrouterBaseUrl: raw.OPENROUTER_BASE_URL.replace(/\/+$/, ''),
    openrouterDefaultModel: raw.OPENROUTER_DEFAULT_MODEL,
    openrouterReasoningModel: raw.OPENROUTER_REASONING_MODEL,
    allowPaidModels: raw.AI_ALLOW_PAID_MODELS === 'true',
    dailyRequestLimit: raw.AI_DAILY_REQUEST_LIMIT,
    globalDailyRequestLimit: raw.AI_GLOBAL_DAILY_REQUEST_LIMIT,
    dailyBudgetUsd: raw.AI_DAILY_BUDGET_USD,
    monthlyBudgetUsd: raw.AI_MONTHLY_BUDGET_USD,
  },
  logLevel: raw.NODE_ENV === 'test' ? 'silent' : (raw.LOG_LEVEL ?? 'info'),
} as const;
