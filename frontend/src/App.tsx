import React, { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  CheckCircle2,
  Coins,
  FileSearch,
  LogOut,
  Plus,
  Scale,
  X,
} from 'lucide-react';
import { ApiError, analyzeTenderPdf, fetchMe } from './api';
import { BuyCreditsModal } from './components/BuyCreditsModal';
import { CompanyProfileForm } from './components/CompanyProfileForm';
import { PdfUploadPanel } from './components/PdfUploadPanel';
import { ResultsDashboard } from './components/ResultsDashboard';
import {
  auth,
  isFirebaseConfigured,
  signInWithGoogle,
  signOutUser,
} from './firebase';
import {
  DEFAULT_COMPANY_PROFILE,
  loadChecklistState,
  loadCompanyProfile,
  saveChecklistState,
  saveCompanyProfile,
} from './storage';
import type { AnalysisResult, CompanyProfile } from './types';
import { trimGemPdf, type TrimGemPdfResult } from './utils/trimGemPdf';

function GoogleIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
      />
    </svg>
  );
}

export const App: React.FC = () => {
  const [profile, setProfile] = useState<CompanyProfile>(() => loadCompanyProfile());
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [atcFile, setAtcFile] = useState<File | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const [trimInfo, setTrimInfo] = useState<Omit<TrimGemPdfResult, 'file'> | null>(null);
  const [checkedDocs, setCheckedDocs] = useState<Record<number, boolean>>({});

  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(() => !isFirebaseConfigured);
  const [credits, setCredits] = useState<number | null>(null);
  const [creditsLoading, setCreditsLoading] = useState(false);
  const [showBuyCreditsModal, setShowBuyCreditsModal] = useState(false);
  const [modalDepletedReason, setModalDepletedReason] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!auth) {
      setAuthReady(true);
      return;
    }

    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthReady(true);

      if (!user) {
        setCredits(null);
        return;
      }

      setCreditsLoading(true);
      try {
        const idToken = await user.getIdToken();
        const me = await fetchMe(idToken);
        setCredits(me.credits);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : 'Unable to load account credits.';
        setError(message);
      } finally {
        setCreditsLoading(false);
      }
    });

    return () => unsubscribe();
  }, []);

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

  useEffect(() => {
    if (!toastMessage) return;
    const timeout = window.setTimeout(() => setToastMessage(null), 5000);
    return () => window.clearTimeout(timeout);
  }, [toastMessage]);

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

  const handleSignIn = async () => {
    setError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Google Sign-In failed.';
      setError(message);
    }
  };

  const handleSignOut = async () => {
    setError(null);
    setShowBuyCreditsModal(false);
    await signOutUser();
  };

  const openBuyCredits = (depleted = false) => {
    setModalDepletedReason(depleted);
    setShowBuyCreditsModal(true);
  };

  const handleCancelAnalyze = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
  };

  const handleResetAll = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setSelectedFile(null);
    setAtcFile(null);
    setResult(null);
    setTrimInfo(null);
    setError(null);
    setCheckedDocs({});
  };

  const handleAnalyze = async () => {
    if (!firebaseUser) {
      setError('Please sign in with Google before running an eligibility check.');
      return;
    }
    if (!selectedFile || isAnalyzing) return;

    if (
      !Number.isFinite(profile.averageTurnoverLakhs) ||
      profile.averageTurnoverLakhs < 0 ||
      !Number.isFinite(profile.pastExperienceYears) ||
      profile.pastExperienceYears < 0
    ) {
      setError(
        'Please enter valid non-negative numbers for Average Annual Turnover and Past Experience.'
      );
      return;
    }

    if (credits !== null && credits <= 0) {
      openBuyCredits(true);
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setError(null);
    setIsAnalyzing(true);

    try {
      const trimmedResult = await trimGemPdf(selectedFile);
      if (controller.signal.aborted) return;

      const idToken = await firebaseUser.getIdToken();
      const analysis = await analyzeTenderPdf(
        trimmedResult.file,
        profile,
        idToken,
        atcFile,
        controller.signal
      );
      setResult(analysis);
      setTrimInfo({
        wasTrimmed: trimmedResult.wasTrimmed,
        originalPageCount: trimmedResult.originalPageCount,
        uploadedPageCount: trimmedResult.uploadedPageCount,
      });
      if (typeof analysis.credits_remaining === 'number') {
        setCredits(analysis.credits_remaining);
      }
      const key = getChecklistKey(analysis, selectedFile);
      setCheckedDocs(loadChecklistState(key));
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        setError('Analysis cancelled.');
        return;
      }
      if (
        err instanceof ApiError &&
        (err.status === 402 || err.code === 'INSUFFICIENT_CREDITS')
      ) {
        setCredits(0);
        openBuyCredits(true);
        return;
      }
      const message =
        err instanceof Error ? err.message : 'Unable to analyze the tender PDF.';
      setError(message);
    } finally {
      abortControllerRef.current = null;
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

  const creditBadgeClasses =
    credits === null
      ? 'bg-slate-100 text-slate-600 ring-slate-200'
      : credits <= 0
        ? 'bg-rose-50 text-rose-700 ring-rose-200'
        : credits === 1
          ? 'bg-amber-50 text-amber-800 ring-amber-200'
          : 'bg-emerald-50 text-emerald-800 ring-emerald-200';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {firebaseUser && (
        <BuyCreditsModal
          isOpen={showBuyCreditsModal}
          onClose={() => setShowBuyCreditsModal(false)}
          userEmail={firebaseUser.email || ''}
          getIdToken={() => firebaseUser.getIdToken()}
          depletedReason={modalDepletedReason}
          onCreditsUpdated={(newCredits, packLabel) => {
            setCredits(newCredits);
            setError(null);
            setToastMessage(
              `Payment verified! Added ${packLabel}. You now have ${newCredits} ${
                newCredits === 1 ? 'credit' : 'credits'
              }.`
            );
          }}
        />
      )}

      {toastMessage && (
        <div className="no-print fixed right-4 bottom-4 z-50 flex max-w-sm items-center gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-950 shadow-lg">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          <span className="flex-1">{toastMessage}</span>
          <button
            type="button"
            onClick={() => setToastMessage(null)}
            className="rounded p-0.5 text-emerald-700 hover:bg-emerald-100"
            aria-label="Dismiss notification"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Compact Utility Header */}
      <header className="no-print border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6">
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
                  Indian Tender Auditor
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Indian GeM Tender PDF Eligibility &amp; ATC Compliance Extractor
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {!authReady ? (
              <span className="text-xs text-slate-400">Checking session...</span>
            ) : firebaseUser ? (
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 tabular-nums ${creditBadgeClasses}`}
                >
                  <Coins className="h-3.5 w-3.5" />
                  {creditsLoading
                    ? 'Loading credits...'
                    : credits !== null
                      ? `${credits} ${credits === 1 ? 'credit' : 'credits'} left`
                      : 'Credits unavailable'}
                </span>

                <button
                  type="button"
                  onClick={() => openBuyCredits(false)}
                  className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-slate-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Buy Credits</span>
                </button>

                <span className="hidden pl-1 text-xs font-medium text-slate-600 md:inline">
                  {firebaseUser.email}
                </span>

                <button
                  type="button"
                  onClick={handleSignOut}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50 hover:text-slate-900"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleSignIn}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-xs transition hover:bg-slate-50"
              >
                <GoogleIcon />
                <span>Sign in with Google</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {firebaseUser && credits === 0 && (
          <div className="no-print mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-950">
            <div>
              <strong className="font-semibold">No credits remaining:</strong> Top up with a
              pack (starting at ₹199 for 10 tender checks) to keep auditing GeM bids.
            </div>
            <button
              type="button"
              onClick={() => openBuyCredits(true)}
              className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800"
            >
              + Buy Credits
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Column: Company Profile + Upload */}
          <aside className="no-print space-y-5 lg:col-span-4">
            <PdfUploadPanel
              selectedFile={selectedFile}
              onSelectFile={setSelectedFile}
              atcFile={atcFile}
              onSelectAtcFile={setAtcFile}
              onAnalyze={handleAnalyze}
              onCancel={handleCancelAnalyze}
              onResetAll={handleResetAll}
              onDismissError={() => setError(null)}
              isAnalyzing={isAnalyzing}
              elapsedSeconds={elapsedSeconds}
              error={error}
              isSignedIn={Boolean(firebaseUser)}
              onSignIn={handleSignIn}
              credits={credits}
              hasResult={Boolean(result)}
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
                trimInfo={trimInfo}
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
                  Sign in with Google for 2 free tender checks, verify your Company Profile on
                  the left, drop a GeM Bid PDF (up to 20 MB), and click{' '}
                  <strong>Run Eligibility Check</strong>.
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
