import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { AuditStatus } from '@prisma/client';
import type {
  ChangePasswordRequest,
  DashboardSummaryData,
  LearnerCategory,
  UpdateProfileRequest,
  UpdateUserSettingsRequest,
  User,
  UserProfileSummary,
  UserSettingsDTO,
} from '@universal-ai-learning/shared';
import { env } from '../config/env';
import { detectImageExtensionFromMagicBytes } from '../middleware/upload';
import { authRepository } from '../repositories/auth.repository';
import { userRepository } from '../repositories/user.repository';
import { AppError } from '../utils/AppError';
import { hashPassword, verifyPassword } from '../utils/crypto';
import { mapProfileDto, mapUserDto, type RequestMeta } from './auth.service';

export const AVATAR_UPLOAD_DIR = path.resolve(env.uploadRoot, 'avatars');

export class UserService {
  async getMe(userId: string): Promise<{
    user: User;
    profile: UserProfileSummary | null;
  }> {
    const record = await userRepository.findById(userId);
    if (!record) {
      throw new AppError(404, 'NOT_FOUND', 'User account not found');
    }
    return {
      user: mapUserDto(record),
      profile: mapProfileDto(record),
    };
  }

  async updateMe(
    userId: string,
    input: UpdateProfileRequest,
    meta: RequestMeta,
  ): Promise<{
    user: User;
    profile: UserProfileSummary | null;
  }> {
    const existing = await userRepository.findById(userId);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'User account not found');
    }

    const currentProfile = mapProfileDto(existing);
    const mergedPrefs = input.learningPreferences
      ? {
          preferredPace:
            input.learningPreferences.preferredPace ??
            currentProfile?.learningPreferences.preferredPace ??
            'BALANCED',
          preferredMode:
            input.learningPreferences.preferredMode ??
            currentProfile?.learningPreferences.preferredMode ??
            'MIXED',
          dailyReminderEnabled:
            input.learningPreferences.dailyReminderEnabled ??
            currentProfile?.learningPreferences.dailyReminderEnabled ??
            true,
          targetCompletionDate:
            input.learningPreferences.targetCompletionDate !== undefined
              ? input.learningPreferences.targetCompletionDate
              : (currentProfile?.learningPreferences.targetCompletionDate ?? null),
        }
      : undefined;

    const updated = await userRepository.updateProfile(
      userId,
      input,
      mergedPrefs,
    );

    await authRepository.recordAuditEvent({
      userId,
      action: 'PROFILE_UPDATED',
      resourceType: 'USER_PROFILE',
      resourceId: updated.profile?.id,
      status: AuditStatus.SUCCESS,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      user: mapUserDto(updated),
      profile: mapProfileDto(updated),
    };
  }

  async uploadProfileImage(
    userId: string,
    file: Express.Multer.File | undefined,
    meta: RequestMeta,
  ): Promise<{ avatarUrl: string; profile: UserProfileSummary | null }> {
    if (!file || !file.buffer) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Profile image file is required');
    }

    const ext = detectImageExtensionFromMagicBytes(file.buffer);
    if (!ext) {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Uploaded file does not match a valid PNG, JPEG, or WEBP image signature',
      );
    }

    await fs.mkdir(AVATAR_UPLOAD_DIR, { recursive: true });
    const filename = `${userId}-${crypto.randomUUID()}.${ext}`;
    const targetPath = path.join(AVATAR_UPLOAD_DIR, filename);
    await fs.writeFile(targetPath, file.buffer);

    const avatarUrl = `/uploads/avatars/${filename}`;
    const updated = await userRepository.updateAvatarUrl(userId, avatarUrl);

    await authRepository.recordAuditEvent({
      userId,
      action: 'PROFILE_IMAGE_UPDATED',
      resourceType: 'USER_PROFILE',
      resourceId: updated.profile?.id,
      status: AuditStatus.SUCCESS,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      avatarUrl,
      profile: mapProfileDto(updated),
    };
  }

  async changePassword(
    userId: string,
    input: ChangePasswordRequest,
    meta: RequestMeta,
  ): Promise<{ message: string }> {
    const user = await userRepository.findById(userId);
    if (!user || !user.passwordHash) {
      throw new AppError(404, 'NOT_FOUND', 'User account not found');
    }

    const matches = await verifyPassword(input.currentPassword, user.passwordHash);
    if (!matches) {
      await authRepository.recordAuditEvent({
        userId,
        action: 'PASSWORD_CHANGE_FAILED',
        resourceType: 'USER',
        resourceId: userId,
        status: AuditStatus.FAILURE,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
      });
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Current password is incorrect',
        [{ field: 'currentPassword', issue: 'Incorrect current password' }],
      );
    }

    const newHash = await hashPassword(input.newPassword);
    await userRepository.updatePasswordAndRevokeOtherSessions(userId, newHash);

    await authRepository.recordAuditEvent({
      userId,
      action: 'PASSWORD_CHANGED',
      resourceType: 'USER',
      resourceId: userId,
      status: AuditStatus.SUCCESS,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
    });

    return {
      message:
        'Password updated successfully. Please sign in again on your devices.',
    };
  }

  async getSettings(userId: string): Promise<UserSettingsDTO> {
    const s = await userRepository.getOrCreateSettings(userId);
    return {
      reducedMotion: s.reducedMotion,
      themePreference: s.themePreference,
      emailNotifications: s.emailNotifications,
      pushNotifications: s.pushNotifications,
      studyReminders: s.studyReminders,
      quietHoursStart: s.quietHoursStart,
      quietHoursEnd: s.quietHoursEnd,
    };
  }

  async updateSettings(
    userId: string,
    input: UpdateUserSettingsRequest,
  ): Promise<UserSettingsDTO> {
    const s = await userRepository.updateSettings(userId, input);
    return {
      reducedMotion: s.reducedMotion,
      themePreference: s.themePreference,
      emailNotifications: s.emailNotifications,
      pushNotifications: s.pushNotifications,
      studyReminders: s.studyReminders,
      quietHoursStart: s.quietHoursStart,
      quietHoursEnd: s.quietHoursEnd,
    };
  }

  async getDashboard(userId: string): Promise<DashboardSummaryData> {
    const raw = await userRepository.getDashboardData(userId);
    const accuracies = raw.recentTestAttempts
      .map((a) => (a.accuracyPercent !== null ? Number(a.accuracyPercent) : null))
      .filter((v): v is number => v !== null);

    const avgAccuracy =
      accuracies.length > 0
        ? Number(
            (
              accuracies.reduce((sum, n) => sum + n, 0) / accuracies.length
            ).toFixed(1),
          )
        : null;

    return {
      activeStudyPlans: raw.activeStudyPlans.map((p) => ({
        id: p.id,
        title: p.title,
        dailyTargetMinutes: p.dailyTargetMinutes,
        targetDate: p.targetDate.toISOString(),
        status: p.status,
      })),
      recentPracticeSessions: raw.recentPracticeSessions.map((s) => ({
        id: s.id,
        sessionType: s.sessionType,
        totalQuestions: s.totalQuestions,
        correctCount: s.correctCount,
        score: Number(s.score),
        startedAt: s.startedAt.toISOString(),
      })),
      recentTestAttempts: raw.recentTestAttempts.map((a) => ({
        id: a.id,
        title: a.title,
        status: a.status,
        totalScore: a.totalScore !== null ? Number(a.totalScore) : null,
        maxScore: Number(a.maxScore),
        accuracyPercent:
          a.accuracyPercent !== null ? Number(a.accuracyPercent) : null,
        startedAt: a.startedAt.toISOString(),
      })),
      unreadNotificationCount: raw.unreadNotificationCount,
      stats: {
        totalPracticeSessions: raw.totalPracticeSessions,
        totalTestAttempts: raw.totalTestAttempts,
        averageAccuracyPercent: avgAccuracy,
      },
      upcomingExams: raw.upcomingExams.map((e) => ({
        id: e.id,
        code: e.code,
        name: e.name,
        category: e.category as LearnerCategory,
        durationMinutes: e.durationMinutes,
        totalMarks: Number(e.totalMarks),
      })),
    };
  }

  async getNotifications(userId: string) {
    const items = await userRepository.listNotifications(userId);
    return items.map((n) => ({
      id: n.id,
      category: n.category,
      title: n.title,
      body: n.body,
      deepLink: n.deepLink,
      isRead: n.isRead,
      createdAt: n.createdAt.toISOString(),
    }));
  }
}

export const userService = new UserService();
