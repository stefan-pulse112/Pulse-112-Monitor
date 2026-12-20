import { Discipline } from '../types/pulse';

export interface DisciplineVisual {
  label: string;
  shortLabel: string;
  colorLight: string;
  colorDark: string;
  cssVar: string;
  turnoutSeconds: number;
}

export const DISCIPLINE_META: Record<Discipline, DisciplineVisual> = {
  BRANDWEER: {
    label: 'Brandweer',
    shortLabel: 'BRW',
    colorLight: '#C2410C',
    colorDark: '#FB923C',
    cssVar: 'var(--p112-brandweer)',
    turnoutSeconds: 75,
  },
  AMBULANCE: {
    label: 'Ambulance',
    shortLabel: 'AMB',
    colorLight: '#A16207',
    colorDark: '#FACC15',
    cssVar: 'var(--p112-ambulance)',
    turnoutSeconds: 45,
  },
  POLITIE: {
    label: 'Politie',
    shortLabel: 'POL',
    colorLight: '#1D4ED8',
    colorDark: '#93C5FD',
    cssVar: 'var(--p112-politie)',
    turnoutSeconds: 30,
  },
  TRAUMAHELI: {
    label: 'Traumaheli',
    shortLabel: 'MMT',
    colorLight: '#0F766E',
    colorDark: '#5EEAD4',
    cssVar: 'var(--p112-traumaheli)',
    turnoutSeconds: 180,
  },
  KNRM: {
    label: 'KNRM',
    shortLabel: 'KNRM',
    colorLight: '#0369A1',
    colorDark: '#7DD3FC',
    cssVar: 'var(--p112-knrm)',
    turnoutSeconds: 240,
  },
  OVERIG: {
    label: 'Overig',
    shortLabel: 'P2000',
    colorLight: '#5A606A',
    colorDark: '#9AA2AE',
    cssVar: 'var(--p112-text-muted)',
    turnoutSeconds: 60,
  },
};

export const ALL_DISCIPLINES: Discipline[] = [
  'BRANDWEER',
  'AMBULANCE',
  'POLITIE',
  'TRAUMAHELI',
  'KNRM',
];

export const MONITOR_DISCIPLINES: Discipline[] = [
  'BRANDWEER',
  'AMBULANCE',
  'POLITIE',
  'KNRM',
];

export function getDisciplineHex(discipline: Discipline, isDark: boolean): string {
  const meta = DISCIPLINE_META[discipline] || DISCIPLINE_META.OVERIG;
  return isDark ? meta.colorDark : meta.colorLight;
}

export function getPriorityHex(priority: number, isDark: boolean): string {
  if (priority === 1) return isDark ? '#F87171' : '#C81E1E';
  if (priority === 2) return isDark ? '#FB923C' : '#C2410C';
  return isDark ? '#9AA2AE' : '#5A606A';
}

export function formatRelativeNl(timestampMillis: number, nowMillis = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((nowMillis - timestampMillis) / 1000));
  if (diffSec < 15) return 'zojuist';
  if (diffSec < 60) return `${diffSec}s geleden`;
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m geleden`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}u geleden`;
  const days = Math.floor(hr / 24);
  return `${days}d geleden`;
}

export function formatDurationMmSs(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
