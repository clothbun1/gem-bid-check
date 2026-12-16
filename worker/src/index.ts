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
  RAZORPAY_KEY_ID: string;
  RAZORPAY_KEY_SECRET: string;
  RAZORPAY_WEBHOOK_SECRET: string;
}

type CreditPackId = 'starter_10' | 'pro_30';

interface CreditPack {
  credits: number;
  amount_paise: number;
  label: string;
}

const CREDIT_PACKS: Record<CreditPackId, CreditPack> = {
  starter_10: { credits: 10, amount_paise: 19900, label: '10 Tender Checks' },
  pro_30: { credits: 30, amount_paise: 49900, label: '30 Tender Checks' },
};

interface PaymentRow {
  order_id: string;
  uid: string;
  credits_added: number;
  status: string;
}

interface RazorpayOrderResponse {
  id: string;
  amount: number;
  currency: string;
  error?: {
    description?: string;
  };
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
const FALLBACK_MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite'] as const;
const FALLBACK_DELAY_MS = 1000;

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

function hexToBytes(hex: string): Uint8Array | null {
  const normalized = hex.trim().toLowerCase();
  if (!/^[0-9a-f]+$/.test(normalized) || normalized.length % 2 !== 0) {
    return null;
  }
  const bytes = new Uint8Array(normalized.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(normalized.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export async function verifyHmacSha256(
  payload: string,
  secret: string,
  signatureHex: string
): Promise<boolean> {
  if (!secret || !signatureHex) return false;
  const sigBytes = hexToBytes(signatureHex);
  if (!sigBytes || sigBytes.length !== 32) return false;

  try {
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      encoder.encode(secret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['verify']
    );
    return await crypto.subtle.verify('HMAC', key, sigBytes, encoder.encode(payload));
  } catch {
    return false;
  }
}

async function fulfillOrder(
  env: Env,
  orderId: string,
  paymentId: string
): Promise<boolean> {
  const updateResult = await env.DB.prepare(
    "UPDATE payments SET status = 'paid', payment_id = ? WHERE order_id = ? AND status != 'paid'"
  )
    .bind(paymentId, orderId)
    .run();

  if (updateResult.meta?.changes !== 1) {
    return false;
  }

  const paymentRow = await env.DB.prepare(
    'SELECT order_id, uid, credits_added, status FROM payments WHERE order_id = ?'
  )
    .bind(orderId)
    .first<PaymentRow>();

  if (!paymentRow) {
    return false;
  }

  await env.DB.prepare(
    'UPDATE users SET credits = credits + ? WHERE uid = ?'
  )
    .bind(paymentRow.credits_added, paymentRow.uid)
    .run();

  return true;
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

async function readGeminiSseStream(response: Response): Promise<AnalysisResult> {
  if (!response.body) {
    throw new Error('Gemini API returned an empty response stream.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let lastFinishReason = '';

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) return;

    const jsonStr = line.slice(5).trim();
    if (!jsonStr || jsonStr === '[DONE]') return;

    let chunk: GeminiGenerateResponse;
    try {
      chunk = JSON.parse(jsonStr) as GeminiGenerateResponse;
    } catch {
      return;
    }

    if (chunk.error?.message) {
      throw new Error(chunk.error.message);
    }

    const candidate = chunk.candidates?.[0];
    if (candidate?.finishReason) {
      lastFinishReason = candidate.finishReason;
    }

    const text = candidate?.content?.parts?.[0]?.text;
    if (typeof text === 'string') {
      fullText += text;
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      processLine(line);
    }
  }

  buffer += decoder.decode();
  if (buffer.trim()) {
    for (const line of buffer.split(/\r?\n/)) {
      processLine(line);
    }
  }

  if (!fullText.trim()) {
    const reason = lastFinishReason ? ` (finishReason: ${lastFinishReason})` : '';
    throw new Error(`Gemini API returned an empty response${reason}.`);
  }

  try {
    return JSON.parse(fullText) as AnalysisResult;
  } catch {
    throw new Error('Gemini API returned invalid JSON output.');
  }
}

async function callGeminiWithFallback(
  env: Env,
  geminiPayload: Record<string, unknown>
): Promise<AnalysisResult> {
  const models = buildModelChain(env);
  const serializedPayload = JSON.stringify(geminiPayload);

  for (let i = 0; i < models.length; i++) {
    const model = models[i];
    const endpoint = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;

    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': env.GEMINI_API_KEY,
      },
      body: serializedPayload,
    });

    if (response.ok) {
      return await readGeminiSseStream(response);
    }

    if (response.status === 503 || response.status === 429) {
      if (i < models.length - 1) {
        await sleep(FALLBACK_DELAY_MS);
      }
      continue;
    }

    // Non-503/429 error: fail immediately without trying further fallback models.
    const errMsg = await parseGeminiErrorMessage(response);
    const clientStatus =
      response.status >= 400 && response.status < 500 ? response.status : 502;
    throw new HttpRequestError(errMsg, clientStatus);
  }

  throw new HttpRequestError(
    'AI service is temporarily experiencing high demand. Please try again in a minute.',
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

    if (url.pathname === '/api/payments/create-order') {
      if (request.method !== 'POST') {
        return jsonResponse(
          { error: 'Method Not Allowed. Use POST /api/payments/create-order.' },
          405,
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
      if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
        return jsonResponse(
          { error: 'Server misconfiguration: Razorpay credentials are not configured.' },
          500,
          headers
        );
      }

      let authUser: AuthenticatedUser;
      try {
        authUser = await verifyFirebaseToken(request, env);
        await ensureUserRecord(env.DB, authUser);
      } catch (err) {
        const status = err instanceof HttpRequestError ? err.status : 401;
        const message = err instanceof Error ? err.message : 'Unauthorized';
        return jsonResponse({ error: message }, status, headers);
      }

      let packId: string;
      try {
        const body = (await request.json()) as { pack_id?: unknown };
        if (typeof body?.pack_id !== 'string' || !(body.pack_id in CREDIT_PACKS)) {
          return jsonResponse({ error: 'Invalid pack_id selected.' }, 400, headers);
        }
        packId = body.pack_id;
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400, headers);
      }

      const pack = CREDIT_PACKS[packId as CreditPackId];

      try {
        const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            Authorization: `Basic ${btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`)}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amount: pack.amount_paise,
            currency: 'INR',
            receipt: `gem_${Date.now()}`,
            notes: {
              uid: authUser.uid,
              pack_id: packId,
            },
          }),
        });

        const orderData = (await rzpRes.json()) as RazorpayOrderResponse;
        if (!rzpRes.ok || !orderData?.id) {
          const msg =
            orderData?.error?.description ||
            `Razorpay order creation failed (HTTP ${rzpRes.status}).`;
          return jsonResponse({ error: msg }, 502, headers);
        }

        await env.DB.prepare(
          "INSERT INTO payments (order_id, uid, pack_id, amount_paise, credits_added, status) VALUES (?, ?, ?, ?, ?, 'created')"
        )
          .bind(orderData.id, authUser.uid, packId, pack.amount_paise, pack.credits)
          .run();

        return jsonResponse(
          {
            order_id: orderData.id,
            amount: pack.amount_paise,
            currency: 'INR',
            key_id: env.RAZORPAY_KEY_ID,
            pack_label: pack.label,
          },
          200,
          headers
        );
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unable to create Razorpay order.';
        return jsonResponse({ error: message }, 502, headers);
      }
    }

    if (url.pathname === '/api/payments/verify') {
      if (request.method !== 'POST') {
        return jsonResponse(
          { error: 'Method Not Allowed. Use POST /api/payments/verify.' },
          405,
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
      if (!env.RAZORPAY_KEY_SECRET) {
        return jsonResponse(
          { error: 'Server misconfiguration: RAZORPAY_KEY_SECRET is not set.' },
          500,
          headers
        );
      }

      let authUser: AuthenticatedUser;
      try {
        authUser = await verifyFirebaseToken(request, env);
      } catch (err) {
        const status = err instanceof HttpRequestError ? err.status : 401;
        const message = err instanceof Error ? err.message : 'Unauthorized';
        return jsonResponse({ error: message }, status, headers);
      }

      let orderId: string;
      let paymentId: string;
      let signature: string;
      try {
        const body = (await request.json()) as {
          razorpay_order_id?: unknown;
          razorpay_payment_id?: unknown;
          razorpay_signature?: unknown;
        };
        if (
          typeof body?.razorpay_order_id !== 'string' ||
          typeof body?.razorpay_payment_id !== 'string' ||
          typeof body?.razorpay_signature !== 'string' ||
          !body.razorpay_order_id.trim() ||
          !body.razorpay_payment_id.trim() ||
          !body.razorpay_signature.trim()
        ) {
          return jsonResponse(
            { error: 'Missing Razorpay payment verification fields.' },
            400,
            headers
          );
        }
        orderId = body.razorpay_order_id.trim();
        paymentId = body.razorpay_payment_id.trim();
        signature = body.razorpay_signature.trim();
      } catch {
        return jsonResponse({ error: 'Invalid JSON request body.' }, 400, headers);
      }

      const validSignature = await verifyHmacSha256(
        `${orderId}|${paymentId}`,
        env.RAZORPAY_KEY_SECRET,
        signature
      );
      if (!validSignature) {
        return jsonResponse({ error: 'Invalid Razorpay payment signature.' }, 400, headers);
      }

      const existingOrder = await env.DB.prepare(
        'SELECT order_id, uid, credits_added, status FROM payments WHERE order_id = ?'
      )
        .bind(orderId)
        .first<PaymentRow>();

      if (!existingOrder) {
        return jsonResponse({ error: 'Payment order not found.' }, 404, headers);
      }
      if (existingOrder.uid !== authUser.uid) {
        return jsonResponse(
          { error: 'Payment order does not belong to the signed-in user.' },
          403,
          headers
        );
      }

      await fulfillOrder(env, orderId, paymentId);

      const updatedUser = await env.DB.prepare('SELECT credits FROM users WHERE uid = ?')
        .bind(authUser.uid)
        .first<{ credits: number }>();

      return jsonResponse(
        {
          success: true,
          credits: updatedUser?.credits ?? 0,
        },
        200,
        headers
      );
    }

    if (url.pathname === '/api/payments/webhook') {
      if (request.method !== 'POST') {
        return jsonResponse(
          { error: 'Method Not Allowed. Use POST /api/payments/webhook.' },
          405,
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
      if (!env.RAZORPAY_WEBHOOK_SECRET) {
        return jsonResponse(
          { error: 'Server misconfiguration: RAZORPAY_WEBHOOK_SECRET is not set.' },
          500,
          headers
        );
      }

      const rawBody = await request.text();
      const signature = request.headers.get('X-Razorpay-Signature') || '';
      const validWebhook = await verifyHmacSha256(
        rawBody,
        env.RAZORPAY_WEBHOOK_SECRET,
        signature
      );

      if (!validWebhook) {
        return jsonResponse({ error: 'Invalid Razorpay webhook signature.' }, 400, headers);
      }

      try {
        const parsed = JSON.parse(rawBody) as {
          event?: string;
          payload?: {
            payment?: {
              entity?: {
                id?: string;
                order_id?: string;
              };
            };
          };
        };

        if (parsed.event === 'payment.captured' || parsed.event === 'order.paid') {
          const paymentEntity = parsed.payload?.payment?.entity;
          const orderId = paymentEntity?.order_id;
          const paymentId = paymentEntity?.id;
          if (typeof orderId === 'string' && typeof paymentId === 'string') {
            await fulfillOrder(env, orderId, paymentId);
          }
        }
      } catch {
        return jsonResponse({ error: 'Invalid webhook JSON payload.' }, 400, headers);
      }

      return jsonResponse({ received: true }, 200, headers);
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
