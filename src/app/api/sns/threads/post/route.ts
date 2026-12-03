import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const THREADS_API_BASE_URL = 'https://graph.threads.net/v1.0';
const MAX_TEXT_LENGTH = 500;
// Vercel maxDuration(60秒) に対して安全マージンを確保するためポーリング上限を50秒に設定
const POLL_TIMEOUT_MS = 50_000;
const POLL_INTERVAL_MS = 2_000;
const REQUEST_TIMEOUT_MS = 15_000;

interface ThreadsGraphErrorBody {
  error?: {
    message?: unknown;
    type?: unknown;
    code?: unknown;
    error_subcode?: unknown;
  };
}

interface ThreadsCreateContainerResponse {
  id?: unknown;
}

interface ThreadsContainerStatusResponse {
  id?: unknown;
  status?: unknown;
  error_message?: unknown;
}

interface ThreadsPublishResponse {
  id?: unknown;
}

interface ThreadsPermalinkResponse {
  id?: unknown;
  permalink?: unknown;
}

class ThreadsApiError extends Error {
  readonly status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = 'ThreadsApiError';
    this.status = status;
  }
}

function verifySecret(
  provided: string | null,
  expected: string | undefined
): boolean {
  if (!provided || !expected) {
    return false;
  }
  const providedDigest = crypto
    .createHash('sha256')
    .update(provided, 'utf8')
    .digest();
  const expectedDigest = crypto
    .createHash('sha256')
    .update(expected, 'utf8')
    .digest();
  return crypto.timingSafeEqual(providedDigest, expectedDigest);
}

function redactSecrets(input: string, secrets: Array<string | undefined>): string {
  let output = input;
  for (const secret of secrets) {
    if (!secret) continue;
    if (output.includes(secret)) {
      output = output.split(secret).join('[REDACTED]');
    }
    const encoded = encodeURIComponent(secret);
    if (encoded && encoded !== secret && output.includes(encoded)) {
      output = output.split(encoded).join('[REDACTED]');
    }
  }
  return output;
}

function extractSafeGraphError(
  rawBody: unknown,
  httpStatus: number,
  stepLabel: string,
  secrets: Array<string | undefined>
): string {
  const errObj = (rawBody as ThreadsGraphErrorBody | null)?.error;
  const rawMessage =
    typeof errObj?.message === 'string' && errObj.message.trim().length > 0
      ? errObj.message.trim()
      : `${stepLabel} failed (HTTP ${httpStatus})`;
  return redactSecrets(rawMessage, secrets).slice(0, 300);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchThreadsJson<T>(
  url: string,
  init: RequestInit,
  accessToken: string,
  stepLabel: string,
  secrets: Array<string | undefined>,
  timeoutMs = REQUEST_TIMEOUT_MS
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: {
        ...(init.headers || {}),
        Authorization: `Bearer ${accessToken}`,
      },
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    const rawMsg =
      err instanceof Error ? err.message : `${stepLabel} network error`;
    const safeMsg = redactSecrets(rawMsg, secrets).slice(0, 300);
    throw new ThreadsApiError(`${stepLabel} request failed: ${safeMsg}`, 502);
  }

  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }

  if (!response.ok) {
    const safeMsg = extractSafeGraphError(
      data,
      response.status,
      stepLabel,
      secrets
    );
    throw new ThreadsApiError(safeMsg, 502);
  }

  if (!data || typeof data !== 'object') {
    throw new ThreadsApiError(
      `${stepLabel} returned an unexpected response`,
      502
    );
  }

  return data as T;
}

async function waitForContainerFinished(
  creationId: string,
  accessToken: string,
  secrets: Array<string | undefined>
): Promise<void> {
  const statusUrl = `${THREADS_API_BASE_URL}/${encodeURIComponent(creationId)}?fields=status,error_message`;
  const deadline = Date.now() + POLL_TIMEOUT_MS;

  while (true) {
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      throw new ThreadsApiError(
        'Timed out waiting for Threads media container to finish processing',
        504
      );
    }

    const statusData = await fetchThreadsJson<ThreadsContainerStatusResponse>(
      statusUrl,
      { method: 'GET' },
      accessToken,
      'Threads container status check',
      secrets,
      Math.min(REQUEST_TIMEOUT_MS, Math.max(1_000, remainingMs))
    );

    const status =
      typeof statusData.status === 'string'
        ? statusData.status.toUpperCase()
        : '';

    if (status === 'FINISHED') {
      return;
    }

    if (status === 'ERROR' || status === 'EXPIRED') {
      const detail =
        typeof statusData.error_message === 'string' &&
        statusData.error_message.trim().length > 0
          ? redactSecrets(statusData.error_message.trim(), secrets).slice(
              0,
              200
            )
          : `Container status is ${status}`;
      throw new ThreadsApiError(
        `Threads container processing failed (${status}): ${detail}`,
        502
      );
    }

    const waitMs = Math.min(POLL_INTERVAL_MS, deadline - Date.now());
    if (waitMs <= 0) {
      throw new ThreadsApiError(
        'Timed out waiting for Threads media container to finish processing',
        504
      );
    }
    await sleep(waitMs);
  }
}

/**
 * Threads テキスト投稿 API (POST /api/sns/threads/post)
 * - 認証: x-sns-secret ヘッダと環境変数 SNS_POST_SECRET の一致を検証
 * - Graph Threads API でコンテナ作成 → FINISHED ポーリング → 公開 → permalink 取得
 */
export async function POST(req: NextRequest) {
  const expectedSecret = process.env.SNS_POST_SECRET;
  const providedSecret = req.headers.get('x-sns-secret');

  if (!verifySecret(providedSecret, expectedSecret)) {
    return NextResponse.json(
      { ok: false, error: 'Unauthorized' },
      { status: 401 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON body' },
      { status: 400 }
    );
  }

  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return NextResponse.json(
      { ok: false, error: 'Request body must be a JSON object' },
      { status: 400 }
    );
  }

  const rawText = (body as Record<string, unknown>).text;
  if (typeof rawText !== 'string') {
    return NextResponse.json(
      { ok: false, error: 'text must be a string' },
      { status: 400 }
    );
  }

  const text = rawText.trim();
  if (text.length === 0) {
    return NextResponse.json(
      { ok: false, error: 'text must not be empty' },
      { status: 400 }
    );
  }

  if (Array.from(text).length > MAX_TEXT_LENGTH) {
    return NextResponse.json(
      {
        ok: false,
        error: `text must be ${MAX_TEXT_LENGTH} characters or fewer`,
      },
      { status: 400 }
    );
  }

  const accessToken = process.env.THREADS_ACCESS_TOKEN?.trim();
  const userId = process.env.THREADS_USER_ID?.trim();
  const secrets = [accessToken, expectedSecret, providedSecret ?? undefined];

  if (!accessToken || !userId) {
    return NextResponse.json(
      { ok: false, error: 'Threads API credentials are not configured' },
      { status: 500 }
    );
  }

  const encodedUserId = encodeURIComponent(userId);

  try {
    // 1. テキストコンテナ作成
    const createBody = new URLSearchParams({
      media_type: 'TEXT',
      text,
    });
    const containerRes = await fetchThreadsJson<ThreadsCreateContainerResponse>(
      `${THREADS_API_BASE_URL}/${encodedUserId}/threads`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: createBody.toString(),
      },
      accessToken,
      'Threads container creation',
      secrets
    );

    const creationId =
      typeof containerRes.id === 'string' && containerRes.id.trim().length > 0
        ? containerRes.id.trim()
        : '';
    if (!creationId) {
      throw new ThreadsApiError(
        'Threads container creation did not return a creation_id',
        502
      );
    }

    // 2. status が FINISHED になるまでポーリング（最大60秒）
    await waitForContainerFinished(creationId, accessToken, secrets);

    // 3. コンテナを公開して media id を取得
    const publishBody = new URLSearchParams({
      creation_id: creationId,
    });
    const publishRes = await fetchThreadsJson<ThreadsPublishResponse>(
      `${THREADS_API_BASE_URL}/${encodedUserId}/threads_publish`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: publishBody.toString(),
      },
      accessToken,
      'Threads publish',
      secrets
    );

    const mediaId =
      typeof publishRes.id === 'string' && publishRes.id.trim().length > 0
        ? publishRes.id.trim()
        : '';
    if (!mediaId) {
      throw new ThreadsApiError(
        'Threads publish did not return a media id',
        502
      );
    }

    // 4. permalink を取得
    const permalinkRes = await fetchThreadsJson<ThreadsPermalinkResponse>(
      `${THREADS_API_BASE_URL}/${encodeURIComponent(mediaId)}?fields=permalink`,
      { method: 'GET' },
      accessToken,
      'Threads permalink retrieval',
      secrets
    );

    const permalink =
      typeof permalinkRes.permalink === 'string' &&
      permalinkRes.permalink.trim().length > 0
        ? permalinkRes.permalink.trim()
        : '';
    if (!permalink) {
      throw new ThreadsApiError(
        'Threads permalink retrieval did not return a permalink',
        502
      );
    }

    return NextResponse.json(
      {
        ok: true,
        id: mediaId,
        permalink,
      },
      { status: 200 }
    );
  } catch (err) {
    const status = err instanceof ThreadsApiError ? err.status : 500;
    const rawMessage =
      err instanceof Error ? err.message : 'Failed to publish Threads post';
    const safeMessage = redactSecrets(rawMessage, secrets).slice(0, 300);

    console.error(`[Threads Post API] Error (${status}): ${safeMessage}`);

    return NextResponse.json(
      { ok: false, error: safeMessage },
      { status }
    );
  }
}
