import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  FileText,
  Loader2,
  RotateCcw,
  Sparkles,
  UploadCloud,
  X,
} from 'lucide-react';

interface PdfUploadPanelProps {
  selectedFile: File | null;
  onSelectFile: (file: File | null) => void;
  atcFile: File | null;
  onSelectAtcFile: (file: File | null) => void;
  onAnalyze: () => void;
  onCancel: () => void;
  onResetAll: () => void;
  onDismissError: () => void;
  isAnalyzing: boolean;
  elapsedSeconds: number;
  error: string | null;
  isSignedIn: boolean;
  onSignIn: () => void;
  credits: number | null;
  hasResult: boolean;
}

const MAX_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB combined limit (inline <=14MB, Files API <=50MB)

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function validatePdfFile(file: File): string | null {
  const isPdf =
    file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  if (!isPdf) {
    return `Invalid file "${file.name}". Only PDF files (.pdf) are supported.`;
  }
  if (file.size === 0) {
    return `File "${file.name}" is empty (0 bytes).`;
  }
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return `File is ${formatFileSize(file.size)}. Maximum allowed PDF size is 50 MB.`;
  }
  return null;
}

export const PdfUploadPanel: React.FC<PdfUploadPanelProps> = ({
  selectedFile,
  onSelectFile,
  atcFile,
  onSelectAtcFile,
  onAnalyze,
  onCancel,
  onResetAll,
  onDismissError,
  isAnalyzing,
  elapsedSeconds,
  error,
  isSignedIn,
  onSignIn,
  credits,
  hasResult,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const atcInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleCandidateFile = (file: File | undefined) => {
    setValidationError(null);
    onDismissError();
    if (!file) return;

    const err = validatePdfFile(file);
    if (err) {
      setValidationError(err);
      return;
    }

    const combined = file.size + (atcFile?.size ?? 0);
    if (combined > MAX_FILE_SIZE_BYTES) {
      setValidationError(
        `Combined PDF size (${formatFileSize(combined)}) exceeds the 50 MB limit.`
      );
      return;
    }

    onSelectFile(file);
  };

  const handleCandidateAtcFile = (file: File | undefined) => {
    setValidationError(null);
    onDismissError();
    if (!file) {
      onSelectAtcFile(null);
      return;
    }

    const err = validatePdfFile(file);
    if (err) {
      setValidationError(`Buyer ATC PDF: ${err}`);
      return;
    }

    const combined = (selectedFile?.size ?? 0) + file.size;
    if (combined > MAX_FILE_SIZE_BYTES) {
      setValidationError(
        `Combined PDF size (${formatFileSize(combined)}) exceeds the 50 MB limit.`
      );
      return;
    }

    onSelectAtcFile(file);
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    if (isAnalyzing) return;
    handleCandidateFile(e.dataTransfer.files?.[0]);
  };

  const handleResetClick = () => {
    setValidationError(null);
    if (inputRef.current) inputRef.current.value = '';
    if (atcInputRef.current) atcInputRef.current.value = '';
    onResetAll();
  };

  const activeError = validationError || error;

  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-xs">
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white">
            <FileText className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">GeM Bid Document</h2>
            <p className="text-xs text-slate-500">
              Upload GeM Bid PDF + optional Buyer ATC PDF (50 MB max total)
            </p>
          </div>
        </div>

        {!isAnalyzing && (selectedFile || atcFile || hasResult || activeError) && (
          <button
            type="button"
            onClick={handleResetClick}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
            title="Clear uploaded files and results"
          >
            <RotateCcw className="h-3 w-3" />
            Reset
          </button>
        )}
      </div>

      <div className="space-y-4 p-5">
        <div
          role="button"
          tabIndex={0}
          onClick={() => !isAnalyzing && inputRef.current?.click()}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && !isAnalyzing) {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (!isAnalyzing) setIsDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            setIsDragging(false);
          }}
          onDrop={handleDrop}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-8 text-center transition ${
            isDragging
              ? 'border-slate-900 bg-slate-100/80'
              : 'border-slate-300 bg-slate-50/60 hover:border-slate-400 hover:bg-slate-50'
          } ${isAnalyzing ? 'pointer-events-none opacity-60' : ''}`}
        >
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => {
              handleCandidateFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-white shadow-xs ring-1 ring-slate-200">
            <UploadCloud className="h-5 w-5 text-slate-700" />
          </div>
          <p className="text-sm font-medium text-slate-800">
            Drop your GeM Bid PDF here, or{' '}
            <span className="underline decoration-slate-400 underline-offset-2">browse</span>
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Supports GeM Bid PDFs including ATC &amp; Buyer Specific Terms up to 50 MB
          </p>
        </div>

        {selectedFile && (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <FileText className="h-4 w-4 shrink-0 text-slate-600" />
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-slate-900">{selectedFile.name}</p>
                <p className="text-xs text-slate-500 tabular-nums">
                  {formatFileSize(selectedFile.size)} • Main Bid PDF
                </p>
              </div>
            </div>
            {!isAnalyzing && (
              <button
                type="button"
                onClick={() => {
                  setValidationError(null);
                  onSelectFile(null);
                }}
                className="rounded-md p-1 text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700"
                title="Remove selected PDF"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        )}

        {/* Optional Separate Buyer ATC PDF */}
        <div className="rounded-lg border border-slate-200 bg-slate-50/50 p-3.5">
          <label
            htmlFor="atc-pdf-input"
            className="block text-xs font-semibold uppercase tracking-wide text-slate-700"
          >
            Separate Buyer ATC PDF <span className="font-normal text-slate-400 normal-case">(Optional)</span>
          </label>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Attach if the GeM bid links to an external &ldquo;Buyer uploaded ATC document&rdquo;.
          </p>
          <input
            id="atc-pdf-input"
            ref={atcInputRef}
            type="file"
            accept="application/pdf,.pdf"
            disabled={isAnalyzing}
            onChange={(e) => handleCandidateAtcFile(e.target.files?.[0])}
            className="mt-2 block w-full text-xs text-slate-600 file:mr-3 file:cursor-pointer file:rounded-md file:border file:border-slate-300 file:bg-white file:px-2.5 file:py-1.5 file:text-xs file:font-medium file:text-slate-700 hover:file:bg-slate-50 disabled:opacity-60"
          />
          {atcFile && (
            <div className="mt-2 flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-medium text-slate-700">
                {atcFile.name} ({formatFileSize(atcFile.size)})
              </span>
              {!isAnalyzing && (
                <button
                  type="button"
                  onClick={() => {
                    setValidationError(null);
                    onSelectAtcFile(null);
                    if (atcInputRef.current) atcInputRef.current.value = '';
                  }}
                  className="shrink-0 font-medium text-rose-600 underline hover:text-rose-700"
                >
                  Remove ATC file
                </button>
              )}
            </div>
          )}
        </div>

        {!isSignedIn && (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-950">
            <span>Sign in with Google to get 2 free tender checks.</span>
            <button
              type="button"
              onClick={onSignIn}
              className="shrink-0 rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-slate-800"
            >
              Sign in
            </button>
          </div>
        )}

        {isSignedIn && credits === 0 && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900">
            <strong>0 credits left.</strong> Click <em>Run Eligibility Check</em> or{' '}
            <strong>+ Buy Credits</strong> to top up via UPI/Card.
          </div>
        )}

        {activeError && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs text-rose-900"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <div className="flex-1 leading-relaxed">{activeError}</div>
            <button
              type="button"
              onClick={() => {
                setValidationError(null);
                onDismissError();
              }}
              className="rounded p-0.5 text-rose-500 transition hover:bg-rose-100 hover:text-rose-800"
              aria-label="Dismiss error"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!selectedFile || isAnalyzing}
            onClick={isSignedIn ? onAnalyze : onSignIn}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            {isAnalyzing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Auditing GeM Tender ({elapsedSeconds}s)...</span>
              </>
            ) : !isSignedIn ? (
              <>
                <Sparkles className="h-4 w-4" />
                <span>Sign in with Google to Run Check</span>
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                <span>Run Eligibility Check</span>
              </>
            )}
          </button>

          {isAnalyzing && (
            <button
              type="button"
              onClick={onCancel}
              className="shrink-0 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 hover:text-slate-900"
            >
              Cancel
            </button>
          )}
        </div>

        {isAnalyzing && (
          <p className="text-center text-xs text-slate-500">
            Extracting bid summary, eligibility criteria, MSE/EMD rules, mandatory docs &amp; ATC
            red flags via Gemini Flash...
          </p>
        )}
      </div>
    </section>
  );
};
