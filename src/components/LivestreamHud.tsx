import { useEffect, useState } from 'react';
import { Radio } from 'lucide-react';
import type { Incident } from '../types/pulse';

export type LivestreamStage = 'idle' | 'rit' | 'rev';
export type LivestreamPace = 'fast' | 'normal' | 'relaxed';

export const LIVESTREAM_PACE_PRESETS: Record<
  LivestreamPace,
  { label: string; sub: string; ritMs: number; revMs: number }
> = {
  fast: { label: 'Vlot', sub: '13s / 9s', ritMs: 13_000, revMs: 9_000 },
  normal: { label: 'Normaal', sub: '19s / 13s', ritMs: 19_000, revMs: 13_000 },
  relaxed: { label: 'Rustig', sub: '26s / 17s', ritMs: 26_000, revMs: 17_000 },
};

interface LivestreamHudProps {
  stage: LivestreamStage;
  incident: Incident | null;
  queueCount: number;
  stageStartedAt: number;
  stageDurationMs: number;
  escHoldProgress: number; // 0..1
}

/**
 * Refined, discreet floating broadcast indicator matching Pulse 112's frosted glass
 * navigation surface so viewers experience the authentic website front and center.
 */
export function LivestreamHud({
  stage,
  incident,
  queueCount,
  stageStartedAt,
  stageDurationMs,
  escHoldProgress,
}: LivestreamHudProps) {
  const [stageProgress, setStageProgress] = useState(0);

  useEffect(() => {
    if (stage === 'idle' || stageDurationMs <= 0) {
      setStageProgress(0);
      return;
    }
    let rafId = 0;
    const tick = () => {
      const elapsed = Date.now() - stageStartedAt;
      const pct = Math.min(1, Math.max(0, elapsed / stageDurationMs));
      setStageProgress(pct);
      if (pct < 1) {
        rafId = window.requestAnimationFrame(tick);
      }
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [stage, stageStartedAt, stageDurationMs]);

  const escActive = escHoldProgress > 0.02;
  const escRemainingSec = Math.max(0, (1 - escHoldProgress) * 2);
  const ringCircumference = 2 * Math.PI * 26;
  const ringOffset = ringCircumference * (1 - Math.min(1, Math.max(0, escHoldProgress)));

  return (
    <>
      {/* Sleek circular hold-to-exit ring (only visible while actively holding Escape) */}
      {escActive && (
        <div
          className="fixed inset-0 z-[1200] pointer-events-none flex items-center justify-center p-4 bg-black/25 backdrop-blur-[2px]"
          aria-live="polite"
        >
          <div className="p112-nav-glass rounded-3xl px-7 py-6 flex flex-col items-center gap-3 shadow-2xl">
            <div className="relative w-16 h-16 flex items-center justify-center">
              <svg className="w-16 h-16 -rotate-90" viewBox="0 0 64 64" aria-hidden="true">
                <circle
                  cx="32"
                  cy="32"
                  r="26"
                  fill="none"
                  stroke="var(--p112-outline)"
                  strokeWidth="5"
                />
                <circle
                  cx="32"
                  cy="32"
                  r="26"
                  fill="none"
                  stroke="var(--p112-prio1)"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                />
              </svg>
              <span className="absolute text-sm font-mono-data font-bold p112-text">
                {escRemainingSec.toFixed(1)}s
              </span>
            </div>
            <div className="text-center">
              <p className="text-sm font-bold p112-text">Livestream stoppen…</p>
              <p className="text-[11px] p112-text-muted mt-0.5">Blijf Esc ingedrukt houden</p>
            </div>
          </div>
        </div>
      )}

      {/* Subtle frosted-glass LIVE indicator sitting discreetly above the real bottom nav */}
      <div
        className="fixed left-3 bottom-[84px] sm:left-auto sm:right-4 sm:bottom-[86px] z-[900] pointer-events-none"
        role="status"
        aria-live="polite"
      >
        <div
          className="p112-nav-glass rounded-2xl overflow-hidden transition-colors duration-300"
          style={{
            borderColor: stage === 'idle' ? 'var(--p112-outline)' : 'var(--p112-prio1)',
          }}
        >
          {stage !== 'idle' && (
            <div className="h-[2.5px] w-full p112-surface-variant overflow-hidden">
              <div
                className="h-full"
                style={{
                  width: `${(stageProgress * 100).toFixed(2)}%`,
                  backgroundColor: 'var(--p112-prio1)',
                }}
              />
            </div>
          )}
          <div className="px-3 py-1.5 flex items-center gap-2 text-[11px]">
            <span
              className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider shrink-0"
              style={{ color: 'var(--p112-prio1)' }}
            >
              <span className="relative flex h-2 w-2" aria-hidden="true">
                <span
                  className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-75"
                  style={{ backgroundColor: 'var(--p112-prio1)' }}
                />
                <span
                  className="relative inline-flex rounded-full h-2 w-2"
                  style={{ backgroundColor: 'var(--p112-prio1)' }}
                />
              </span>
              <Radio className="w-3 h-3" aria-hidden="true" />
              Live
            </span>

            <span className="p112-text-muted opacity-50" aria-hidden="true">
              ·
            </span>

            <span className="p112-text font-medium truncate max-w-[165px] sm:max-w-[220px]">
              {stage === 'idle' || !incident
                ? 'Wacht op melding'
                : stage === 'rit'
                  ? '1/2 · Melding & Rit-HUD'
                  : '2/2 · Risicokaart / REV'}
            </span>

            {queueCount > 0 && (
              <span
                className="px-1.5 py-0.5 rounded-md font-mono-data text-[10px] font-bold shrink-0"
                style={{
                  backgroundColor: 'var(--p112-surface-variant)',
                  color: 'var(--p112-text)',
                }}
              >
                +{queueCount} wachtend
              </span>
            )}

            <span className="hidden md:inline p112-text-muted border-l p112-border pl-2 whitespace-nowrap text-[10px]">
              Esc 2s = stop
            </span>
          </div>
        </div>
      </div>
    </>
  );
}
