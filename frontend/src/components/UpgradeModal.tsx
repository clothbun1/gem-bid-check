import React from 'react';
import { Lock, Sparkles, X } from 'lucide-react';

interface UpgradeModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const UpgradeModal: React.FC<UpgradeModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upgrade-modal-title"
    >
      <div className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          aria-label="Close modal"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
          <Lock className="h-5 w-5" />
        </div>

        <h2 id="upgrade-modal-title" className="text-base font-bold text-slate-900">
          Free Trial Complete — Upgrade Coming Soon
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          You have used both of your 2 free GeM tender compliance checks. Paid credit packs and
          Razorpay checkout are coming in the next milestone.
        </p>

        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
          <div className="flex items-center gap-1.5 font-semibold text-slate-900">
            <Sparkles className="h-3.5 w-3.5 text-amber-600" />
            <span>What stays available now</span>
          </div>
          <p className="mt-1 leading-relaxed text-slate-600">
            Your saved Company Profile and your last analyzed tender report remain accessible for
            printing or PDF export.
          </p>
        </div>

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};
