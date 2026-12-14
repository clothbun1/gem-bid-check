import React, { useEffect, useState } from 'react';
import { FileSearch, Scale } from 'lucide-react';
import { analyzeTenderPdf } from './api';
import { CompanyProfileForm } from './components/CompanyProfileForm';
import { PdfUploadPanel } from './components/PdfUploadPanel';
import { ResultsDashboard } from './components/ResultsDashboard';
import {
  DEFAULT_COMPANY_PROFILE,
  loadChecklistState,
  loadCompanyProfile,
  saveChecklistState,
  saveCompanyProfile,
} from './storage';
import type { AnalysisResult, CompanyProfile } from './types';

export const App: React.FC = () => {
  const [profile, setProfile] = useState<CompanyProfile>(() => loadCompanyProfile());
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [atcFile, setAtcFile] = useState<File | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [checkedDocs, setCheckedDocs] = useState<Record<number, boolean>>({});

  useEffect(() => {
    if (!isAnalyzing) {
      setElapsedSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isAnalyzing]);

  const handleProfileChange = (updated: CompanyProfile) => {
    setProfile(updated);
    saveCompanyProfile(updated);
    setLastSavedAt(
      new Date().toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
      })
    );
  };

  const handleProfileReset = () => {
    handleProfileChange(DEFAULT_COMPANY_PROFILE);
  };

  const getChecklistKey = (analysis: AnalysisResult, file: File | null): string => {
    return analysis.bid_summary.bid_number?.trim() || file?.name || 'latest-bid';
  };

  const handleAnalyze = async () => {
    if (!selectedFile || isAnalyzing) return;
    setError(null);
    setIsAnalyzing(true);

    try {
      const analysis = await analyzeTenderPdf(selectedFile, profile, atcFile);
      setResult(analysis);
      const key = getChecklistKey(analysis, selectedFile);
      setCheckedDocs(loadChecklistState(key));
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to analyze the tender PDF.';
      setError(message);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleToggleDoc = (index: number) => {
    if (!result) return;
    const key = getChecklistKey(result, selectedFile);
    const next = { ...checkedDocs, [index]: !checkedDocs[index] };
    setCheckedDocs(next);
    saveChecklistState(key, next);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Compact Utility Header */}
      <header className="no-print border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white shadow-xs">
              <Scale className="h-4.5 w-4.5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-bold tracking-tight text-slate-900">
                  GeM Bid Check
                </h1>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600 ring-1 ring-slate-200">
                  Phase 1
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Indian GeM Tender PDF Eligibility &amp; ATC Compliance Extractor
              </p>
            </div>
          </div>

          <div className="hidden text-right text-xs text-slate-500 sm:block">
            <span className="font-medium text-slate-700">{profile.entityType}</span>
            <span className="mx-1.5">·</span>
            <span className="tabular-nums">₹{profile.averageTurnoverLakhs}L Turnover</span>
            <span className="mx-1.5">·</span>
            <span className="tabular-nums">{profile.pastExperienceYears}y Exp</span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Column: Company Profile + Upload */}
          <aside className="no-print space-y-5 lg:col-span-4">
            <PdfUploadPanel
              selectedFile={selectedFile}
              onSelectFile={setSelectedFile}
              atcFile={atcFile}
              onSelectAtcFile={setAtcFile}
              onAnalyze={handleAnalyze}
              isAnalyzing={isAnalyzing}
              elapsedSeconds={elapsedSeconds}
              error={error}
            />
            <CompanyProfileForm
              profile={profile}
              onChange={handleProfileChange}
              onReset={handleProfileReset}
              lastSavedAt={lastSavedAt}
            />
          </aside>

          {/* Right Column: Audit Results Dashboard */}
          <section className="lg:col-span-8">
            {result ? (
              <ResultsDashboard
                result={result}
                profile={profile}
                fileName={selectedFile?.name ?? null}
                checkedDocs={checkedDocs}
                onToggleDoc={handleToggleDoc}
              />
            ) : (
              <div className="flex min-h-[420px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
                <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                  <FileSearch className="h-6 w-6" />
                </div>
                <h2 className="text-sm font-semibold text-slate-900">
                  No Tender Analyzed Yet
                </h2>
                <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500">
                  Verify your Company Profile on the left, drop a GeM Bid PDF (up to 20 MB), and
                  click <strong>Run Eligibility Check</strong> to extract GO/NO-GO verdict,
                  turnover/experience checks, MSE EMD rules, mandatory documents, and ATC red
                  flags.
                </p>
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
};

export default App;
