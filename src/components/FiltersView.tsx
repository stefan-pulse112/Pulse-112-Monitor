import { useMemo, useState } from 'react';
import { LocateFixed, Plus, RotateCcw, Search, Trash2, X } from 'lucide-react';
import { Discipline, FilterState, Incident, SavedFilterProfile } from '../types/pulse';
import { MONITOR_DISCIPLINES, DISCIPLINE_META, getDisciplineHex } from '../lib/theme';
import { NL_PROVINCES, NL_REGIONS } from '../lib/geo';
import { buildMunicipalityOptions, splitCityList } from '../lib/municipalities';
import { DEFAULT_FILTERS } from '../lib/storage';

interface FiltersViewProps {
  filters: FilterState;
  onUpdate: (next: FilterState) => void;
  profiles: SavedFilterProfile[];
  onSaveProfile: (name: string) => void;
  onToggleProfile: (id: string) => void;
  onDeleteProfile: (id: string) => void;
  liveLocationError?: string | null;
  isDark: boolean;
  matchingCount: number;
  liveIncidents?: Incident[];
}

const FEED_OPTIONS: Array<{ id: FilterState['feedSource']; label: string }> = [
  { id: 'combined', label: 'Gecombineerd (Aanbevolen)' },
  { id: 'all', label: 'Alarmeringen.nl — Alle' },
  { id: 'sirenes', label: 'Sirenes.app — RSS' },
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

export function FiltersView({
  filters,
  onUpdate,
  profiles,
  onSaveProfile,
  onToggleProfile,
  onDeleteProfile,
  liveLocationError,
  isDark,
  matchingCount,
  liveIncidents = [],
}: FiltersViewProps) {
  const [locating, setLocating] = useState(false);
  const [locMsg, setLocMsg] = useState('');
  const [profileName, setProfileName] = useState('');
  const [citySearch, setCitySearch] = useState('');
  const [cityPickerOpen, setCityPickerOpen] = useState(false);

  const activeProfilesCount = profiles.filter((p) => p.enabled).length;

  const selectedCities = useMemo(() => splitCityList(filters.city), [filters.city]);
  const selectedCitySet = useMemo(
    () => new Set(selectedCities.map((c) => c.toLowerCase())),
    [selectedCities]
  );

  const allMunicipalityOptions = useMemo(
    () => buildMunicipalityOptions(filters.province, filters.region, liveIncidents),
    [filters.province, filters.region, liveIncidents]
  );

  const filteredMunicipalities = useMemo(() => {
    const q = citySearch.trim().toLowerCase();
    const list = q
      ? allMunicipalityOptions.filter((name) => name.toLowerCase().includes(q))
      : allMunicipalityOptions;
    return list.slice(0, 60);
  }, [allMunicipalityOptions, citySearch]);

  const trimmedCitySearch = citySearch.trim();
  const exactMatchExists = useMemo(() => {
    const low = trimmedCitySearch.toLowerCase();
    if (!low) return true;
    return allMunicipalityOptions.some((name) => name.toLowerCase() === low);
  }, [allMunicipalityOptions, trimmedCitySearch]);

  const addCityToken = (name: string) => {
    const clean = name.trim();
    if (!clean) return;
    if (selectedCitySet.has(clean.toLowerCase())) {
      setCitySearch('');
      return;
    }
    const next = [...selectedCities, clean].join(', ');
    onUpdate({ ...filters, city: next });
    setCitySearch('');
  };

  const removeCityToken = (name: string) => {
    const low = name.toLowerCase();
    const next = selectedCities.filter((c) => c.toLowerCase() !== low).join(', ');
    onUpdate({ ...filters, city: next });
  };

  const handleAddProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = profileName.trim();
    if (!clean) return;
    onSaveProfile(clean);
    setProfileName('');
  };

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
        {/* Saved Filter Profiles (multiple active simultaneously with OR logic) */}
        <section className="p112-surface border p112-border rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-xs font-semibold p112-text">Filterprofielen</h2>
              <p className="text-[11px] p112-text-muted mt-0.5">
                Zet meerdere profielen tegelijk aan (OF-logica).
              </p>
            </div>
            <span
              className={`shrink-0 h-6 px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center ${
                activeProfilesCount > 0
                  ? 'p112-primary-bg'
                  : 'p112-surface-variant border p112-border p112-text-muted'
              }`}
            >
              {activeProfilesCount} actief
            </span>
          </div>

          <form onSubmit={handleAddProfile} className="flex items-center gap-2">
            <input
              type="text"
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              maxLength={40}
              placeholder="Naam voor nieuw profiel (bijv. Thuis, Werk)…"
              className="flex-1 min-w-0 h-10 px-3 rounded-xl p112-surface-variant border p112-border text-xs p112-text placeholder:text-[var(--p112-text-muted)]"
            />
            <button
              type="submit"
              disabled={!profileName.trim()}
              className="shrink-0 h-10 px-3 rounded-xl p112-primary-bg text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Opslaan
            </button>
          </form>

          {profiles.length === 0 ? (
            <p className="text-[11px] p112-text-muted">
              Stel hieronder je filters in en bewaar ze als profiel om snel te combineren.
            </p>
          ) : (
            <div className="divide-y p112-border">
              {profiles.map((prof) => {
                const details: string[] = [];
                if (prof.filters.city) details.push(prof.filters.city);
                else if (prof.filters.region) details.push(prof.filters.region);
                else if (prof.filters.province) details.push(prof.filters.province);
                if (prof.filters.radiusKm > 0) {
                  details.push(
                    prof.filters.useLiveLocation
                      ? `Buurt ${prof.filters.radiusKm} km`
                      : `${prof.filters.radiusKm} km`
                  );
                }
                if (prof.filters.capcodeQuery.trim()) details.push('Capcode');
                if (prof.filters.disciplines.length < 4) {
                  details.push(
                    prof.filters.disciplines.map((d) => DISCIPLINE_META[d]?.shortLabel || d).join('/')
                  );
                }
                return (
                  <div key={prof.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold p112-text truncate">{prof.name}</p>
                      <p className="text-[11px] p112-text-muted truncate">
                        {details.length > 0 ? details.join(' · ') : 'Alle meldingen'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={prof.enabled}
                        aria-label={`Profiel ${prof.name} ${prof.enabled ? 'uitzetten' : 'aanzetten'}`}
                        onClick={() => onToggleProfile(prof.id)}
                        className={`w-11 h-6 rounded-full p-0.5 transition-colors ${
                          prof.enabled
                            ? 'p112-primary-bg'
                            : 'p112-surface-variant border p112-border'
                        }`}
                      >
                        <span
                          className={`block w-5 h-5 rounded-full transition-transform ${
                            prof.enabled
                              ? 'translate-x-5 bg-[var(--p112-primary-text)]'
                              : 'translate-x-0 bg-[var(--p112-text-muted)]'
                          }`}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteProfile(prof.id)}
                        aria-label={`Profiel ${prof.name} verwijderen`}
                        className="w-8 h-8 rounded-lg p112-surface-variant flex items-center justify-center p112-text-muted hover:opacity-80"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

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

          <div className="space-y-3">
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-[11px] p112-text-muted">
                  Gemeente / plaats ({allMunicipalityOptions.length} beschikbaar)
                </label>
                {selectedCities.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onUpdate({ ...filters, city: '' })}
                    className="text-[11px] font-semibold p112-text-muted hover:opacity-80"
                  >
                    Wis alles
                  </button>
                )}
              </div>

              {selectedCities.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {selectedCities.map((city) => (
                    <span
                      key={city}
                      className="h-7 pl-2.5 pr-1 rounded-full p112-primary-bg text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <span>{city}</span>
                      <button
                        type="button"
                        onClick={() => removeCityToken(city)}
                        aria-label={`Verwijder ${city}`}
                        className="w-5 h-5 rounded-full flex items-center justify-center hover:opacity-80"
                      >
                        <X className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                </div>
              )}

              <div className="relative">
                <Search
                  className="w-4 h-4 p112-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={citySearch}
                  onFocus={() => setCityPickerOpen(true)}
                  onChange={(e) => {
                    setCitySearch(e.target.value);
                    setCityPickerOpen(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && trimmedCitySearch) {
                      e.preventDefault();
                      addCityToken(trimmedCitySearch);
                    }
                  }}
                  placeholder="Zoek gemeente of typ een plaatsnaam…"
                  className="w-full h-11 pl-9 pr-9 rounded-xl p112-surface-variant border p112-border text-sm p112-text placeholder:text-[var(--p112-text-muted)]"
                />
                {citySearch && (
                  <button
                    type="button"
                    onClick={() => setCitySearch('')}
                    aria-label="Zoekveld wissen"
                    className="w-8 h-8 absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center justify-center p112-text-muted animate-p112-icon"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {(cityPickerOpen || trimmedCitySearch.length > 0) && (
                <div className="rounded-xl p112-surface-variant border p112-border p-2 space-y-2 animate-p112-banner">
                  {trimmedCitySearch && !exactMatchExists && (
                    <button
                      type="button"
                      onClick={() => addCityToken(trimmedCitySearch)}
                      className="w-full min-h-[38px] px-3 rounded-lg p112-primary-bg text-xs font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
                    >
                      <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Gebruik &lsquo;{trimmedCitySearch}&rsquo; als gemeente / plaats</span>
                    </button>
                  )}

                  {filteredMunicipalities.length === 0 ? (
                    <p className="text-[11px] p112-text-muted px-2 py-1">
                      Geen vaste gemeente gevonden voor &lsquo;{trimmedCitySearch}&rsquo;. Gebruik de knop hierboven om deze plaatsnaam toch toe te voegen.
                    </p>
                  ) : (
                    <div className="max-h-48 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {filteredMunicipalities.map((name) => {
                        const isPicked = selectedCitySet.has(name.toLowerCase());
                        return (
                          <button
                            key={name}
                            type="button"
                            onClick={() => (isPicked ? removeCityToken(name) : addCityToken(name))}
                            className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-medium text-left truncate border transition-colors ${
                              isPicked
                                ? 'p112-primary-bg border-transparent font-semibold'
                                : 'p112-surface p112-text p112-border hover:opacity-85'
                            }`}
                          >
                            {name}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex justify-end pt-1 border-t p112-border">
                    <button
                      type="button"
                      onClick={() => setCityPickerOpen(false)}
                      className="text-[11px] font-semibold p112-text-muted px-2 py-1"
                    >
                      Sluiten
                    </button>
                  </div>
                </div>
              )}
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

        {/* Straal & In mijn buurt (live locatie) */}
        <section className="p112-surface border p112-border rounded-2xl p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-xs font-semibold p112-text">In mijn buurt (live locatie)</h2>
              <p className="text-[11px] p112-text-muted mt-0.5 leading-snug">
                Verplaatst de straal automatisch mee zodra jij onderweg bent.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(filters.useLiveLocation)}
              aria-label="In mijn buurt live locatie aan of uit"
              onClick={() => {
                const nextLive = !filters.useLiveLocation;
                onUpdate({
                  ...filters,
                  useLiveLocation: nextLive,
                  radiusKm: nextLive && filters.radiusKm === 0 ? 15 : filters.radiusKm,
                  centerLabel: nextLive ? 'Live locatie (GPS)' : filters.centerLabel,
                });
              }}
              className={`shrink-0 w-11 h-6 rounded-full p-0.5 transition-colors ${
                filters.useLiveLocation
                  ? 'p112-primary-bg'
                  : 'p112-surface-variant border p112-border'
              }`}
            >
              <span
                className={`block w-5 h-5 rounded-full transition-transform ${
                  filters.useLiveLocation
                    ? 'translate-x-5 bg-[var(--p112-primary-text)]'
                    : 'translate-x-0 bg-[var(--p112-text-muted)]'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1 border-t p112-border">
            <span className="text-xs font-medium p112-text">Afstandsstraal</span>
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
              Middelpunt: {filters.useLiveLocation ? 'Live locatie (automatisch)' : filters.centerLabel}
            </span>
            <button
              type="button"
              onClick={useCurrentLocation}
              disabled={locating}
              className="shrink-0 min-h-[38px] px-3 rounded-xl p112-surface-variant p112-text font-semibold inline-flex items-center gap-1.5"
            >
              <LocateFixed className="w-3.5 h-3.5" aria-hidden="true" />
              {locating ? 'Zoeken…' : 'Eenmalig'}
            </button>
          </div>
          {liveLocationError && (
            <p className="text-[11px]" style={{ color: 'var(--p112-prio1)' }}>
              {liveLocationError}
            </p>
          )}
          {locMsg && <p className="text-[11px] p112-text-muted">{locMsg}</p>}
        </section>
      </div>
    </div>
  );
}
