import type { AnalysisResult, CompanyProfile, UserCreditsInfo } from './types';

const API_BASE_URL = (
  (import.meta.env.VITE_API_URL as string | undefined) || 'http://localhost:8787'
).replace(/\/+$/, '');

export class ApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function parseJsonOrThrow<T>(response: Response): Promise<T> {
  const contentType = response.headers.get('Content-Type') || '';
  if (!contentType.includes('application/json')) {
    const text = await response.text();
    throw new ApiError(
      response.ok
        ? 'Unexpected non-JSON response from server.'
        : `Request failed (HTTP ${response.status}): ${text.slice(0, 200)}`,
      response.status
    );
  }

  const data = (await response.json()) as T & { error?: string; code?: string };

  if (!response.ok) {
    throw new ApiError(
      data.error || `Request failed with HTTP ${response.status}.`,
      response.status,
      data.code
    );
  }

  return data;
}

export async function fetchMe(idToken: string): Promise<UserCreditsInfo> {
  const response = await fetch(`${API_BASE_URL}/api/me`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });

  return parseJsonOrThrow<UserCreditsInfo>(response);
}

export async function analyzeTenderPdf(
  file: File,
  profile: CompanyProfile,
  idToken: string,
  atcFile?: File | null
): Promise<AnalysisResult> {
  const formData = new FormData();
  formData.append('pdf', file);
  if (atcFile) {
    formData.append('atc_pdf', atcFile);
  }
  formData.append('profile', JSON.stringify(profile));

  const response = await fetch(`${API_BASE_URL}/api/analyze`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
    body: formData,
  });

  return parseJsonOrThrow<AnalysisResult>(response);
}
