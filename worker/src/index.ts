import {
  GEMINI_API_BASE,
  buildGeminiPayload,
  parseGeminiAnalysisResponse,
  type GeminiGenerateResponse,
} from './gemini';
import type { AnalysisResult, CompanyProfile, EntityType } from './types';

export interface Env {
  GEMINI_API_KEY: string;
  GEMINI_MODEL?: string;
  ALLOWED_ORIGIN?: string;
  FIREBASE_PROJECT_ID: string;
  DB: D1Database;
}

export interface AuthenticatedUser {
  uid: string;
  email: string;
}

interface UserRow {
  uid: string;
  email: string;
  credits: number;
}

interface GoogleJwk extends JsonWebKey {
  kid: string;
  alg?: string;
  use?: string;
}

interface JwksResponse {
  keys?: GoogleJwk[];
}

interface FirebaseJwtHeader {
  alg?: string;
  kid?: string;
}

interface FirebaseJwtPayload {
  iss?: string;
  aud?: string;
  sub?: string;
  email?: string;
  exp?: number;
  iat?: number;
  auth_time?: number;
}

const MAX_PDF_BYTES = 20 * 1024 * 1024; // 20 MB
const VALID_ENTITY_TYPES: ReadonlySet<EntityType> = new Set([
  'Manufacturer',
  'Service Provider',
  'Trader',
]);

const DEFAULT_PRIMARY_MODEL = 'gemini-3.5-flash-lite';
const FALLBACK_MODELS = ['gemini-3.6-flash', 'gemini-3.1-flash-lite'] as const;
const RETRY_DELAYS_MS = [1000, 2000] as const;

const FIREBASE_JWKS_URL =
  'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const DEFAULT_JWKS_TTL_MS = 60 * 60 * 1000; // 1 hour fallback

let cachedJwks: Map<string, GoogleJwk> | null = null;
let cachedJwksExpiresAt = 0;

class HttpRequestError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function corsHeaders(env: Env, request: Request): Record<string, string> {
  const configured = env.ALLOWED_ORIGIN?.trim();
  const origin = request.headers.get('Origin');
  const allowOrigin = configured && configured !== '*' ? configured : origin || '*';

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
  };
}

function jsonResponse(
  body: unknown,
  status: number,
  headers: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...headers,
    },
  });
}

function base64UrlToUint8Array(input: string): Uint8Array {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLength = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLength);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const bytes = base64UrlToUint8Array(segment);
  const json = new TextDecoder().decode(bytes);
  return JSON.parse(json) as T;
}

function parseCacheMaxAgeMs(cacheControl: string | null): number {
  if (!cacheControl) return DEFAULT_JWKS_TTL_MS;
  const match = cacheControl.match(/max-age=(\d+)/i);
  if (!match) return DEFAULT_JWKS_TTL_MS;
  const seconds = Number(match[1]);
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : DEFAULT_JWKS_TTL_MS;
}

async function getGooglePublicJwk(kid: string): Promise<GoogleJwk | null> {
  const now = Date.now();
  if (cachedJwks && now < cachedJwksExpiresAt) {
    const hit = cachedJwks.get(kid);
    if (hit) return hit;
  }

  const response = await fetch(FIREBASE_JWKS_URL);
  if (!response.ok) {
    throw new HttpRequestError('Unable to fetch Firebase public signing keys.', 503);
  }

  const body = (await response.json()) as JwksResponse;
  const map = new Map<string, GoogleJwk>();
  for (const key of body.keys ?? []) {
    if (key.kid) {
      map.set(key.kid, key);
    }
  }

  cachedJwks = map;
  cachedJwksExpiresAt = now + parseCacheMaxAgeMs(response.headers.get('Cache-Control'));
  return map.get(kid) ?? null;
}

export async function verifyFirebaseToken(
  request: Request,
  env: Env
): Promise<AuthenticatedUser> {
  const projectId = env.FIREBASE_PROJECT_ID?.trim();
  if (!projectId) {
    throw new HttpRequestError(
      'Server misconfiguration: FIREBASE_PROJECT_ID is not set.',
      500
    );
  }

  const authHeader = request.headers.get('Authorization') || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    throw new HttpRequestError('Missing Authorization Bearer token.', 401);
  }

  const token = match[1].trim();
  const segments = token.split('.');
  if (segments.length !== 3) {
    throw new HttpRequestError('Malformed Firebase ID token.', 401);
  }

  const [headerB64, payloadB64, signatureB64] = segments;

  let header: FirebaseJwtHeader;
  let payload: FirebaseJwtPayload;
  try {
    header = decodeBase64UrlJson<FirebaseJwtHeader>(headerB64);
    payload = decodeBase64UrlJson<FirebaseJwtPayload>(payloadB64);
  } catch {
    throw new HttpRequestError('Invalid Firebase ID token encoding.', 401);
  }

  if (header.alg !== 'RS256' || !header.kid) {
    throw new HttpRequestError('Unsupported Firebase token algorithm or missing key ID.', 401);
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${projectId}`;

  if (typeof payload.exp !== 'number' || payload.exp <= nowSeconds) {
    throw new HttpRequestError('Firebase ID token has expired.', 401);
  }
  if (typeof payload.iat === 'number' && payload.iat > nowSeconds + 300) {
    throw new HttpRequestError('Firebase ID token issued-at time is invalid.', 401);
  }
  if (payload.aud !== projectId) {
    throw new HttpRequestError('Firebase ID token audience mismatch.', 401);
  }
  if (payload.iss !== expectedIssuer) {
    throw new HttpRequestError('Firebase ID token issuer mismatch.', 401);
  }
  if (typeof payload.sub !== 'string' || payload.sub.trim().length === 0) {
    throw new HttpRequestError('Firebase ID token subject (uid) is missing.', 401);
  }

  const jwk = await getGooglePublicJwk(header.kid);
  if (!jwk) {
    throw new HttpRequestError('Firebase signing key not found.', 401);
  }

  let signatureValid = false;
  try {
    const cryptoKey = await crypto.subtle.importKey(
      'jwk',
      jwk,
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
      false,
      ['verify']
    );

    const signingInput = new TextEncoder().encode(`${headerB64}.${payloadB64}`);
    const signatureBytes = base64UrlToUint8Array(signatureB64);

    signatureValid = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      cryptoKey,
      signatureBytes,
      signingInput
    );
  } catch {
    signatureValid = false;
  }

  if (!signatureValid) {
    throw new HttpRequestError('Invalid Firebase ID token signature.', 401);
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : '',
  };
}

async function ensureUserRecord(
  db: D1Database,
  user: AuthenticatedUser
): Promise<UserRow> {
  await db
    .prepare('INSERT OR IGNORE INTO users (uid, email, credits) VALUES (?, ?, 2)')
    .bind(user.uid, user.email)
    .run();

  const row = await db
    .prepare('SELECT uid, email, credits FROM users WHERE uid = ?')
    .bind(user.uid)
    .first<UserRow>();

  if (!row) {
    throw new HttpRequestError('Failed to load user record from database.', 500);
  }

  return row;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  // Chunk size MUST be divisible by 3 so only the final chunk can produce '=' padding.
  const chunkSize = 30720;
  const parts: string[] = [];

  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    let binary = '';
    for (let j = 0; j < slice.length; j++) {
      binary += String.fromCharCode(slice[j]);
    }
    parts.push(btoa(binary));
  }

  return parts.join('');
}

function validateProfile(raw: unknown): CompanyProfile {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Company profile is missing or invalid.');
  }
  const obj = raw as Record<string, unknown>;

  if (typeof obj.entityType !== 'string' || !VALID_ENTITY_TYPES.has(obj.entityType as EntityType)) {
    throw new Error('Invalid entityType. Must be Manufacturer, Service Provider, or Trader.');
  }

  const averageTurnoverLakhs = Number(obj.averageTurnoverLakhs);
  const pastExperienceYears = Number(obj.pastExperienceYears);

  if (!Number.isFinite(averageTurnoverLakhs) || averageTurnoverLakhs < 0) {
    throw new Error('averageTurnoverLakhs must be a non-negative number.');
  }
  if (!Number.isFinite(pastExperienceYears) || pastExperienceYears < 0) {
    throw new Error('pastExperienceYears must be a non-negative number.');
  }

  return {
    entityType: obj.entityType as EntityType,
    averageTurnoverLakhs,
    pastExperienceYears,
    udyamMseRegistered: Boolean(obj.udyamMseRegistered),
    dpiitStartup: Boolean(obj.dpiitStartup),
    oemAuthorizationAvailable: Boolean(obj.oemAuthorizationAvailable),
    gemVendorAssessmentCompleted: Boolean(obj.gemVendorAssessmentCompleted),
    udyamNicOrCategory:
      typeof obj.udyamNicOrCategory === 'string' ? obj.udyamNicOrCategory.slice(0, 300) : '',
  };
}

type UploadedBlob = Blob & { name?: string };

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildModelChain(env: Env): string[] {
  const primary = env.GEMINI_MODEL?.trim() || DEFAULT_PRIMARY_MODEL;
  return Array.from(new Set([primary, ...FALLBACK_MODELS]));
}

async function parseGeminiErrorMessage(response: Response): Promise<string> {
  try {
    const raw = await response.text();
    if (!raw) return `Gemini API returned HTTP ${response.status}`;
    const parsed = JSON.parse(raw) as GeminiGenerateResponse;
    return parsed?.error?.message || `Gemini API returned HTTP ${response.status}`;
  } catch {
    return `Gemini API returned HTTP ${response.status}`;
  }
}

async function callGeminiWithFallback(
  env: Env,
  geminiPayload: Record<string, unknown>
): Promise<AnalysisResult> {
  const models = buildModelChain(env);
  const serializedPayload = JSON.stringify(geminiPayload);

  for (const model of models) {
    const endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;

    for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': env.GEMINI_API_KEY,
        },
        body: serializedPayload,
      });

      if (response.ok) {
        const payload = (await response.json()) as GeminiGenerateResponse;
        return parseGeminiAnalysisResponse(payload);
      }

      if (response.status === 503 || response.status === 429) {
        if (attempt < RETRY_DELAYS_MS.length) {
          await sleep(RETRY_DELAYS_MS[attempt]);
          continue;
        }
        // Exhausted retries for this model; move to the next fallback model.
        break;
      }

      // Non-retryable error (e.g., 400, 401, 403): fail immediately without fallback.
      const errMsg = await parseGeminiErrorMessage(response);
      const clientStatus =
        response.status >= 400 && response.status < 500 ? response.status : 502;
      throw new HttpRequestError(errMsg, clientStatus);
    }
  }

  throw new HttpRequestError(
    'Gemini models are temporarily busy. Please try again in 30 seconds.',
    503
  );
}

function isUploadedBlob(entry: unknown): entry is UploadedBlob {
  return (
    Boolean(entry) &&
    typeof entry === 'object' &&
    typeof (entry as Blob).arrayBuffer === 'function'
  );
}

function isPdfBlob(file: UploadedBlob): boolean {
  return (
    file.type === 'application/pdf' ||
    (typeof file.name === 'string' && file.name.toLowerCase().endsWith('.pdf'))
  );
}

async function extractAnalyzeInput(
  request: Request
): Promise<{ pdfBase64: string; atcPdfBase64?: string; profile: CompanyProfile }> {
  const contentType = request.headers.get('Content-Type') || '';

  if (contentType.includes('multipart/form-data')) {
    const formData = await request.formData();
    // @cloudflare/workers-types types FormData.get() as string | null, though runtime returns File for file uploads.
    const pdfEntry = formData.get('pdf') as unknown;
    const atcEntry = formData.get('atc_pdf') as unknown;
    const profileRaw = formData.get('profile');

    if (!isUploadedBlob(pdfEntry)) {
      throw new HttpRequestError("Missing 'pdf' file in form-data.", 400);
    }
    if (pdfEntry.size === 0) {
      throw new HttpRequestError('Main bid PDF file is empty.', 400);
    }
    if (!isPdfBlob(pdfEntry)) {
      throw new HttpRequestError('Main bid file must be a PDF.', 400);
    }

    let hasAtcPdf = false;
    let totalBytes = pdfEntry.size;

    if (isUploadedBlob(atcEntry) && atcEntry.size > 0) {
      if (!isPdfBlob(atcEntry)) {
        throw new HttpRequestError('Buyer ATC file must be a PDF.', 400);
      }
      hasAtcPdf = true;
      totalBytes += atcEntry.size;
    }

    if (totalBytes > MAX_PDF_BYTES) {
      throw new HttpRequestError('Combined PDF size exceeds the 20MB inline limit.', 413);
    }

    if (typeof profileRaw !== 'string' || !profileRaw.trim()) {
      throw new HttpRequestError("Missing 'profile' JSON string in form-data.", 400);
    }

    let parsedProfile: unknown;
    try {
      parsedProfile = JSON.parse(profileRaw);
    } catch {
      throw new HttpRequestError("Invalid JSON in 'profile' field.", 400);
    }

    const profile = validateProfile(parsedProfile);
    const pdfBase64 = arrayBufferToBase64(await pdfEntry.arrayBuffer());
    const atcPdfBase64 =
      hasAtcPdf && isUploadedBlob(atcEntry)
        ? arrayBufferToBase64(await atcEntry.arrayBuffer())
        : undefined;

    return { pdfBase64, atcPdfBase64, profile };
  }

  if (contentType.includes('application/json')) {
    const body = (await request.json()) as {
      pdfBase64?: unknown;
      atcPdfBase64?: unknown;
      profile?: unknown;
    };

    if (typeof body?.pdfBase64 !== 'string' || body.pdfBase64.length === 0) {
      throw new HttpRequestError('Missing base64-encoded PDF in "pdfBase64".', 400);
    }

    const cleanedBase64 = body.pdfBase64.replace(/^data:application\/pdf;base64,/, '').trim();
    let estimatedBytes = Math.floor((cleanedBase64.length * 3) / 4);

    let cleanedAtcBase64: string | undefined;
    if (typeof body?.atcPdfBase64 === 'string' && body.atcPdfBase64.trim().length > 0) {
      cleanedAtcBase64 = body.atcPdfBase64.replace(/^data:application\/pdf;base64,/, '').trim();
      estimatedBytes += Math.floor((cleanedAtcBase64.length * 3) / 4);
    }

    if (estimatedBytes > MAX_PDF_BYTES) {
      throw new HttpRequestError('Combined PDF size exceeds the 20MB inline limit.', 413);
    }

    const profile = validateProfile(body.profile);
    return { pdfBase64: cleanedBase64, atcPdfBase64: cleanedAtcBase64, profile };
  }

  throw new HttpRequestError(
    'Unsupported Content-Type. Use multipart/form-data or application/json.',
    400
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const headers = corsHeaders(env, request);
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers });
    }

    if (request.method === 'GET' && url.pathname === '/') {
      return jsonResponse(
        {
          status: 'ok',
          service: 'GeM Bid Check API',
          endpoint: 'POST /api/analyze',
        },
        200,
        headers
      );
    }

    if (url.pathname === '/api/me') {
      if (request.method !== 'GET') {
        return jsonResponse({ error: 'Method Not Allowed. Use GET /api/me.' }, 405, headers);
      }
      if (!env.DB) {
        return jsonResponse(
          { error: 'Server misconfiguration: D1 database binding DB is not configured.' },
          500,
          headers
        );
      }

      try {
        const authUser = await verifyFirebaseToken(request, env);
        const userRecord = await ensureUserRecord(env.DB, authUser);
        return jsonResponse(userRecord, 200, headers);
      } catch (err) {
        const status = err instanceof HttpRequestError ? err.status : 401;
        const message = err instanceof Error ? err.message : 'Unauthorized';
        return jsonResponse({ error: message }, status, headers);
      }
    }

    if (url.pathname !== '/api/analyze') {
      return jsonResponse({ error: 'Not Found' }, 404, headers);
    }

    if (request.method !== 'POST') {
      return jsonResponse({ error: 'Method Not Allowed. Use POST /api/analyze.' }, 405, headers);
    }

    if (!env.GEMINI_API_KEY) {
      return jsonResponse(
        { error: 'Server misconfiguration: GEMINI_API_KEY is not set.' },
        500,
        headers
      );
    }

    if (!env.DB) {
      return jsonResponse(
        { error: 'Server misconfiguration: D1 database binding DB is not configured.' },
        500,
        headers
      );
    }

    // 1. Verify Firebase JWT and provision/check credits before reading PDF or calling Gemini.
    let authUser: AuthenticatedUser;
    try {
      authUser = await verifyFirebaseToken(request, env);
      const userRecord = await ensureUserRecord(env.DB, authUser);

      if (userRecord.credits <= 0) {
        return jsonResponse(
          {
            error: 'You have used your 2 free tender checks.',
            code: 'INSUFFICIENT_CREDITS',
          },
          402,
          headers
        );
      }
    } catch (err) {
      const status = err instanceof HttpRequestError ? err.status : 401;
      const payload: Record<string, unknown> = {
        error: err instanceof Error ? err.message : 'Unauthorized',
      };
      if (err instanceof HttpRequestError && err.code) {
        payload.code = err.code;
      }
      return jsonResponse(payload, status, headers);
    }

    // 2. Parse & validate uploaded PDF(s) and Company Profile.
    let input: { pdfBase64: string; atcPdfBase64?: string; profile: CompanyProfile };
    try {
      input = await extractAnalyzeInput(request);
    } catch (err) {
      const status = err instanceof HttpRequestError ? err.status : 400;
      const message = err instanceof Error ? err.message : 'Invalid request payload.';
      return jsonResponse({ error: message }, status, headers);
    }

    // 3. Call Gemini, then deduct 1 credit and log audit ONLY after valid analysis.
    try {
      const geminiPayload = buildGeminiPayload({
        pdfBase64: input.pdfBase64,
        atcPdfBase64: input.atcPdfBase64,
        profile: input.profile,
      });
      const analysis = await callGeminiWithFallback(env, geminiPayload);

      await env.DB.prepare(
        'UPDATE users SET credits = credits - 1 WHERE uid = ? AND credits > 0'
      )
        .bind(authUser.uid)
        .run();

      await env.DB.prepare(
        'INSERT INTO audit_logs (uid, bid_number, verdict) VALUES (?, ?, ?)'
      )
        .bind(
          authUser.uid,
          analysis.bid_summary?.bid_number || null,
          analysis.overall_verdict || null
        )
        .run();

      const updatedUser = await env.DB.prepare(
        'SELECT credits FROM users WHERE uid = ?'
      )
        .bind(authUser.uid)
        .first<{ credits: number }>();

      return jsonResponse(
        {
          ...analysis,
          credits_remaining: updatedUser?.credits ?? 0,
        },
        200,
        headers
      );
    } catch (err) {
      const status = err instanceof HttpRequestError ? err.status : 502;
      const message = err instanceof Error ? err.message : 'Failed to analyze GeM tender PDF.';
      return jsonResponse({ error: message }, status, headers);
    }
  },
};
