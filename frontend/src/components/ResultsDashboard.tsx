import React, { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  BadgeIndianRupee,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  FileWarning,
  Info,
  Printer,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import type {
  AnalysisResult,
  CheckStatus,
  CompanyProfile,
  Verdict,
} from '../types';

export interface TrimInfo {
  wasTrimmed: boolean;
  originalPageCount: number;
  uploadedPageCount: number;
}

interface ResultsDashboardProps {
  result: AnalysisResult;
  profile: CompanyProfile;
  fileName: string | null;
  trimInfo?: TrimInfo | null;
  checkedDocs: Record<number, boolean>;
  onToggleDoc: (index: number) => void;
}

const VERDICT_CONFIG: Record<
  Verdict,
  {
    label: string;
    fallbackSubtitle: string;
    bannerBg: string;
    badgeBg: string;
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  GO: {
    label: 'GO',
    fallbackSubtitle: 'Company profile meets extracted tender eligibility requirements.',
    bannerBg: 'border-emerald-200 bg-emerald-50/70',
    badgeBg: 'bg-emerald-600 text-white',
    icon: ShieldCheck,
  },
  'NO-GO': {
    label: 'NO-GO',
    fallbackSubtitle: 'One or more disqualifying eligibility criteria failed.',
    bannerBg: 'border-rose-200 bg-rose-50/75',
    badgeBg: 'bg-rose-600 text-white',
    icon: XCircle,
  },
  NEEDS_REVIEW: {
    label: 'NEEDS REVIEW',
    fallbackSubtitle: 'Conditional criteria, warnings, or ATC red flags require manual verification.',
    bannerBg: 'border-amber-200 bg-amber-50/75',
    badgeBg: 'bg-amber-600 text-white',
    icon: AlertTriangle,
  },
};

const STATUS_BADGE: Record<CheckStatus, { label: string; classes: string; rowTint: string }> = {
  PASS: {
    label: 'PASS',
    classes: 'bg-emerald-100 text-emerald-800 ring-1 ring-emerald-200',
    rowTint: 'bg-white',
  },
  FAIL: {
    label: 'FAIL',
    classes: 'bg-rose-100 text-rose-800 ring-1 ring-rose-200',
    rowTint: 'bg-rose-50/35',
  },
  WARNING: {
    label: 'WARNING',
    classes: 'bg-amber-100 text-amber-900 ring-1 ring-amber-200',
    rowTint: 'bg-amber-50/35',
  },
};

function PageBadge({ page }: { page: number | null | undefined }) {
  if (page === null || page === undefined) {
    return (
      <span className="inline-flex items-center rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-500">
        p. —
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200 tabular-nums">
      p. {page}
    </span>
  );
}

function PolicyPill({ label, allowed }: { label: string; allowed: boolean | undefined }) {
  if (allowed === undefined) return null;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium ring-1 ${
        allowed
          ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
          : 'bg-slate-100 text-slate-600 ring-slate-200'
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${allowed ? 'bg-emerald-500' : 'bg-slate-400'}`}
      />
      {label}: {allowed ? 'Yes' : 'No'}
    </span>
  );
}

export const ResultsDashboard: React.FC<ResultsDashboardProps> = ({
  result,
  profile,
  fileName,
  trimInfo,
  checkedDocs,
  onToggleDoc,
}) => {
  const [statusFilter, setStatusFilter] = useState<'ALL' | CheckStatus>('ALL');

  const eligibilityChecks = result.eligibility_checks ?? [];
  const mandatoryDocuments = result.mandatory_documents ?? [];
  const atcRedFlags = result.atc_red_flags ?? [];
  const bidSummary = result.bid_summary ?? {
    bid_number: 'N/A',
    bid_end_date_time: 'N/A',
    emd_amount_inr: 'N/A',
    mse_exemption_allowed: false,
    startup_exemption_allowed: false,
  };
  const emdAnalysis = result.emd_exemption_analysis ?? {
    emd_required: false,
    qualifies_for_exemption: false,
    reason: 'N/A',
    action_required: '',
  };

  const verdict = VERDICT_CONFIG[result.overall_verdict] ?? VERDICT_CONFIG.NEEDS_REVIEW;
  const VerdictIcon = verdict.icon;

  const counts = useMemo(() => {
    const summary = { ALL: eligibilityChecks.length, PASS: 0, FAIL: 0, WARNING: 0 };
    for (const check of eligibilityChecks) {
      if (check.status === 'PASS') summary.PASS += 1;
      else if (check.status === 'FAIL') summary.FAIL += 1;
      else summary.WARNING += 1;
    }
    return summary;
  }, [eligibilityChecks]);

  const filteredChecks = useMemo(() => {
    if (statusFilter === 'ALL') return eligibilityChecks;
    return eligibilityChecks.filter((c) => c.status === statusFilter);
  }, [eligibilityChecks, statusFilter]);

  const completedDocsCount = useMemo(() => {
    return mandatoryDocuments.filter((_, idx) => Boolean(checkedDocs[idx])).length;
  }, [mandatoryDocuments, checkedDocs]);

  const totalDocs = mandatoryDocuments.length;

  return (
    <div className="space-y-5">
      {/* Print-only Audit Header & Company Snapshot */}
      <div className="print-only hidden rounded-lg border border-slate-300 bg-slate-50 p-4">
        <div className="flex items-center justify-between border-b border-slate-200 pb-2">
          <div>
            <h1 className="text-base font-bold text-slate-900">
              GeM Bid Check — Tender Compliance Report
            </h1>
            {fileName && <p className="text-xs text-slate-600">Source PDF: {fileName}</p>}
          </div>
          <p className="text-xs text-slate-500">Generated {new Date().toLocaleDateString('en-IN')}</p>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-2 text-xs text-slate-700">
          <div>
            <span className="font-semibold">Entity:</span> {profile.entityType}
          </div>
          <div>
            <span className="font-semibold">Avg. Turnover:</span> ₹{profile.averageTurnoverLakhs}{' '}
            Lakhs
          </div>
          <div>
            <span className="font-semibold">Experience:</span> {profile.pastExperienceYears} Yrs
          </div>
          <div>
            <span className="font-semibold">Udyam/MSE:</span>{' '}
            {profile.udyamMseRegistered ? 'Yes' : 'No'}
          </div>
          <div>
            <span className="font-semibold">DPIIT Startup:</span>{' '}
            {profile.dpiitStartup ? 'Yes' : 'No'}
          </div>
          <div>
            <span className="font-semibold">OEM Auth / VA:</span>{' '}
            {profile.oemAuthorizationAvailable ? 'MAF Yes' : 'MAF No'} /{' '}
            {profile.gemVendorAssessmentCompleted ? 'VA Yes' : 'VA No'}
          </div>
        </div>
      </div>

      {/* Subtle Banner when Large PDF was Trimmed */}
      {trimInfo?.wasTrimmed && (
        <div className="print-avoid-break flex items-start gap-2.5 rounded-xl border border-sky-200 bg-sky-50/80 px-4 py-3 text-xs text-sky-950">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
          <span>
            Trimmed {trimInfo.originalPageCount} pages to {trimInfo.uploadedPageCount} key pages
            (first 10 + last 15) for faster analysis. Page numbers below refer to the trimmed
            document.
          </span>
        </div>
      )}

      {/* 1. Top Verdict Banner & Bid Summary */}
      <section
        className={`print-avoid-break rounded-xl border ${verdict.bannerBg} shadow-xs print-shadow-none`}
      >
        <div className="flex flex-col gap-4 border-b border-black/5 p-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-sm font-bold tracking-wide shadow-xs ${verdict.badgeBg}`}
            >
              <VerdictIcon className="h-4 w-4" />
              <span>{verdict.label}</span>
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {bidSummary.bid_number || 'N/A'}
              </h2>
              {bidSummary.item_category && (
                <p className="mt-0.5 text-xs font-medium text-slate-600">
                  {bidSummary.item_category}
                </p>
              )}
              <p className="mt-1 text-xs leading-relaxed text-slate-700">
                {result.verdict_summary || verdict.fallbackSubtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            className="no-print inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-xs transition hover:bg-slate-50"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / Save as PDF
          </button>
        </div>

        <div className="grid grid-cols-1 divide-y divide-black/5 bg-white/85 sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
          <div className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              Department &amp; Ministry
            </p>
            <p className="mt-1 text-sm font-medium text-slate-900">
              {bidSummary.department_and_ministry || 'N/A'}
            </p>
          </div>
          <div className="p-4">
            <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <BadgeIndianRupee className="h-3.5 w-3.5 text-slate-400" />
              Estimated Value
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
              {bidSummary.estimated_bid_value_inr || 'N/A'}
            </p>
          </div>
          <div className="p-4">
            <p className="flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <CalendarClock className="h-3.5 w-3.5 text-slate-400" />
              Bid End Date / Time
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
              {bidSummary.bid_end_date_time || 'N/A'}
            </p>
          </div>
          <div className="p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              EMD / ePBG
            </p>
            <p className="mt-1 text-sm font-semibold text-slate-900 tabular-nums">
              {bidSummary.emd_amount_inr || 'N/A'}
              {bidSummary.epbg_percentage ? ` · ePBG ${bidSummary.epbg_percentage}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 rounded-b-xl border-t border-black/5 bg-white/70 px-4 py-2.5">
          <PolicyPill
            label="MSE Exemption"
            allowed={bidSummary.mse_exemption_allowed}
          />
          <PolicyPill
            label="Startup Exemption"
            allowed={bidSummary.startup_exemption_allowed}
          />
          <PolicyPill
            label="MII Preference"
            allowed={bidSummary.mii_preference_applicable}
          />
        </div>
      </section>

      {/* 2. EMD Exemption Analysis */}
      <section
        className={`print-avoid-break rounded-xl border p-4 shadow-xs print-shadow-none ${
          emdAnalysis.qualifies_for_exemption || !emdAnalysis.emd_required
            ? 'border-emerald-200 bg-emerald-50/50'
            : 'border-slate-200 bg-white'
        }`}
      >
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-slate-900">EMD Exemption Analysis</span>
            {!emdAnalysis.emd_required ? (
              <span className="inline-flex items-center rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                No EMD Required
              </span>
            ) : (
              <span
                className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                  emdAnalysis.qualifies_for_exemption
                    ? 'bg-emerald-100 text-emerald-800'
                    : 'bg-rose-100 text-rose-800'
                }`}
              >
                {emdAnalysis.qualifies_for_exemption
                  ? 'Exempt / Eligible'
                  : 'Not Exempt (EMD Required)'}
              </span>
            )}
          </div>
          <span className="text-xs font-medium text-slate-500">
            Entity Audited: {profile.entityType}
          </span>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-slate-700">
          {emdAnalysis.reason || 'N/A'}
        </p>
        {emdAnalysis.action_required && (
          <p className="mt-2 rounded-md border border-slate-200/80 bg-white/80 px-3 py-2 text-xs text-slate-700">
            <span className="font-semibold text-slate-900">Action Required: </span>
            {emdAnalysis.action_required}
          </p>
        )}
      </section>

      {/* 3. Color-coded Eligibility Checks Table */}
      <section className="rounded-xl border border-slate-200 bg-white shadow-xs print-shadow-none">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Eligibility Verification Matrix
            </h3>
            <p className="text-xs text-slate-500">
              {counts.PASS} passed · {counts.FAIL} failed · {counts.WARNING} warnings
            </p>
          </div>

          <div className="no-print flex flex-wrap gap-1.5">
            {(['ALL', 'FAIL', 'WARNING', 'PASS'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  statusFilter === tab
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70 hover:text-slate-900'
                }`}
              >
                {tab === 'ALL' ? `All (${counts.ALL})` : `${tab} (${counts[tab]})`}
              </button>
            ))}
          </div>
        </div>

        {filteredChecks.length === 0 ? (
          <div className="px-5 py-8 text-center text-sm text-slate-500">
            No eligibility checks match the selected filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-2.5">Criterion</th>
                  <th className="px-4 py-2.5">Tender Requirement</th>
                  <th className="px-4 py-2.5">Company Status</th>
                  <th className="px-4 py-2.5 text-center">Status</th>
                  <th className="px-4 py-2.5 text-right">Page</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredChecks.map((check, idx) => {
                  const badge = STATUS_BADGE[check.status] ?? STATUS_BADGE.WARNING;
                  return (
                    <tr key={`${check.criterion}-${idx}`} className={`${badge.rowTint} align-top`}>
                      <td className="px-4 py-3 font-medium text-slate-900">{check.criterion}</td>
                      <td className="px-4 py-3 text-slate-700">
                        <div>{check.tender_requirement}</div>
                        {check.exact_clause && (
                          <blockquote className="mt-1.5 border-l-2 border-slate-300 pl-2.5 text-xs italic text-slate-500">
                            &ldquo;{check.exact_clause}&rdquo;
                          </blockquote>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-700">{check.company_status}</td>
                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold tracking-wide ${badge.classes}`}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <PageBadge page={check.page_number} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 4. Bottom Grid: Mandatory Documents Checklist & ATC Red Flags */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Interactive Mandatory Documents Checklist */}
        <section className="print-avoid-break rounded-xl border border-slate-200 bg-white shadow-xs print-shadow-none">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <ClipboardCheck className="h-4 w-4 text-slate-700" />
              <h3 className="text-sm font-semibold text-slate-900">Mandatory Documents</h3>
            </div>
            <span className="text-xs font-semibold text-slate-600 tabular-nums">
              {completedDocsCount} / {totalDocs} ready
            </span>
          </div>

          {totalDocs > 0 && (
            <div className="h-1 w-full bg-slate-100">
              <div
                className="h-full bg-emerald-600 transition-all duration-200"
                style={{ width: `${Math.round((completedDocsCount / totalDocs) * 100)}%` }}
              />
            </div>
          )}

          {totalDocs === 0 ? (
            <div className="p-5 text-sm text-slate-500">
              No specific mandatory documents were extracted.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {mandatoryDocuments.map((doc, idx) => {
                const isChecked = Boolean(checkedDocs[idx]);
                return (
                  <li key={`${doc.document_name}-${idx}`}>
                    <label className="flex cursor-pointer items-start gap-3 px-5 py-3 transition hover:bg-slate-50/70">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => onToggleDoc(idx)}
                        className="mt-1 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <span
                            className={`text-sm font-medium ${
                              isChecked ? 'text-slate-400 line-through' : 'text-slate-900'
                            }`}
                          >
                            {doc.document_name}
                          </span>
                          <PageBadge page={doc.page_number} />
                        </div>
                        {doc.notes && (
                          <p
                            className={`mt-0.5 text-xs ${
                              isChecked ? 'text-slate-400' : 'text-slate-600'
                            }`}
                          >
                            {doc.notes}
                          </p>
                        )}
                      </div>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Highlighted ATC Red Flags */}
        <section className="print-avoid-break rounded-xl border border-rose-200/80 bg-white shadow-xs print-shadow-none">
          <div className="flex items-center justify-between rounded-t-xl border-b border-rose-100 bg-rose-50/50 px-5 py-3.5">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-rose-600" />
              <h3 className="text-sm font-semibold text-slate-900">ATC Red Flags</h3>
            </div>
            <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-800 tabular-nums">
              {atcRedFlags.length} flagged
            </span>
          </div>

          {atcRedFlags.length === 0 ? (
            <div className="flex items-center gap-2.5 p-5 text-sm text-emerald-800">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
              <span>No unusual or high-risk ATC clauses detected in this tender.</span>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {atcRedFlags.map((flag, idx) => {
                const isHigh = flag.risk_level === 'HIGH';
                return (
                  <li
                    key={`${flag.clause_title}-${idx}`}
                    className={`px-5 py-3.5 ${isHigh ? 'bg-rose-50/30' : 'bg-amber-50/20'}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-bold tracking-wide ${
                          isHigh ? 'bg-rose-600 text-white' : 'bg-amber-500 text-white'
                        }`}
                      >
                        {isHigh ? (
                          <AlertOctagon className="h-3 w-3" />
                        ) : (
                          <FileWarning className="h-3 w-3" />
                        )}
                        {flag.risk_level} RISK
                      </span>
                      <PageBadge page={flag.page_number} />
                    </div>
                    {flag.clause_title && (
                      <h4 className="mt-2 text-sm font-semibold text-slate-900">
                        {flag.clause_title}
                      </h4>
                    )}
                    <p className="mt-1 text-sm leading-relaxed text-slate-700">
                      {flag.clause_summary}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
};
