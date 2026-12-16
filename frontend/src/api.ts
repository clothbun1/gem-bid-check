import type {
  AnalysisResult,
  CompanyProfile,
  CreateOrderResponse,
  CreditPackId,
  UserCreditsInfo,
  VerifyPaymentResponse,
} from './types';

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
  const rawText = await response.text();
  let data: (T & { error?: string; code?: string }) | null = null;

  if (rawText.trim()) {
    try {
      data = JSON.parse(rawText) as T & { error?: string; code?: string };
    } catch {
      const preview = rawText.replace(/\s+/g, ' ').trim().slice(0, 140);
      throw new ApiError(
        response.ok
          ? 'Server returned malformed JSON.'
          : `Request failed (HTTP ${response.status}): ${preview || 'Non-JSON error response.'}`,
        response.status
      );
    }
  }

  if (!response.ok) {
    throw new ApiError(
      data?.error || `Request failed with HTTP ${response.status}.`,
      response.status,
      data?.code
    );
  }

  if (!data) {
    throw new ApiError('Server returned an empty JSON response.', response.status);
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
  atcFile?: File | null,
  signal?: AbortSignal
): Promise<AnalysisResult> {
  const formData = new FormData();
  formData.append('pdf', file);
  if (atcFile) {
    formData.append('atc_pdf', atcFile);
  }
  formData.append('profile', JSON.stringify(profile));

  // Do NOT set Content-Type manually; the browser sets multipart/form-data boundary.
  const response = await fetch(`${API_BASE_URL}/api/analyze`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
    body: formData,
    signal,
  });

  return parseJsonOrThrow<AnalysisResult>(response);
}

export async function createPaymentOrder(
  packId: CreditPackId,
  idToken: string
): Promise<CreateOrderResponse> {
  const response = await fetch(`${API_BASE_URL}/api/payments/create-order`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ pack_id: packId }),
  });

  return parseJsonOrThrow<CreateOrderResponse>(response);
}

export async function verifyPayment(
  payload: {
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
  },
  idToken: string
): Promise<VerifyPaymentResponse> {
  const response = await fetch(`${API_BASE_URL}/api/payments/verify`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  return parseJsonOrThrow<VerifyPaymentResponse>(response);
}
