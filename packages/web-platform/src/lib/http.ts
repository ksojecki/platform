import type { ApiErrorResponse } from '@ksojecki/platform-shared/contracts';

export const JSON_HEADERS = {
  'Content-Type': 'application/json',
};

export class HttpError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

export function isHttpError(error: unknown): error is HttpError {
  return error instanceof HttpError;
}

export async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await request(url, init);
  return await response.json();
}

export async function requestNoContent(url: string, init: RequestInit = {}): Promise<void> {
  await request(url, init);
}

function requestJsonBody<T>(method: string, url: string, body?: unknown): Promise<T> {
  return requestJson<T>(url, {
    method,
    ...(body === undefined ? {} : { headers: JSON_HEADERS, body: JSON.stringify(body) }),
  });
}

export function postJson<T>(url: string, body?: unknown): Promise<T> {
  return requestJsonBody<T>('POST', url, body);
}

export function patchJson<T>(url: string, body?: unknown): Promise<T> {
  return requestJsonBody<T>('PATCH', url, body);
}

export function putJson<T>(url: string, body?: unknown): Promise<T> {
  return requestJsonBody<T>('PUT', url, body);
}

export function deleteJson<T>(url: string, body?: unknown): Promise<T> {
  return requestJsonBody<T>('DELETE', url, body);
}

async function request(url: string, init: RequestInit): Promise<Response> {
  const response = await fetch(url, {
    credentials: 'include',
    ...init,
  });

  if (!response.ok) {
    const parsed = await parseErrorDetails(response);
    throw new HttpError(parsed.message, response.status, parsed.code);
  }

  return response;
}

export async function parseErrorDetails(
  response: Response,
): Promise<{ message: string; code?: string }> {
  try {
    const error = await response.json();

    if (hasErrorMessage(error)) {
      return {
        message: error.message,
        code: typeof error.code === 'string' ? error.code : undefined,
      };
    }
  } catch {
    return { message: 'Unexpected server error.' };
  }

  return { message: 'Unexpected server error.' };
}

export async function parseErrorMessage(response: Response): Promise<string> {
  const { message } = await parseErrorDetails(response);
  return message;
}

function hasErrorMessage(value: unknown): value is ApiErrorResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    'message' in value &&
    typeof value.message === 'string' &&
    value.message.length > 0
  );
}
