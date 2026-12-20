import { useState } from 'react';
import { KeyRound, LogIn, LogOut, ShieldAlert } from 'lucide-react';
import { User } from 'firebase/auth';
import { BetaAccessRecord } from '../types/pulse';
import { InstallBanner, OfflineBanner } from './InstallBanner';

interface BetaGateViewProps {
  mode: 'loading' | 'signin' | 'invite';
  user: User | null;
  myAccess: BetaAccessRecord | null;
  authLoading: boolean;
  authError: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onRedeemCode: (code: string) => Promise<void>;
}

export function BetaGateView({
  mode,
  user,
  myAccess,
  authLoading,
  authError,
  onSignIn,
  onSignOut,
  onRedeemCode,
}: BetaGateViewProps) {
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);

  const isRevoked = myAccess?.status === 'revoked';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = code.trim().toUpperCase();
    if (!trimmed) {
      setCodeError('Vul eerst een uitnodigingscode in.');
      return;
    }
    setSubmitting(true);
    setCodeError(null);
    try {
      await onRedeemCode(trimmed);
      setCode('');
    } catch (err) {
      setCodeError(err instanceof Error ? err.message : 'Uitnodigingscode ongeldig.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-dvh p112-bg p112-text pt-safe px-safe pb-safe flex flex-col">
      <OfflineBanner />
      <InstallBanner />

      <div className="flex-1 flex flex-col items-center justify-center px-5 py-10">
        <div className="w-full max-w-[390px] p112-surface border p112-border rounded-3xl p-6 space-y-5 animate-p112-in">
          {/* Brand Header */}
          <div className="flex flex-col items-center text-center">
            <img
              src="/assets/aistudio/image_d635d1a0.png"
              alt="Pulse 112 Monitor logo"
              className="w-16 h-16 rounded-2xl object-cover shadow-sm"
            />
            <h1 className="text-lg font-bold tracking-tight p112-text mt-3.5">
              Pulse 112 Monitor
            </h1>
            <p className="text-xs font-medium p112-text-muted mt-0.5">
              Besloten Beta · iPhone Web Install
            </p>
          </div>

          {/* Loading state while Auth / Firestore access check runs */}
          {mode === 'loading' && (
            <div className="py-5 flex flex-col items-center gap-3 text-center">
              <div
                className="w-8 h-8 rounded-full border-[2.5px] border-t-transparent animate-spin"
                style={{ borderColor: 'var(--p112-outline)', borderTopColor: 'var(--p112-prio1)' }}
                aria-hidden="true"
              />
              <p className="text-xs font-medium p112-text-muted">
                {user ? 'Account & beta-toegang controleren…' : 'Bezig met opstarten…'}
              </p>
            </div>
          )}

          {/* Step 1: Google Sign-In Required */}
          {mode === 'signin' && (
            <div className="space-y-4">
              <div className="p112-surface-variant border p112-border rounded-2xl p-3.5 text-xs p112-text-muted leading-relaxed">
                Log eerst in met je <strong className="p112-text">Google-account</strong>. Daarna vul je eenmalig een uitnodigingscode in van een beheerder om toegang te krijgen.
              </div>

              {authError && (
                <p
                  className="text-xs font-medium text-center leading-snug"
                  style={{ color: 'var(--p112-prio1)' }}
                  role="alert"
                >
                  {authError}
                </p>
              )}

              <button
                type="button"
                onClick={onSignIn}
                disabled={authLoading}
                className="w-full min-h-[48px] rounded-2xl p112-primary-bg text-sm font-semibold inline-flex items-center justify-center gap-2.5 active:scale-[0.98] transition-transform disabled:opacity-60"
              >
                {authLoading ? (
                  <>
                    <span
                      className="w-4 h-4 rounded-full border-2 border-current border-t-transparent animate-spin"
                      aria-hidden="true"
                    />
                    Bezig met inloggen…
                  </>
                ) : (
                  <>
                    <LogIn className="w-4 h-4" aria-hidden="true" />
                    Inloggen met Google
                  </>
                )}
              </button>
            </div>
          )}

          {/* Step 2: Invite Code Required */}
          {mode === 'invite' && user && (
            <div className="space-y-4">
              {/* Signed-in user chip */}
              <div className="p112-surface-variant border p112-border rounded-2xl p-3 flex items-center gap-3">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="w-9 h-9 rounded-full shrink-0 border p112-border"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-full p112-surface flex items-center justify-center text-xs font-bold p112-text shrink-0">
                    {(user.displayName || user.email || '?').charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold p112-text truncate">
                    {user.displayName || 'Google-account'}
                  </p>
                  <p className="text-[11px] p112-text-muted truncate">{user.email}</p>
                </div>
              </div>

              {isRevoked && (
                <div
                  className="rounded-2xl border p-3 flex items-start gap-2.5 text-xs leading-snug"
                  style={{ borderColor: 'var(--p112-prio1)', color: 'var(--p112-prio1)' }}
                  role="alert"
                >
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>
                    Je eerdere beta-toegang is ingetrokken. Vraag een nieuwe code aan bij een beheerder.
                  </span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3">
                <div>
                  <label
                    htmlFor="beta-invite-input"
                    className="block text-xs font-semibold p112-text mb-1.5"
                  >
                    Uitnodigingscode
                  </label>
                  <div className="relative">
                    <KeyRound
                      className="w-4 h-4 p112-text-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="beta-invite-input"
                      type="text"
                      autoCapitalize="characters"
                      autoCorrect="off"
                      spellCheck={false}
                      value={code}
                      onChange={(e) => {
                        setCode(e.target.value.toUpperCase());
                        if (codeError) setCodeError(null);
                      }}
                      placeholder="BIJV. PULSE-IOS-2026"
                      className="w-full h-12 pl-10 pr-3 rounded-2xl p112-surface-variant border p112-border text-sm font-mono-data uppercase p112-text placeholder:text-[var(--p112-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--p112-primary)]"
                    />
                  </div>
                  <p className="text-[11px] p112-text-muted mt-1.5 leading-snug">
                    Vul de persoonlijke code in die een beheerder in het Beheerderportaal heeft gegenereerd.
                  </p>
                </div>

                {codeError && (
                  <p
                    className="text-xs font-medium leading-snug"
                    style={{ color: 'var(--p112-prio1)' }}
                    role="alert"
                  >
                    {codeError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full min-h-[48px] rounded-2xl p112-primary-bg text-sm font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.98] transition-transform disabled:opacity-60"
                >
                  {submitting ? (
                    <>
                      <span
                        className="w-4 h-4 rounded-full border-2 border-current border-t-transparent animate-spin"
                        aria-hidden="true"
                      />
                      Code controleren…
                    </>
                  ) : (
                    'Toegang activeren'
                  )}
                </button>
              </form>

              <button
                type="button"
                onClick={onSignOut}
                className="w-full min-h-[42px] rounded-xl p112-surface-variant p112-text-muted text-xs font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                Uitloggen / ander account
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
