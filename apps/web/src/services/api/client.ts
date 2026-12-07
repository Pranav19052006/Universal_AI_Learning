import {
  sanitizeUserFacingMessage,
  type ApiErrorDetail,
  type ApiErrorResponse,
  type ApiResponse,
  type AuthResponse,
  type HealthCheckData,
} from '@universal-ai-learning/shared';
import { getOrCreateWebDeviceId } from '../../lib/deviceWorkspace';

function resolveWebApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL?.trim();
  if (configured) {
    const clean = configured.replace(/\/+$/, '');
    return clean.endsWith('/api/v1') ? clean : `${clean}/api/v1`;
  }
  if (
    import.meta.env.PROD &&
    typeof window !== 'undefined' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1'
  ) {
    console.error(
      'VITE_API_BASE_URL is not configured for production deployment. Set it in Vercel Environment Variables.',
    );
  }
  return 'http://localhost:5000/api/v1';
}

export const API_BASE_URL = resolveWebApiBaseUrl();

const ACCESS_TOKEN_STORAGE_KEY = 'ual_access_token_v1';
export const AUTH_SESSION_EXPIRED_EVENT = 'ual-auth-session-expired';

let inMemoryAccessToken: string | null = null;
let pendingRefreshPromise: Promise<string | null> | null = null;

export function getStoredAccessToken(): string | null {
  if (inMemoryAccessToken) return inMemoryAccessToken;
  if (typeof window === 'undefined') return null;
  try {
    const token = window.localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY)?.trim() || null;
    inMemoryAccessToken = token;
    return token;
  } catch {
    return null;
  }
}

export function setStoredAccessToken(token: string | null): void {
  inMemoryAccessToken = token?.trim() || null;
  if (typeof window === 'undefined') return;
  try {
    if (inMemoryAccessToken) {
      window.localStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, inMemoryAccessToken);
    } else {
      window.localStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage unavailability in restricted browser contexts.
  }
}

export function clearStoredAccessToken(): void {
  setStoredAccessToken(null);
}

export function checkBackendHealth(): Promise<HealthCheckData> {
  return apiRequest<HealthCheckData>('/health', { method: 'GET' });
}

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: ApiErrorDetail[];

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

export { ApiClientError as ApiError };

function shouldAttemptRefresh(path: string, hadToken: boolean): boolean {
  if (!hadToken) return false;
  return !(
    path.startsWith('/auth/login') ||
    path.startsWith('/auth/register') ||
    path.startsWith('/auth/refresh') ||
    path.startsWith('/auth/logout')
  );
}

async function refreshAccessTokenSingleFlight(): Promise<string | null> {
  if (pendingRefreshPromise) {
    return pendingRefreshPromise;
  }

  pendingRefreshPromise = (async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          'X-Device-Id': getOrCreateWebDeviceId(),
        },
        credentials: 'include',
        body: JSON.stringify({}),
      });

      if (!response.ok) {
        clearStoredAccessToken();
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent(AUTH_SESSION_EXPIRED_EVENT));
        }
        return null;
      }

      const json = (await response.json()) as ApiResponse<AuthResponse> | ApiErrorResponse;
      if (!json.success || !json.data?.tokens?.accessToken) {
        clearStoredAccessToken();
        return null;
      }

      setStoredAccessToken(json.data.tokens.accessToken);
      return json.data.tokens.accessToken;
    } catch {
      return null;
    } finally {
      pendingRefreshPromise = null;
    }
  })();

  return pendingRefreshPromise;
}

export function uploadWithProgress<T>(
  path: string,
  formData: FormData,
  onProgress: (percent: number) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${API_BASE_URL}${path}`);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
    xhr.setRequestHeader('X-Device-Id', getOrCreateWebDeviceId());
    const token = getStoredAccessToken();
    if (token) {
      xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    }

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
            new ApiClientError(
              xhr.status,
              err.error?.code ?? 'INTERNAL_SERVER_ERROR',
              err.error?.message ?? 'Upload failed',
              err.error?.details,
            ),
          );
        }
      } catch {
        reject(new ApiClientError(xhr.status, 'INTERNAL_SERVER_ERROR', 'Upload failed'));
      }
    };

    xhr.onerror = () => {
      reject(
        new ApiClientError(0, 'INTERNAL_SERVER_ERROR', 'Network error during upload'),
      );
    };

    xhr.send(formData);
  });
}

export async function fetchAuthorizedBlob(path: string, retry = true): Promise<Blob> {
  const token = getStoredAccessToken();
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    'X-Device-Id': getOrCreateWebDeviceId(),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    headers,
    credentials: 'include',
  });

  if (response.status === 401 && retry && shouldAttemptRefresh(path, Boolean(token))) {
    const nextToken = await refreshAccessTokenSingleFlight();
    if (nextToken) {
      return fetchAuthorizedBlob(path, false);
    }
  }

  if (!response.ok) {
    throw new ApiClientError(
      response.status,
      'INTERNAL_SERVER_ERROR',
      `Failed to download file (HTTP ${response.status})`,
    );
  }
  return response.blob();
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  allowRetryOn401 = true,
): Promise<T> {
  const { headers, body, ...rest } = options;

  const isFormData = body instanceof FormData;
  const resolvedHeaders = new Headers(headers);
  if (!isFormData && !resolvedHeaders.has('Content-Type')) {
    resolvedHeaders.set('Content-Type', 'application/json');
  }
  resolvedHeaders.set('X-Requested-With', 'XMLHttpRequest');
  if (!resolvedHeaders.has('X-Device-Id')) {
    resolvedHeaders.set('X-Device-Id', getOrCreateWebDeviceId());
  }
  const token = getStoredAccessToken();
  if (token && !resolvedHeaders.has('Authorization')) {
    resolvedHeaders.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...rest,
    headers: resolvedHeaders,
    body,
    credentials: 'include',
  });

  if (
    response.status === 401 &&
    allowRetryOn401 &&
    shouldAttemptRefresh(path, Boolean(token))
  ) {
    const refreshedToken = await refreshAccessTokenSingleFlight();
    if (refreshedToken) {
      return apiRequest<T>(path, options, false);
    }
  }

  return parseResponse<T>(response);
}

async function parseResponse<T>(response: Response): Promise<T> {
  let json: ApiResponse<T> | ApiErrorResponse;
  try {
    json = (await response.json()) as ApiResponse<T> | ApiErrorResponse;
  } catch {
    throw new ApiClientError(
      response.status,
      'INTERNAL_SERVER_ERROR',
      `Server returned HTTP ${response.status} (non-JSON response). Ensure backend server is running at ${API_BASE_URL}.`,
    );
  }
  if (!response.ok || !json.success) {
    const errPayload = json as ApiErrorResponse;
    throw new ApiClientError(
      response.status,
      errPayload.error?.code ?? 'INTERNAL_SERVER_ERROR',
      errPayload.error?.message ?? 'Request failed',
      errPayload.error?.details,
    );
  }
  return json.data;
}
