import React from 'react';
import { Building2, CheckCircle2, Info, RotateCcw } from 'lucide-react';
import type { CompanyProfile, EntityType } from '../types';

interface CompanyProfileFormProps {
  profile: CompanyProfile;
  onChange: (updated: CompanyProfile) => void;
  onReset: () => void;
  lastSavedAt: string | null;
}

const ENTITY_TYPES: EntityType[] = ['Manufacturer', 'Service Provider', 'Trader'];

const CHECKBOX_OPTIONS: Array<{
  key: keyof Pick<
    CompanyProfile,
    | 'udyamMseRegistered'
    | 'dpiitStartup'
    | 'oemAuthorizationAvailable'
    | 'gemVendorAssessmentCompleted'
  >;
  label: string;
  hint: string;
}> = [
  {
    key: 'udyamMseRegistered',
    label: 'Udyam / MSE Registered',
    hint: 'Valid Udyam Registration Certificate for Micro/Small Enterprise',
  },
  {
    key: 'dpiitStartup',
    label: 'DPIIT Startup',
    hint: 'DIPP/DPIIT recognition certificate for startup relaxations',
  },
  {
    key: 'oemAuthorizationAvailable',
    label: 'OEM Authorization Available',
    hint: 'Bid-specific Manufacturer Authorization Form (MAF) obtainable',
  },
  {
    key: 'gemVendorAssessmentCompleted',
    label: 'GeM Vendor Assessment Completed',
    hint: 'Q1/Q2 OEM Vendor Assessment or Exemption approved on GeM',
  },
];

export const CompanyProfileForm: React.FC<CompanyProfileFormProps> = ({
  profile,
  onChange,
  onReset,
  lastSavedAt,
}) => {
  const updateField = <K extends keyof CompanyProfile>(key: K, value: CompanyProfile[K]) => {
    onChange({ ...profile, [key]: value });
  };

  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
            <Building2 className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Company Profile</h2>
            <p className="text-xs text-slate-500">Auto-saved locally for tender audits</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {lastSavedAt && (
            <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Saved {lastSavedAt}
            </span>
          )}
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
            title="Reset profile to defaults"
          >
            <RotateCcw className="h-3 w-3" />
            Reset
          </button>
        </div>
      </div>

      <div className="space-y-5 p-5">
        <div>
          <label className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-600">
            Entity Type
          </label>
          <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-slate-100 p-1">
            {ENTITY_TYPES.map((type) => {
              const active = profile.entityType === type;
              return (
                <button
                  key={type}
                  type="button"
                  onClick={() => updateField('entityType', type)}
                  className={`rounded-md px-2.5 py-2 text-xs font-medium transition ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {type}
                </button>
              );
            })}
          </div>
          {profile.entityType === 'Trader' && (
            <div className="mt-2 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-xs text-amber-900">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
              <span>
                Under GeM &amp; Public Procurement Policy, <strong>Traders</strong> do not receive
                MSE EMD exemption or MSE turnover/experience relaxations, even with Udyam.
              </span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label
              htmlFor="avg-turnover"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
            >
              Avg. Annual Turnover (3 Yrs)
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-xs font-medium text-slate-400">
                ₹
              </span>
              <input
                id="avg-turnover"
                type="number"
                min={0}
                step="any"
                value={profile.averageTurnoverLakhs}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  updateField('averageTurnoverLakhs', Number.isFinite(val) && val >= 0 ? val : 0);
                }}
                className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-16 pl-7 text-sm font-medium text-slate-900 tabular-nums transition focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 focus:outline-none"
                placeholder="150"
              />
              <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-medium text-slate-500">
                Lakhs
              </span>
            </div>
          </div>

          <div>
            <label
              htmlFor="past-experience"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
            >
              Past Experience
            </label>
            <div className="relative">
              <input
                id="past-experience"
                type="number"
                min={0}
                step="0.5"
                value={profile.pastExperienceYears}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  updateField('pastExperienceYears', Number.isFinite(val) && val >= 0 ? val : 0);
                }}
                className="w-full rounded-lg border border-slate-300 bg-white py-2 pr-14 pl-3 text-sm font-medium text-slate-900 tabular-nums transition focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 focus:outline-none"
                placeholder="3"
              />
              <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs font-medium text-slate-500">
                Years
              </span>
            </div>
          </div>
        </div>

        <div>
          <span className="mb-2 block text-xs font-semibold uppercase tracking-wide text-slate-600">
            Registrations &amp; Authorizations
          </span>
          <div className="space-y-2">
            {CHECKBOX_OPTIONS.map((item) => (
              <label
                key={item.key}
                className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 px-3 py-2.5 transition hover:border-slate-300 hover:bg-slate-50/70"
              >
                <input
                  type="checkbox"
                  checked={profile[item.key]}
                  onChange={(e) => updateField(item.key, e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
                />
                <span className="flex-1">
                  <span className="block text-sm font-medium text-slate-800">{item.label}</span>
                  <span className="block text-xs text-slate-500">{item.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </div>

        <div>
          <label
            htmlFor="nic-category"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600"
          >
            Udyam NIC Codes / Primary Product Category{' '}
            <span className="font-normal text-slate-400 normal-case">(optional)</span>
          </label>
          <input
            id="nic-category"
            type="text"
            value={profile.udyamNicOrCategory}
            onChange={(e) => updateField('udyamNicOrCategory', e.target.value)}
            placeholder="e.g. NIC 26201 / Desktop Computers, UPS, Facility Management"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 transition focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10 focus:outline-none"
          />
        </div>
      </div>
    </section>
  );
};
