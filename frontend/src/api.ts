import type { AnalysisResult, CompanyProfile } from './types';

const API_BASE_URL = (
  (import.meta.env.VITE_API_URL as string | undefined) || 'http://localhost:8787'
).replace(/\/+$/, '');

export async function analyzeTenderPdf(
  file: File,
  profile: CompanyProfile,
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
    body: formData,
  });

  const contentType = response.headers.get('Content-Type') || '';
  if (!contentType.includes('application/json')) {
    const text = await response.text();
    throw new Error(
      response.ok
        ? 'Unexpected non-JSON response from server.'
        : `Analysis failed (HTTP ${response.status}): ${text.slice(0, 200)}`
    );
  }

  const data = (await response.json()) as AnalysisResult & { error?: string };

  if (!response.ok) {
    throw new Error(data.error || `Analysis failed with HTTP ${response.status}.`);
  }

  return data;
}
