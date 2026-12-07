import crypto from 'node:crypto';
import {
  type AIProviderId,
  UserRole,
  UserStatus,
} from '@universal-ai-learning/shared';
import type { NextFunction, Request, Response } from 'express';
import { isAllowedOrigin } from '../config/cors';
import { env } from '../config/env';
import { logger } from '../config/logger';
import { authRepository } from '../repositories/auth.repository';
import { resolveSystemDefaultProvider } from '../services/ai/aiCatalog';
import { aiExecutionStorage } from '../services/ai/aiProvider';
import { AppError } from '../utils/AppError';
import { verifyAccessToken } from '../utils/crypto';

export const REFRESH_COOKIE_NAME = 'ual_refresh_token';
export const DEVICE_ID_HEADER = 'X-Device-Id';
const DEVICE_TOKEN_REGEX = /^[a-zA-Z0-9_-]{24,80}$/;

export function deriveDeviceWorkspaceUserId(rawDeviceToken: string): string {
  const digest = crypto
    .createHmac('sha256', env.jwtAccessSecret)
    .update(rawDeviceToken)
    .digest('hex')
    .slice(0, 32);
  return `dev_${digest}`;
}

function extractBearerToken(req: Request): string | null {
  const header = req.header('Authorization');
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) {
    return null;
  }
  return token.trim();
}

function extractProviderPrefs(settings?: {
  activeAiProvider?: string | null;
  activeAiModel?: string | null;
} | null): {
  provider?: AIProviderId;
  model: string | null;
} {
  const savedProvider = settings?.activeAiProvider;
  const provider =
    savedProvider === 'gemini' ||
    savedProvider === 'groq' ||
    savedProvider === 'openrouter'
      ? savedProvider
      : undefined;
  return {
    provider,
    model: settings?.activeAiModel ?? null,
  };
}

function runWithAiContext(
  req: Request,
  userId: string,
  workspacePrefs: { provider?: AIProviderId; model: string | null },
  next: NextFunction,
): void {
  const headerProviderRaw = req.header('X-AI-Provider')?.trim().toLowerCase();
  const effectiveProvider: AIProviderId =
    headerProviderRaw === 'gemini' ||
    headerProviderRaw === 'groq' ||
    headerProviderRaw === 'openrouter'
      ? headerProviderRaw
      : workspacePrefs.provider ?? resolveSystemDefaultProvider();
  const headerModel = req.header('X-AI-Model')?.trim() || null;

  aiExecutionStorage.run(
    {
      userId,
      provider: effectiveProvider,
      model: headerModel ?? workspacePrefs.model,
    },
    () => next(),
  );
}

/**
 * Resolves either an authenticated account via Bearer JWT OR a private
 * per-device workspace via X-Device-Id without blocking instant access.
 * Never assigns a shared anonymous identity across different callers.
 */
export async function resolveDeviceWorkspace(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const bearer = extractBearerToken(req);
    if (bearer) {
      let payload;
      try {
        payload = verifyAccessToken(bearer);
      } catch {
        throw new AppError(
          401,
          'UNAUTHORIZED',
          'Workspace authorization token is invalid or expired',
        );
      }
      const user = await authRepository.findUserById(payload.sub);
      if (!user || user.deletedAt) {
        throw new AppError(401, 'UNAUTHORIZED', 'Workspace no longer exists');
      }
      if (user.status === UserStatus.SUSPENDED) {
        throw new AppError(403, 'FORBIDDEN', 'Account has been suspended');
      }
      req.auth = {
        userId: user.id,
        role: user.role.code as UserRole,
        emailVerified: Boolean(user.emailVerifiedAt),
        mobileVerified: Boolean(user.mobileVerifiedAt),
      };
      runWithAiContext(req, user.id, extractProviderPrefs(user.settings), next);
      return;
    }

    const incomingDeviceId = req.header(DEVICE_ID_HEADER)?.trim();
    const rawDeviceToken =
      incomingDeviceId && DEVICE_TOKEN_REGEX.test(incomingDeviceId)
        ? incomingDeviceId
        : `ephem_${crypto.randomBytes(16).toString('hex')}`;

    if (!incomingDeviceId || !DEVICE_TOKEN_REGEX.test(incomingDeviceId)) {
      res.setHeader(DEVICE_ID_HEADER, rawDeviceToken);
    }

    const workspaceUserId = deriveDeviceWorkspaceUserId(rawDeviceToken);
    let workspacePrefs: { provider?: AIProviderId; model: string | null } = {
      model: null,
    };
    if (!env.databaseUrl) {
      if (!env.isTest) {
        throw new AppError(
          503,
          'DATABASE_UNAVAILABLE',
          'DATABASE_URL is not configured on the server.',
        );
      }
    } else {
      try {
        const wsUser = await authRepository.ensureDeviceWorkspaceUser(workspaceUserId);
        workspacePrefs = extractProviderPrefs(wsUser.settings);
      } catch (dbErr) {
        if (!env.isTest) {
          logger.error(
            {
              requestId: req.requestId,
              reason: dbErr instanceof Error ? dbErr.name : 'DBError',
            },
            'Failed to ensure device workspace in MySQL database',
          );
          throw new AppError(
            503,
            'DATABASE_UNAVAILABLE',
            'Unable to connect to MySQL database to access your workspace.',
          );
        }
      }
    }

    req.auth = {
      userId: workspaceUserId,
      role: UserRole.STUDENT,
      emailVerified: false,
      mobileVerified: false,
    };

    runWithAiContext(req, workspaceUserId, workspacePrefs, next);
  } catch (error) {
    next(error);
  }
}

export async function requireAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication token is required');
    }

    let payload;
    try {
      payload = verifyAccessToken(token);
    } catch {
      throw new AppError(
        401,
        'UNAUTHORIZED',
        'Authentication token is invalid or expired',
      );
    }

    const user = await authRepository.findUserById(payload.sub);
    if (!user || user.deletedAt) {
      throw new AppError(401, 'UNAUTHORIZED', 'Account no longer exists');
    }

    if (user.status === UserStatus.SUSPENDED) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Your account has been suspended. Please contact support.',
      );
    }

    const headerProviderRaw = req.header('X-AI-Provider')?.trim().toLowerCase();
    const savedProvider = user.settings?.activeAiProvider;
    const workspaceProvider: AIProviderId | undefined =
      savedProvider === 'gemini' ||
      savedProvider === 'groq' ||
      savedProvider === 'openrouter'
        ? savedProvider
        : undefined;
    const effectiveProvider: AIProviderId =
      headerProviderRaw === 'gemini' ||
      headerProviderRaw === 'groq' ||
      headerProviderRaw === 'openrouter'
        ? headerProviderRaw
        : workspaceProvider ?? resolveSystemDefaultProvider();
    const headerModel = req.header('X-AI-Model')?.trim() || null;

    req.auth = {
      userId: user.id,
      role: user.role.code as UserRole,
      emailVerified: Boolean(user.emailVerifiedAt),
      mobileVerified: Boolean(user.mobileVerifiedAt),
    };

    aiExecutionStorage.run(
      {
        userId: user.id,
        provider: effectiveProvider,
        model: headerModel ?? user.settings?.activeAiModel ?? null,
      },
      () => next(),
    );
  } catch (error) {
    next(error);
  }
}

export async function optionalAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    next();
    return;
  }
  try {
    const payload = verifyAccessToken(token);
    const user = await authRepository.findUserById(payload.sub);
    if (user && !user.deletedAt && user.status !== UserStatus.SUSPENDED) {
      req.auth = {
        userId: user.id,
        role: user.role.code as UserRole,
        emailVerified: Boolean(user.emailVerifiedAt),
        mobileVerified: Boolean(user.mobileVerifiedAt),
      };
    }
  } catch {
    // Ignore invalid optional tokens on endpoints that allow unauthenticated access
  }
  next();
}

export function requireRoles(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication is required'));
      return;
    }
    if (!allowedRoles.includes(req.auth.role)) {
      next(
        new AppError(
          403,
          'FORBIDDEN',
          'You do not have permission to perform this action',
        ),
      );
      return;
    }
    next();
  };
}

/**
 * Protects cookie-authenticated state-changing endpoints (/auth/refresh, /auth/logout)
 * against cross-site request forgery by validating Origin and custom CSRF header when cookies are present.
 */
export function csrfCookieGuard(
  req: Request,
  _res: Response,
  next: NextFunction,
): void {
  const cookieToken = req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined;
  if (!cookieToken) {
    next();
    return;
  }

  const origin = req.header('Origin');
  if (origin && !isAllowedOrigin(origin)) {
    next(
      new AppError(
        403,
        'FORBIDDEN',
        'Cross-site request blocked by CSRF protection',
      ),
    );
    return;
  }

  const csrfHeader = req.header('X-Requested-With');
  if (!origin && csrfHeader !== 'XMLHttpRequest' && !env.isTest) {
    next(
      new AppError(
        403,
        'FORBIDDEN',
        'Missing CSRF verification header for cookie-authenticated request',
      ),
    );
    return;
  }

  next();
}
