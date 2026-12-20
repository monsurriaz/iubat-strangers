export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { token?: string } = {},
): Promise<T> {
  const { token, headers, ...rest } = options;
  const mergedHeaders = new Headers(headers);
  if (rest.body !== undefined && !mergedHeaders.has('Content-Type')) {
    mergedHeaders.set('Content-Type', 'application/json');
  }
  if (token) {
    mergedHeaders.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(path, {
    ...rest,
    headers: mergedHeaders,
  });

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const errorObj = (typeof data === 'object' && data !== null ? data : {}) as {
      error?: unknown;
      retryAfterSeconds?: unknown;
    };
    const message =
      typeof errorObj.error === 'string' ? errorObj.error : `Request failed (${response.status})`;
    const retryAfter =
      typeof errorObj.retryAfterSeconds === 'number' ? errorObj.retryAfterSeconds : undefined;
    throw new ApiError(response.status, message, retryAfter);
  }

  return data as T;
}
