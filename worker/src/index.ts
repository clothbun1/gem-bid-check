import { analyzePdfWithGemini } from './gemini';
import type { CompanyProfile, EntityType } from './types';

export interface Env {
  GEMINI_API_KEY: string;
  GEMINI_MODEL?: string;
  ALLOWED_ORIGIN?: string;
}

const MAX_PDF_BYTES = 20 * 1024 * 1024; // 20 MB
const VALID_ENTITY_TYPES: ReadonlySet<EntityType> = new Set([
  'Manufacturer',
  'Service Provider',
  'Trader',
]);

function corsHeaders(env: Env, request: Request): Record<string, string> {
  const configured = env.ALLOWED_ORIGIN?.trim();
  const origin = request.headers.get('Origin');
  const allowOrigin = configured && configured !== '*' ? configured : origin || '*';

  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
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

class HttpRequestError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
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

    let input: { pdfBase64: string; atcPdfBase64?: string; profile: CompanyProfile };
    try {
      input = await extractAnalyzeInput(request);
    } catch (err) {
      const status = err instanceof HttpRequestError ? err.status : 400;
      const message = err instanceof Error ? err.message : 'Invalid request payload.';
      return jsonResponse({ error: message }, status, headers);
    }

    try {
      const model = env.GEMINI_MODEL?.trim() || 'gemini-2.5-flash';
      const analysis = await analyzePdfWithGemini({
        apiKey: env.GEMINI_API_KEY,
        model,
        pdfBase64: input.pdfBase64,
        atcPdfBase64: input.atcPdfBase64,
        profile: input.profile,
      });

      return jsonResponse(analysis, 200, headers);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to analyze GeM tender PDF.';
      return jsonResponse({ error: message }, 502, headers);
    }
  },
};
