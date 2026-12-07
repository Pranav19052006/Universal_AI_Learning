import crypto from 'node:crypto';
import path from 'node:path';
import { ResourceType } from '@prisma/client';
import JSZip from 'jszip';
import { env } from '../config/env';
import { AppError } from './AppError';

export const RESOURCE_UPLOAD_ROOT = path.resolve(
  env.uploadRoot,
  'resources',
);

export interface VerifiedFileSignature {
  resourceType: ResourceType;
  safeExtension: string;
  normalizedMimeType: string;
  checksumSha256: string;
}

export function resolveSafeResourcePath(relativeStoragePath: string): string {
  if (!relativeStoragePath || relativeStoragePath.includes('\0')) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Invalid storage path');
  }
  const normalized = relativeStoragePath.replace(/\\/g, '/');
  if (normalized.startsWith('/') || normalized.includes('..')) {
    throw new AppError(403, 'FORBIDDEN', 'Invalid path traversal attempt blocked');
  }

  const resolved = path.resolve(RESOURCE_UPLOAD_ROOT, normalized);
  if (
    resolved !== RESOURCE_UPLOAD_ROOT &&
    !resolved.startsWith(RESOURCE_UPLOAD_ROOT + path.sep)
  ) {
    throw new AppError(403, 'FORBIDDEN', 'Storage path escapes upload root');
  }
  return resolved;
}

export async function inspectAndValidateUploadedFile(
  buffer: Buffer,
  originalFilename: string,
  declaredMimeType: string,
): Promise<VerifiedFileSignature> {
  if (!buffer || buffer.length === 0) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Uploaded file is empty');
  }

  const checksumSha256 = crypto
    .createHash('sha256')
    .update(buffer)
    .digest('hex');

  const ext = path.extname(originalFilename).toLowerCase();

  // 1. PDF signature: %PDF-
  if (
    buffer.length >= 5 &&
    buffer.subarray(0, 5).toString('ascii') === '%PDF-'
  ) {
    return {
      resourceType: ResourceType.PDF,
      safeExtension: 'pdf',
      normalizedMimeType: 'application/pdf',
      checksumSha256,
    };
  }

  // 2. PNG signature
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return {
      resourceType: ResourceType.IMAGE,
      safeExtension: 'png',
      normalizedMimeType: 'image/png',
      checksumSha256,
    };
  }

  // 3. JPEG signature
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return {
      resourceType: ResourceType.IMAGE,
      safeExtension: 'jpg',
      normalizedMimeType: 'image/jpeg',
      checksumSha256,
    };
  }

  // 4. WEBP signature
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return {
      resourceType: ResourceType.IMAGE,
      safeExtension: 'webp',
      normalizedMimeType: 'image/webp',
      checksumSha256,
    };
  }

  // 5. OOXML ZIP container (DOCX or PPTX): PK\x03\x04
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  ) {
    try {
      const zip = await JSZip.loadAsync(buffer);
      if (zip.file('word/document.xml')) {
        return {
          resourceType: ResourceType.DOCX,
          safeExtension: 'docx',
          normalizedMimeType:
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          checksumSha256,
        };
      }
      if (
        zip.file('ppt/presentation.xml') ||
        Object.keys(zip.files).some((k) => k.startsWith('ppt/slides/slide'))
      ) {
        return {
          resourceType: ResourceType.PPTX,
          safeExtension: 'pptx',
          normalizedMimeType:
            'application/vnd.openxmlformats-officedocument.presentationml.presentation',
          checksumSha256,
        };
      }
    } catch {
      throw new AppError(
        400,
        'VALIDATION_ERROR',
        'Corrupted or unsupported OOXML archive file',
      );
    }
  }

  // 6. TXT file: verify extension/MIME and ensure no binary NUL bytes
  const looksTextual =
    ext === '.txt' ||
    ext === '.md' ||
    declaredMimeType.startsWith('text/plain') ||
    declaredMimeType === 'text/markdown';

  if (looksTextual && !buffer.includes(0x00)) {
    return {
      resourceType: ResourceType.TXT,
      safeExtension: 'txt',
      normalizedMimeType: 'text/plain',
      checksumSha256,
    };
  }

  throw new AppError(
    400,
    'VALIDATION_ERROR',
    'Unsupported file type or signature. Allowed formats: PDF, DOCX, PPTX, TXT, PNG, JPEG, WEBP.',
  );
}

export interface VerifiedMediaSignature {
  mediaKind: 'AUDIO' | 'VIDEO';
  resourceType: ResourceType;
  safeExtension: 'mp3' | 'wav' | 'm4a' | 'mp4' | 'webm' | 'ogg';
  normalizedMimeType: string;
  checksumSha256: string;
}

export function inspectAndValidateLectureMediaFile(
  buffer: Buffer,
  originalFilename: string,
  declaredMimeType: string,
): VerifiedMediaSignature {
  if (!buffer || buffer.length < 12) {
    throw new AppError(400, 'VALIDATION_ERROR', 'Uploaded media file is empty or too small');
  }

  const checksumSha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  const ext = path.extname(originalFilename).toLowerCase();
  const mime = declaredMimeType.toLowerCase();

  // 1. WAV: RIFF....WAVE
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return {
      mediaKind: 'AUDIO',
      resourceType: ResourceType.AUDIO,
      safeExtension: 'wav',
      normalizedMimeType: 'audio/wav',
      checksumSha256,
    };
  }

  // 2. MP3: ID3 tag or MPEG audio frame sync (0xFF 0xE0..0xFF)
  const isId3 = buffer.subarray(0, 3).toString('ascii') === 'ID3';
  const isMp3Sync = buffer[0] === 0xff && (buffer[1]! & 0xe0) === 0xe0;
  if (isId3 || isMp3Sync) {
    return {
      mediaKind: 'AUDIO',
      resourceType: ResourceType.AUDIO,
      safeExtension: 'mp3',
      normalizedMimeType: 'audio/mpeg',
      checksumSha256,
    };
  }

  // 3. ISO Base Media (MP4 or M4A): ....ftyp
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii').toUpperCase();
    const isAudioM4a =
      brand.startsWith('M4A') ||
      brand.startsWith('M4B') ||
      ext === '.m4a' ||
      ext === '.aac' ||
      mime.startsWith('audio/');
    return {
      mediaKind: isAudioM4a ? 'AUDIO' : 'VIDEO',
      resourceType: isAudioM4a ? ResourceType.AUDIO : ResourceType.VIDEO,
      safeExtension: isAudioM4a ? 'm4a' : 'mp4',
      normalizedMimeType: isAudioM4a ? 'audio/mp4' : 'video/mp4',
      checksumSha256,
    };
  }

  // 4. WebM / Matroska EBML header: 0x1A 0x45 0xDF 0xA3
  if (
    buffer[0] === 0x1a &&
    buffer[1] === 0x45 &&
    buffer[2] === 0xdf &&
    buffer[3] === 0xa3
  ) {
    const isAudioWebm = mime.startsWith('audio/') || ext === '.weba' || ext === '.oga';
    return {
      mediaKind: isAudioWebm ? 'AUDIO' : 'VIDEO',
      resourceType: isAudioWebm ? ResourceType.AUDIO : ResourceType.VIDEO,
      safeExtension: 'webm',
      normalizedMimeType: isAudioWebm ? 'audio/webm' : 'video/webm',
      checksumSha256,
    };
  }

  // 5. Ogg container (Browser / Android Opus recording): OggS
  if (buffer.subarray(0, 4).toString('ascii') === 'OggS') {
    return {
      mediaKind: 'AUDIO',
      resourceType: ResourceType.AUDIO,
      safeExtension: 'ogg',
      normalizedMimeType: 'audio/ogg',
      checksumSha256,
    };
  }

  throw new AppError(
    400,
    'VALIDATION_ERROR',
    'Unsupported lecture audio/video signature. Allowed formats: MP3, WAV, M4A, MP4, WebM, OGG.',
  );
}

export function validateExternalLearningUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new AppError(400, 'VALIDATION_ERROR', 'Please provide a valid URL');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Only http:// and https:// URLs are permitted',
    );
  }

  const host = parsed.hostname.toLowerCase();
  const blockedHosts = new Set(['localhost', '127.0.0.1', '::1', '0.0.0.0']);
  if (
    blockedHosts.has(host) ||
    host.endsWith('.local') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    throw new AppError(
      400,
      'VALIDATION_ERROR',
      'Private or local network URLs are not permitted',
    );
  }

  return parsed;
}
