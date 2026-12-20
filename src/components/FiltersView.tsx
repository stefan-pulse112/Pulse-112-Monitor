import { useState } from 'react';
import { LocateFixed, RotateCcw } from 'lucide-react';
import { Discipline, FilterState } from '../types/pulse';
import { MONITOR_DISCIPLINES, DISCIPLINE_META, getDisciplineHex } from '../lib/theme';
import { NL_PROVINCES, NL_REGIONS } from '../lib/geo';
import { DEFAULT_FILTERS } from '../lib/storage';

interface FiltersViewProps {
  filters: FilterState;
  onUpdate: (next: FilterState) => void;
  isDark: boolean;
  matchingCount: number;
}

const FEED_OPTIONS: Array<{ id: FilterState['feedSource']; label: string }> = [
  { id: 'combined', label: 'Gecombineerd (Aanbevolen)' },
  { id: 'all', label: 'Alarmeringen.nl — Alle' },
  { id: 'sirenes', label: 'Sirenes.app — RSS' },
  { id: 'p2000alarm', label: 'p2000alarm.nl — Monitor' },
  { id: 'brandweer', label: 'Alarmeringen.nl — Brandweer' },
  { id: 'ambulance', label: 'Alarmeringen.nl — Ambulance' },
  { id: 'politie', label: 'Alarmeringen.nl — Politie' },
  { id: 'knrm', label: 'Alarmeringen.nl — KNRM' },
];

const PRIORITY_OPTIONS = [
  { value: 1, label: 'PRIO 1 / A1' },
  { value: 2, label: 'PRIO 2 / A2' },
  { value: 3, label: 'PRIO 3 / B1 / B2' },
  { value: 0, label: 'Info / Overig' },
];

export function FiltersView({ filters, onUpdate, isDark, matchingCount }: FiltersViewProps) {
  const [locating, setLocating] = useState(false);
  const [locMsg, setLocMsg] = useState('');

  const toggleDiscipline = (d: Discipline) => {
    const exists = filters.disciplines.includes(d);
    const next = exists ? filters.disciplines.filter((x) => x !== d) : [...filters.disciplines, d];
    if (next.length === 0) return;
    onUpdate({ ...filters, disciplines: next });
  };

  const togglePriority = (p: number) => {
    const exists = filters.priorities.includes(p);
    const next = exists ? filters.priorities.filter((x) => x !== p) : [...filters.priorities, p];
    if (next.length === 0) return;
    onUpdate({ ...filters, priorities: next });
  };

  const useCurrentLocation = () => {
    if (!navigator.geolocation) {
      setLocMsg('Locatiebepaling wordt niet ondersteund op dit apparaat.');
      return;
    }
    setLocating(true);
    setLocMsg('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        onUpdate({
          ...filters,
          centerLat: Number(pos.coords.latitude.toFixed(4)),
          centerLon: Number(pos.coords.longitude.toFixed(4)),
          centerLabel: 'Huidige locatie',
          radiusKm: filters.radiusKm === 0 ? 25 : filters.radiusKm,
        });
        setLocMsg('Huidige locatie ingesteld.');
        setLocating(false);
      },
      () => {
        setLocMsg('Geen toestemming voor locatie of GPS niet beschikbaar.');
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 8000 }
    );
  };

  return (
    <div className="pb-content-safe">
      <header className="sticky top-0 z-30 p112-surface border-b p112-border px-4 py-3 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-[15px] font-bold tracking-tight p112-text">Filters</h1>
          <p className="text-[11px] p112-text-muted font-mono-data">{matchingCount} meldingen zichtbaar</p>
        </div>
        <button
          type="button"
          onClick={() => onUpdate({ ...DEFAULT_FILTERS })}
          className="min-h-[38px] px-3 rounded-xl p112-surface-variant p112-text text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          Reset
        </button>
      </header>

      <div className="max-w-3xl mx-auto px-4 pt-4 space-y-4">
        {/* Feed Source */}
        <section className="p112-surface border p112-border rounded-2xl p-4 space-y-2.5">
          <h2 className="text-xs font-semibold p112-text">P2000 RSS-bron</h2>
          <select
            value={filters.feedSource}
            onChange={(e) => onUpdate({ ...filters, feedSource: e.target.value as FilterState['feedSource'] })}
            className="w-full h-11 px-3 rounded-xl p112-surface-variant border p112-border text-sm p112-text focus:outline-none focus:ring-2 focus:ring-[var(--p112-primary)]"
          >
            {FEED_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </section>

        {/* Hulpdiensten */}
        <section className="p112-surface border p112-border rounded-2xl p-4 space-y-3">
          <h2 className="text-xs font-semibold p112-text">Hulpdiensten</h2>
          <div className="flex flex-wrap gap-2">
            {MONITOR_DISCIPLINES.map((d) => {
              const active = filters.disciplines.includes(d);
              const hex = getDisciplineHex(d, isDark);
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => toggleDiscipline(d)}
                  aria-pressed={active}
                  className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold border transition-all inline-flex items-center gap-2 ${
                    active ? 'p112-surface p112-text' : 'p112-surface-variant p112-text-muted opacity-60'
                  }`}
                  style={{ borderColor: active ? hex : 'var(--p112-outline)' }}
                >
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: hex }} aria-hidden="true" />
                  {DISCIPLINE_META[d].label}
                </button>
              );
            })}
          </div>
          <p className="text-[11px] p112-text-muted leading-snug">
            MMT, Lifeliner en Politie Zulu staan voortaan op het aparte tabblad <strong className="p112-text">Luchtsteun</strong> met live radar.
          </p>
        </section>

        {/* Prioriteit */}
        <section className="p112-surface border p112-border rounded-2xl p-4 space-y-3">
          <h2 className="text-xs font-semibold p112-text">Prioriteit</h2>
          <div className="grid grid-cols-2 gap-2">
            {PRIORITY_OPTIONS.map((opt) => {
              const active = filters.priorities.includes(opt.value);
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => togglePriority(opt.value)}
                  aria-pressed={active}
                  className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold border transition-all ${
                    active ? 'p112-primary-bg border-transparent' : 'p112-surface-variant p112-text-muted p112-border'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </section>

        {/* Provincie, Regio, Gemeente */}
        <section className="p112-surface border p112-border rounded-2xl p-4 space-y-3">
          <h2 className="text-xs font-semibold p112-text">Gebied</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] p112-text-muted mb-1">Provincie</label>
              <select
                value={filters.province}
                onChange={(e) => onUpdate({ ...filters, province: e.target.value })}
                className="w-full h-11 px-3 rounded-xl p112-surface-variant border p112-border text-sm p112-text"
              >
                <option value="">Alle provincies</option>
                {NL_PROVINCES.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] p112-text-muted mb-1">Veiligheidsregio</label>
              <select
                value={filters.region}
                onChange={(e) => onUpdate({ ...filters, region: e.target.value })}
                className="w-full h-11 px-3 rounded-xl p112-surface-variant border p112-border text-sm p112-text"
              >
                <option value="">Alle regio’s</option>
                {NL_REGIONS.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] p112-text-muted mb-1">Gemeente / plaats</label>
              <input
                type="text"
                value={filters.city}
                onChange={(e) => onUpdate({ ...filters, city: e.target.value })}
                placeholder="Bijv. Rotterdam, Zwolle"
                className="w-full h-11 px-3 rounded-xl p112-surface-variant border p112-border text-sm p112-text placeholder:text-[var(--p112-text-muted)]"
              />
            </div>
            <div>
              <label className="block text-[11px] p112-text-muted mb-1">Capcodes (komma-gescheiden)</label>
              <input
                type="text"
                value={filters.capcodeQuery}
                onChange={(e) => onUpdate({ ...filters, capcodeQuery: e.target.value })}
                placeholder="Bijv. 1400999, 0900100"
                className="w-full h-11 px-3 rounded-xl p112-surface-variant border p112-border text-sm font-mono-data p112-text placeholder:text-[var(--p112-text-muted)]"
              />
            </div>
          </div>
        </section>

        {/* Straal */}
        <section className="p112-surface border p112-border rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-semibold p112-text">Afstandsstraal</h2>
            <span className="text-xs font-mono-data p112-text">
              {filters.radiusKm === 0 ? 'Uitgeschakeld' : `${filters.radiusKm} km`}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={filters.radiusKm}
            onChange={(e) => onUpdate({ ...filters, radiusKm: Number(e.target.value) })}
            className="w-full accent-[var(--p112-primary)]"
          />
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="p112-text-muted truncate">
              Middelpunt: {filters.centerLabel}
            </span>
            <button
              type="button"
              onClick={useCurrentLocation}
              disabled={locating}
              className="shrink-0 min-h-[38px] px-3 rounded-xl p112-surface-variant p112-text font-semibold inline-flex items-center gap-1.5"
            >
              <LocateFixed className="w-3.5 h-3.5" aria-hidden="true" />
              {locating ? 'Zoeken…' : 'Mijn locatie'}
            </button>
          </div>
          {locMsg && <p className="text-[11px] p112-text-muted">{locMsg}</p>}
        </section>
      </div>
    </div>
  );
}
