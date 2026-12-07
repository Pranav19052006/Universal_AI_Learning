import {
  sanitizeUserFacingMessage,
  type ApiErrorResponse,
  type ApiResponse,
  type HealthCheckData,
} from '@universal-ai-learning/shared';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { getOrCreateMobileDeviceId } from './deviceWorkspace';

export const DEVICE_ID_HEADER = 'X-Device-Id';
const SERVER_URL_OVERRIDE_KEY = 'ual_mobile_api_base_override';

let runtimeUrlOverride: string | null = null;

export function normalizeApiBaseUrl(raw: string): string {
  const clean = raw.trim().replace(/\/+$/, '');
  return clean.endsWith('/api/v1') ? clean : `${clean}/api/v1`;
}

export function resolveMobileApiBaseUrl(): string {
  if (runtimeUrlOverride && runtimeUrlOverride.length > 0) {
    return runtimeUrlOverride;
  }

  const configured =
    process.env.EXPO_PUBLIC_API_BASE_URL ??
    (Constants.expoConfig?.extra?.apiBaseUrl as string | undefined);

  if (configured && configured.trim().length > 0) {
    return normalizeApiBaseUrl(configured);
  }

  if (
    (typeof __DEV__ !== 'undefined' && __DEV__) ||
    process.env.NODE_ENV === 'test'
  ) {
    return 'http://10.0.2.2:5000/api/v1';
  }

  throw new Error(
    'EXPO_PUBLIC_API_BASE_URL is required in production Android builds.',
  );
}

export async function hydrateMobileServerUrlOverride(): Promise<string | null> {
  try {
    const saved = await SecureStore.getItemAsync(SERVER_URL_OVERRIDE_KEY);
    if (saved && /^https?:\/\/.+/.test(saved.trim())) {
      runtimeUrlOverride = normalizeApiBaseUrl(saved);
      return runtimeUrlOverride;
    }
  } catch {
    if (typeof globalThis.localStorage !== 'undefined') {
      const saved = globalThis.localStorage.getItem(SERVER_URL_OVERRIDE_KEY);
      if (saved && /^https?:\/\/.+/.test(saved.trim())) {
        runtimeUrlOverride = normalizeApiBaseUrl(saved);
        return runtimeUrlOverride;
      }
    }
  }
  return null;
}

export async function setMobileServerUrlOverride(url: string | null): Promise<string> {
  if (!url || !url.trim()) {
    runtimeUrlOverride = null;
    try {
      await SecureStore.deleteItemAsync(SERVER_URL_OVERRIDE_KEY);
    } catch {
      if (typeof globalThis.localStorage !== 'undefined') {
        globalThis.localStorage.removeItem(SERVER_URL_OVERRIDE_KEY);
      }
    }
    return resolveMobileApiBaseUrl();
  }

  const normalized = normalizeApiBaseUrl(url);
  if (!/^https?:\/\/.+/.test(normalized)) {
    throw new Error('Server URL must start with http:// or https://');
  }
  runtimeUrlOverride = normalized;
  try {
    await SecureStore.setItemAsync(SERVER_URL_OVERRIDE_KEY, normalized);
  } catch {
    if (typeof globalThis.localStorage !== 'undefined') {
      globalThis.localStorage.setItem(SERVER_URL_OVERRIDE_KEY, normalized);
    }
  }
  return normalized;
}

export function getActiveMobileApiBaseUrl(): string {
  return resolveMobileApiBaseUrl();
}

export const API_BASE_URL = resolveMobileApiBaseUrl();

export class MobileApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Array<{ field?: string; issue: string }>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Array<{ field?: string; issue: string }>,
  ) {
    super(sanitizeUserFacingMessage(message, 'Something went wrong. Please try again.'));
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function uploadMobileResourceWithProgress<T>(
  path: string,
  formData: FormData,
  onProgress: (percent: number) => void,
): Promise<T> {
  return getOrCreateMobileDeviceId().then(
    (deviceId) =>
      new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('POST', `${resolveMobileApiBaseUrl()}${path}`);
        xhr.setRequestHeader(DEVICE_ID_HEADER, deviceId);

        xhr.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            onProgress(Math.round((event.loaded / event.total) * 100));
          }
        };

        xhr.onload = () => {
          try {
            const json = JSON.parse(xhr.responseText) as
              | ApiResponse<T>
              | ApiErrorResponse;
            if (xhr.status >= 200 && xhr.status < 300 && json.success) {
              resolve(json.data);
            } else {
              const err = json as ApiErrorResponse;
              reject(
                new MobileApiError(
                  xhr.status,
                  err.error?.code ?? 'INTERNAL_SERVER_ERROR',
                  err.error?.message ?? 'Upload failed',
                  err.error?.details,
                ),
              );
            }
          } catch {
            reject(
              new MobileApiError(xhr.status, 'INTERNAL_SERVER_ERROR', 'Upload failed'),
            );
          }
        };

        xhr.onerror = () => {
          reject(
            new MobileApiError(0, 'INTERNAL_SERVER_ERROR', 'Network error during upload'),
          );
        };

        xhr.send(formData);
      }),
  );
}

export async function mobileApiRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const { headers, body, ...rest } = options;
  if (!runtimeUrlOverride) {
    await hydrateMobileServerUrlOverride();
  }
  const baseUrl = resolveMobileApiBaseUrl();
  const deviceId = await getOrCreateMobileDeviceId();

  const isFormData = body instanceof FormData;
  const resolvedHeaders: Record<string, string> = {
    [DEVICE_ID_HEADER]: deviceId,
    ...(headers as Record<string, string> | undefined),
  };

  if (!isFormData && !resolvedHeaders['Content-Type']) {
    resolvedHeaders['Content-Type'] = 'application/json';
  }

  const response = await fetch(`${baseUrl}${path}`, {
    ...rest,
    headers: resolvedHeaders,
    body,
  });

  return parseMobileResponse<T>(response);
}

export function checkMobileApiHealth(): Promise<HealthCheckData> {
  return mobileApiRequest<HealthCheckData>('/health', { method: 'GET' });
}

async function parseMobileResponse<T>(response: Response): Promise<T> {
  let json: ApiResponse<T> | ApiErrorResponse;
  try {
    json = (await response.json()) as ApiResponse<T> | ApiErrorResponse;
  } catch {
    throw new MobileApiError(
      response.status,
      'INVALID_SERVER_RESPONSE',
      `Server returned HTTP ${response.status} (non-JSON response). Check backend URL.`,
    );
  }
  if (!response.ok || !json.success) {
    const errPayload = json as ApiErrorResponse;
    throw new MobileApiError(
      response.status,
      errPayload.error?.code ?? 'INTERNAL_SERVER_ERROR',
      errPayload.error?.message ?? 'Request failed',
      errPayload.error?.details,
    );
  }
  return json.data;
}
