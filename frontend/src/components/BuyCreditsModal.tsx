import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Coins,
  Loader2,
  ShieldCheck,
  Smartphone,
  X,
} from 'lucide-react';
import { createPaymentOrder, verifyPayment } from '../api';
import type { CreditPackId } from '../types';

interface BuyCreditsModalProps {
  isOpen: boolean;
  onClose: () => void;
  userEmail: string;
  getIdToken: () => Promise<string>;
  onCreditsUpdated: (newCredits: number, packLabel: string) => void;
  depletedReason?: boolean;
}

interface PackOption {
  id: CreditPackId;
  label: string;
  priceDisplay: string;
  perCheck: string;
  badge?: string;
}

const PACK_OPTIONS: PackOption[] = [
  {
    id: 'starter_10',
    label: '10 Tender Checks',
    priceDisplay: '₹199',
    perCheck: '₹19.90 / tender',
  },
  {
    id: 'pro_30',
    label: '30 Tender Checks',
    priceDisplay: '₹499',
    perCheck: '₹16.63 / tender',
    badge: 'Best Value',
  },
];

interface RazorpayHandlerResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

interface RazorpayInstance {
  open: () => void;
  on: (event: string, cb: (resp: { error?: { description?: string } }) => void) => void;
}

type RazorpayConstructor = new (options: Record<string, unknown>) => RazorpayInstance;

export const BuyCreditsModal: React.FC<BuyCreditsModalProps> = ({
  isOpen,
  onClose,
  userEmail,
  getIdToken,
  onCreditsUpdated,
  depletedReason = false,
}) => {
  const [processingPack, setProcessingPack] = useState<CreditPackId | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSelectPack = async (pack: PackOption) => {
    setModalError(null);

    const RazorpayCtor = (window as unknown as { Razorpay?: RazorpayConstructor }).Razorpay;
    if (!RazorpayCtor) {
      setModalError(
        'Razorpay checkout script could not be loaded. Check your internet connection and refresh the page.'
      );
      return;
    }

    setProcessingPack(pack.id);
    try {
      const idToken = await getIdToken();
      const data = await createPaymentOrder(pack.id, idToken);

      const rzp = new RazorpayCtor({
        key: data.key_id,
        amount: data.amount,
        currency: data.currency,
        name: 'GeM Bid Check',
        description: data.pack_label,
        order_id: data.order_id,
        prefill: {
          email: userEmail,
        },
        theme: {
          color: '#111827',
        },
        modal: {
          ondismiss: () => {
            setProcessingPack(null);
          },
        },
        handler: async (response: RazorpayHandlerResponse) => {
          try {
            const freshToken = await getIdToken();
            const verified = await verifyPayment(response, freshToken);
            setProcessingPack(null);
            onCreditsUpdated(verified.credits, data.pack_label);
            onClose();
          } catch (err) {
            setProcessingPack(null);
            setModalError(
              err instanceof Error
                ? err.message
                : 'Payment completed, but verification failed. Please refresh to sync credits.'
            );
          }
        },
      });

      rzp.on('payment.failed', (failureResp) => {
        setProcessingPack(null);
        setModalError(
          failureResp?.error?.description || 'Payment failed or was cancelled.'
        );
      });

      rzp.open();
    } catch (err) {
      setProcessingPack(null);
      setModalError(
        err instanceof Error ? err.message : 'Unable to start Razorpay checkout.'
      );
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="buy-credits-title"
    >
      <div className="relative w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <button
          type="button"
          disabled={Boolean(processingPack)}
          onClick={onClose}
          className="absolute top-4 right-4 rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
          aria-label="Close modal"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-900 text-white">
            <Coins className="h-5 w-5" />
          </div>
          <div>
            <h2 id="buy-credits-title" className="text-base font-bold text-slate-900">
              {depletedReason ? 'Out of Credits — Top Up to Continue' : 'Buy Tender Check Credits'}
            </h2>
            <p className="text-xs text-slate-500">
              Instant credit top-up · Credits never expire
            </p>
          </div>
        </div>

        <div className="mt-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900">
          <Smartphone className="h-4 w-4 shrink-0 text-emerald-700" />
          <span>
            Supports <strong>UPI (GPay, PhonePe, Paytm)</strong>, Credit/Debit Cards &amp;
            NetBanking
          </span>
        </div>

        {modalError && (
          <div className="mt-4 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-900">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>{modalError}</span>
          </div>
        )}

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {PACK_OPTIONS.map((pack) => {
            const isBusy = processingPack === pack.id;
            const disabled = Boolean(processingPack);

            return (
              <button
                key={pack.id}
                type="button"
                disabled={disabled}
                onClick={() => handleSelectPack(pack)}
                className={`relative flex flex-col justify-between rounded-xl border p-4 text-left transition ${
                  pack.badge
                    ? 'border-slate-900 bg-slate-50/80 ring-1 ring-slate-900/10 hover:bg-slate-100/80'
                    : 'border-slate-200 bg-white hover:border-slate-400 hover:bg-slate-50/60'
                } disabled:cursor-not-allowed disabled:opacity-60`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">{pack.label}</span>
                    {pack.badge && (
                      <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold tracking-wide text-white uppercase">
                        {pack.badge}
                      </span>
                    )}
                  </div>
                  <div className="mt-2 flex items-baseline gap-1.5">
                    <span className="text-2xl font-bold text-slate-900 tabular-nums">
                      {pack.priceDisplay}
                    </span>
                    <span className="text-xs text-slate-500 tabular-nums">({pack.perCheck})</span>
                  </div>
                </div>

                <div className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white">
                  {isBusy ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Opening Checkout...</span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Pay {pack.priceDisplay}</span>
                    </>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        <div className="mt-4 flex items-center justify-between text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            Secured by Razorpay · HMAC verified
          </span>
          <span>1 credit = 1 full PDF + ATC audit</span>
        </div>
      </div>
    </div>
  );
};
