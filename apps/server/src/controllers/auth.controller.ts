import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';
import { REFRESH_COOKIE_NAME } from '../middleware/auth';
import { authService, type RequestMeta } from '../services/auth.service';
import { sendSuccess } from '../utils/apiResponse';

function extractMeta(req: Request): RequestMeta {
  return {
    ipAddress: req.ip,
    userAgent: req.header('User-Agent'),
  };
}

function setRefreshCookie(
  res: Response,
  refreshToken: string,
  expiresAt: Date,
): void {
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSecure ? 'none' : 'lax',
    path: `${env.apiPrefix}/auth`,
    expires: expiresAt,
  });
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: env.cookieSecure ? 'none' : 'lax',
    path: `${env.apiPrefix}/auth`,
  });
}

export async function registerController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await authService.register(req.body, extractMeta(req));
    if (req.body.platform !== 'ANDROID') {
      setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
    }
    sendSuccess(req, res, result.auth, 201);
  } catch (error) {
    next(error);
  }
}

export async function loginController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await authService.login(req.body, extractMeta(req));
    if (req.body.platform !== 'ANDROID') {
      setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
    }
    sendSuccess(req, res, result.auth, 200);
  } catch (error) {
    next(error);
  }
}

export async function refreshController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const rawRefreshToken =
      (req.body?.refreshToken as string | undefined) ??
      (req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined);

    const result = await authService.refresh(rawRefreshToken, extractMeta(req));

    if (!req.body?.refreshToken) {
      setRefreshCookie(res, result.refreshToken, result.refreshExpiresAt);
    }
    sendSuccess(req, res, result.auth, 200);
  } catch (error) {
    clearRefreshCookie(res);
    next(error);
  }
}

export async function logoutController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const rawRefreshToken =
      (req.body?.refreshToken as string | undefined) ??
      (req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined);

    await authService.logout(
      {
        rawRefreshToken,
        userId: req.auth?.userId,
        allDevices: Boolean(req.body?.allDevices),
      },
      extractMeta(req),
    );

    clearRefreshCookie(res);
    sendSuccess(req, res, { message: 'Signed out successfully.' }, 200);
  } catch (error) {
    next(error);
  }
}

export async function verifyEmailController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await authService.verifyEmail(
      req.body.token,
      extractMeta(req),
    );
    sendSuccess(req, res, result, 200);
  } catch (error) {
    next(error);
  }
}

export async function resendEmailVerificationController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await authService.resendEmailVerification(
      {
        userId: req.auth?.userId,
        email: req.body?.email,
      },
      extractMeta(req),
    );
    sendSuccess(req, res, result, 200);
  } catch (error) {
    next(error);
  }
}

export async function sendOtpController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await authService.sendMobileOtp(
      {
        userId: req.auth?.userId,
        countryCode: req.body?.countryCode,
        mobileNumber: req.body?.mobileNumber,
      },
      extractMeta(req),
    );
    sendSuccess(req, res, result, 200);
  } catch (error) {
    next(error);
  }
}

export async function verifyOtpController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await authService.verifyMobileOtp(
      {
        otp: req.body.otp,
        userId: req.auth?.userId,
        countryCode: req.body?.countryCode,
        mobileNumber: req.body?.mobileNumber,
      },
      extractMeta(req),
    );
    sendSuccess(req, res, result, 200);
  } catch (error) {
    next(error);
  }
}

export async function forgotPasswordController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await authService.forgotPassword(
      req.body.email,
      extractMeta(req),
    );
    sendSuccess(req, res, result, 200);
  } catch (error) {
    next(error);
  }
}

export async function resetPasswordController(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const result = await authService.resetPassword(
      {
        token: req.body.token,
        newPassword: req.body.newPassword,
      },
      extractMeta(req),
    );
    clearRefreshCookie(res);
    sendSuccess(req, res, result, 200);
  } catch (error) {
    next(error);
  }
}
