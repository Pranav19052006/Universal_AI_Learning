import {
  AccountStatus,
  AuditStatus,
  ClientPlatform,
  OtpPurpose,
  Prisma,
  RoleCode,
} from '@prisma/client';
import { prisma } from '../config/database';

export const userWithRelationsInclude = {
  role: true,
  profile: true,
  settings: true,
} as const;

export type UserWithRelations = Prisma.UserGetPayload<{
  include: typeof userWithRelationsInclude;
}>;

export class AuthRepository {
  async ensureStudentRole() {
    return prisma.role.upsert({
      where: { code: RoleCode.STUDENT },
      update: {},
      create: {
        code: RoleCode.STUDENT,
        name: 'Student',
        description: 'Default learner account role.',
      },
    });
  }

  async findUserById(userId: string): Promise<UserWithRelations | null> {
    return prisma.user.findUnique({
      where: { id: userId },
      include: userWithRelationsInclude,
    });
  }

  async findUserByEmail(email: string): Promise<UserWithRelations | null> {
    return prisma.user.findUnique({
      where: { email },
      include: userWithRelationsInclude,
    });
  }

  async findUserByMobile(
    mobileNumber: string,
  ): Promise<UserWithRelations | null> {
    return prisma.user.findUnique({
      where: { mobileNumber },
      include: userWithRelationsInclude,
    });
  }

  async findUserByIdentifier(
    identifier: string,
  ): Promise<UserWithRelations | null> {
    if (identifier.includes('@')) {
      return this.findUserByEmail(identifier.toLowerCase());
    }
    const normalized = identifier.replace(/[\s-]/g, '');
    return prisma.user.findFirst({
      where: {
        OR: [
          { mobileNumber: normalized },
          { mobileNumber: { endsWith: normalized } },
        ],
        deletedAt: null,
      },
      include: userWithRelationsInclude,
    });
  }

  async createUserWithProfile(params: {
    email: string;
    countryCode: string;
    mobileNumber: string;
    passwordHash: string;
    fullName: string;
    roleId: string;
  }): Promise<UserWithRelations> {
    return prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: params.email,
          countryCode: params.countryCode,
          mobileNumber: params.mobileNumber,
          passwordHash: params.passwordHash,
          roleId: params.roleId,
          status: AccountStatus.PENDING,
          acceptedTermsAt: new Date(),
          profile: {
            create: {
              fullName: params.fullName,
              preferredLanguage: 'English',
              learningInterestsJson: [],
              learningPreferencesJson: {
                preferredPace: 'BALANCED',
                preferredMode: 'MIXED',
                dailyReminderEnabled: true,
              },
            },
          },
          settings: {
            create: {},
          },
        },
        include: userWithRelationsInclude,
      });

      return user;
    });
  }

  async updateLastLogin(userId: string): Promise<void> {
    await prisma.user.update({
      where: { id: userId },
      data: { lastLoginAt: new Date() },
    });
  }

  async createSession(params: {
    userId: string;
    familyId: string;
    refreshTokenHash: string;
    platform: ClientPlatform;
    deviceName?: string;
    ipAddress?: string;
    userAgent?: string;
    expiresAt: Date;
  }) {
    return prisma.userSession.create({
      data: params,
    });
  }

  async findSessionByTokenHash(refreshTokenHash: string) {
    return prisma.userSession.findUnique({
      where: { refreshTokenHash },
    });
  }

  async rotateSession(params: {
    oldSessionId: string;
    userId: string;
    familyId: string;
    newRefreshTokenHash: string;
    platform: ClientPlatform;
    deviceName?: string;
    ipAddress?: string;
    userAgent?: string;
    expiresAt: Date;
  }) {
    return prisma.$transaction(async (tx) => {
      const nextSession = await tx.userSession.create({
        data: {
          userId: params.userId,
          familyId: params.familyId,
          refreshTokenHash: params.newRefreshTokenHash,
          platform: params.platform,
          deviceName: params.deviceName,
          ipAddress: params.ipAddress,
          userAgent: params.userAgent,
          expiresAt: params.expiresAt,
        },
      });

      await tx.userSession.update({
        where: { id: params.oldSessionId },
        data: {
          revokedAt: new Date(),
          replacedBySessionId: nextSession.id,
        },
      });

      return nextSession;
    });
  }

  async revokeSessionById(sessionId: string): Promise<void> {
    await prisma.userSession.updateMany({
      where: { id: sessionId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async revokeSessionFamily(familyId: string): Promise<void> {
    await prisma.userSession.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async revokeAllUserSessions(userId: string): Promise<void> {
    await prisma.userSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async getLatestEmailVerificationToken(userId: string) {
    return prisma.verificationToken.findFirst({
      where: { userId, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createEmailVerificationToken(params: {
    userId: string;
    email: string;
    tokenHash: string;
    expiresAt: Date;
  }) {
    return prisma.$transaction(async (tx) => {
      await tx.verificationToken.updateMany({
        where: { userId: params.userId, consumedAt: null },
        data: { consumedAt: new Date() },
      });

      return tx.verificationToken.create({
        data: params,
      });
    });
  }

  async findEmailVerificationByHash(tokenHash: string) {
    return prisma.verificationToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });
  }

  async markEmailVerified(tokenId: string, userId: string): Promise<void> {
    await prisma.$transaction(async (tx) => {
      await tx.verificationToken.update({
        where: { id: tokenId },
        data: { consumedAt: new Date() },
      });

      await tx.user.update({
        where: { id: userId },
        data: {
          emailVerifiedAt: new Date(),
          status: AccountStatus.ACTIVE,
        },
      });
    });
  }

  async getLatestOtpRecord(userId: string, purpose: OtpPurpose) {
    return prisma.otpRecord.findFirst({
      where: { userId, purpose, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createOtpRecord(params: {
    userId: string;
    mobileNumber: string;
    purpose: OtpPurpose;
    codeHash: string;
    expiresAt: Date;
  }) {
    return prisma.$transaction(async (tx) => {
      await tx.otpRecord.updateMany({
        where: {
          userId: params.userId,
          purpose: params.purpose,
          consumedAt: null,
        },
        data: { consumedAt: new Date() },
      });

      return tx.otpRecord.create({
        data: params,
      });
    });
  }

  async incrementOtpAttempts(otpId: string): Promise<number> {
    const updated = await prisma.otpRecord.update({
      where: { id: otpId },
      data: { attempts: { increment: 1 } },
    });
    return updated.attempts;
  }

  async consumeOtpAndVerifyMobile(otpId: string, userId: string): Promise<void> {
    await prisma.$transaction(async (tx) => {
      await tx.otpRecord.update({
        where: { id: otpId },
        data: { consumedAt: new Date() },
      });

      await tx.user.update({
        where: { id: userId },
        data: {
          mobileVerifiedAt: new Date(),
          status: AccountStatus.ACTIVE,
        },
      });
    });
  }

  async createPasswordResetToken(params: {
    userId: string;
    tokenHash: string;
    expiresAt: Date;
  }) {
    return prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.updateMany({
        where: { userId: params.userId, consumedAt: null },
        data: { consumedAt: new Date() },
      });

      return tx.passwordResetToken.create({
        data: params,
      });
    });
  }

  async findPasswordResetTokenByHash(tokenHash: string) {
    return prisma.passwordResetToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });
  }

  async consumePasswordResetAndRevokeSessions(params: {
    resetTokenId: string;
    userId: string;
    newPasswordHash: string;
  }): Promise<void> {
    await prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.update({
        where: { id: params.resetTokenId },
        data: { consumedAt: new Date() },
      });

      await tx.user.update({
        where: { id: params.userId },
        data: { passwordHash: params.newPasswordHash },
      });

      await tx.userSession.updateMany({
        where: { userId: params.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });
  }

  private readonly pendingDeviceCreates = new Map<
    string,
    Promise<UserWithRelations>
  >();

  async ensureDeviceWorkspaceUser(workspaceUserId: string): Promise<UserWithRelations> {
    const existing = await prisma.user.findUnique({
      where: { id: workspaceUserId },
      include: userWithRelationsInclude,
    });
    if (existing) {
      return existing;
    }

    const inFlight = this.pendingDeviceCreates.get(workspaceUserId);
    if (inFlight) {
      return inFlight;
    }

    const promise = (async () => {
      const role = await this.ensureStudentRole();
      try {
        return await prisma.user.create({
          data: {
            id: workspaceUserId,
            roleId: role.id,
            status: AccountStatus.ACTIVE,
            acceptedTermsAt: new Date(),
            profile: {
              create: {
                fullName: 'Guest Learner',
                preferredLanguage: 'English',
                learningInterestsJson: [],
                learningPreferencesJson: {
                  preferredPace: 'BALANCED',
                  preferredMode: 'MIXED',
                  dailyReminderEnabled: true,
                },
              },
            },
            settings: {
              create: {},
            },
          },
          include: userWithRelationsInclude,
        });
      } catch {
        const retry = await prisma.user.findUnique({
          where: { id: workspaceUserId },
          include: userWithRelationsInclude,
        });
        if (retry) return retry;
        throw new Error('Failed to initialise device workspace user.');
      } finally {
        this.pendingDeviceCreates.delete(workspaceUserId);
      }
    })();

    this.pendingDeviceCreates.set(workspaceUserId, promise);
    return promise;
  }

  async recordAuditEvent(params: {
    userId?: string;
    action: string;
    resourceType: string;
    resourceId?: string;
    status?: AuditStatus;
    ipAddress?: string;
    userAgent?: string;
    metadataJson?: Prisma.InputJsonValue;
  }): Promise<void> {
    try {
      let validUserId: string | undefined;
      if (params.userId) {
        const userRow = await prisma.user.findUnique({
          where: { id: params.userId },
          select: { id: true },
        });
        validUserId = userRow?.id;
      }

      await prisma.auditEvent.create({
        data: {
          userId: validUserId,
          action: params.action,
          resourceType: params.resourceType,
          resourceId: params.resourceId,
          status: params.status ?? AuditStatus.SUCCESS,
          ipAddress: params.ipAddress,
          userAgent: params.userAgent?.slice(0, 255),
          metadataJson: params.metadataJson,
        },
      });
    } catch {
      // Never crash primary request if audit write fails
    }
  }
}

export const authRepository = new AuthRepository();
