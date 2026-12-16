import type { CompanyProfile } from './types';

const PROFILE_STORAGE_KEY = 'gem_bid_check_profile_v1';
const CHECKLIST_STORAGE_KEY = 'gem_bid_check_checklist_v1';

export const DEFAULT_COMPANY_PROFILE: CompanyProfile = {
  entityType: 'Manufacturer',
  averageTurnoverLakhs: 150,
  pastExperienceYears: 3,
  udyamMseRegistered: true,
  dpiitStartup: false,
  oemAuthorizationAvailable: false,
  gemVendorAssessmentCompleted: false,
  udyamNicOrCategory: '',
};

export function loadCompanyProfile(): CompanyProfile {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (!raw) return DEFAULT_COMPANY_PROFILE;
    const parsed = JSON.parse(raw) as Partial<CompanyProfile>;
    const validEntity =
      parsed.entityType === 'Manufacturer' ||
      parsed.entityType === 'Service Provider' ||
      parsed.entityType === 'Trader'
        ? parsed.entityType
        : DEFAULT_COMPANY_PROFILE.entityType;

    return {
      entityType: validEntity,
      averageTurnoverLakhs:
        typeof parsed.averageTurnoverLakhs === 'number' &&
        Number.isFinite(parsed.averageTurnoverLakhs) &&
        parsed.averageTurnoverLakhs >= 0
          ? parsed.averageTurnoverLakhs
          : DEFAULT_COMPANY_PROFILE.averageTurnoverLakhs,
      pastExperienceYears:
        typeof parsed.pastExperienceYears === 'number' &&
        Number.isFinite(parsed.pastExperienceYears) &&
        parsed.pastExperienceYears >= 0
          ? parsed.pastExperienceYears
          : DEFAULT_COMPANY_PROFILE.pastExperienceYears,
      udyamMseRegistered:
        typeof parsed.udyamMseRegistered === 'boolean'
          ? parsed.udyamMseRegistered
          : DEFAULT_COMPANY_PROFILE.udyamMseRegistered,
      dpiitStartup:
        typeof parsed.dpiitStartup === 'boolean'
          ? parsed.dpiitStartup
          : DEFAULT_COMPANY_PROFILE.dpiitStartup,
      oemAuthorizationAvailable:
        typeof parsed.oemAuthorizationAvailable === 'boolean'
          ? parsed.oemAuthorizationAvailable
          : DEFAULT_COMPANY_PROFILE.oemAuthorizationAvailable,
      gemVendorAssessmentCompleted:
        typeof parsed.gemVendorAssessmentCompleted === 'boolean'
          ? parsed.gemVendorAssessmentCompleted
          : DEFAULT_COMPANY_PROFILE.gemVendorAssessmentCompleted,
      udyamNicOrCategory:
        typeof parsed.udyamNicOrCategory === 'string' ? parsed.udyamNicOrCategory : '',
    };
  } catch {
    return DEFAULT_COMPANY_PROFILE;
  }
}

export function saveCompanyProfile(profile: CompanyProfile): void {
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors in restricted browsing modes.
  }
}

export function loadChecklistState(bidKey: string): Record<number, boolean> {
  try {
    const raw = localStorage.getItem(CHECKLIST_STORAGE_KEY);
    if (!raw) return {};
    const all = JSON.parse(raw) as Record<string, Record<number, boolean>>;
    return all[bidKey] ?? {};
  } catch {
    return {};
  }
}

export function saveChecklistState(bidKey: string, state: Record<number, boolean>): void {
  try {
    const raw = localStorage.getItem(CHECKLIST_STORAGE_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, Record<number, boolean>>) : {};
    all[bidKey] = state;
    localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors.
  }
}
