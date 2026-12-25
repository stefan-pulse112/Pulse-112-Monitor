import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Minimize2,
  Monitor as MonitorIcon,
  Moon,
  Navigation,
  RefreshCw,
  Route as RouteIcon,
  Search,
  ShieldAlert,
  Sun,
  X,
} from 'lucide-react';
import { Discipline, FilterState, Incident, SourceStatus, ThemeMode } from '../types/pulse';
import {
  DISCIPLINE_META,
  MONITOR_DISCIPLINES,
  formatRelativeNl,
  getDisciplineHex,
  getPriorityHex,
} from '../lib/theme';
import {
  buildGoogleMapsUrl,
  displayAddress,
  formatAlertTitle,
  getSecondarySummary,
  hasKnownAddress,
} from '../lib/geo';
import { LiveMap } from './LiveMap';

interface MonitorViewProps {
  incidents: Incident[];
  totalUnfilteredCount: number;
  loading: boolean;
  error: string | null;
  lastUpdatedAt: number | null;
  activeSources: string[];
  sourceStatuses?: SourceStatus[];
  filters: FilterState;
  onUpdateFilters: (next: FilterState) => void;
  activeProfilesCount?: number;
  proximityRadiusKm?: number;
  proximityLiveActive?: boolean;
  userLocation?: [number, number] | null;
  filterChipLabel?: string | null;
  onOpenFilters?: () => void;
  favoriteIds: Set<string>;
  onToggleFavorite: (incident: Incident) => void;
  onOpenRitHud: (incident: Incident) => void;
  onOpenRiskMap?: () => void;
  onRefresh: () => void;
  isDark: boolean;
  themeMode?: ThemeMode;
  onCycleTheme?: () => void;
  announcementBanner?: string;
}

export function MonitorView({
  incidents,
  totalUnfilteredCount,
  loading,
  error,
  lastUpdatedAt,
  activeSources,
  sourceStatuses = [],
  filters,
  onUpdateFilters,
  activeProfilesCount = 0,
  proximityRadiusKm = 0,
  proximityLiveActive = false,
  userLocation = null,
  filterChipLabel,
  onOpenFilters,
  favoriteIds,
  onToggleFavorite,
  onOpenRitHud,
  onOpenRiskMap,
  onRefresh,
  isDark,
  themeMode = 'system',
  onCycleTheme,
  announcementBanner,
}: MonitorViewProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<'feed' | 'map'>('feed');
  const [mapCollapsed, setMapCollapsed] = useState(false);
  const [mapExpanded, setMapExpanded] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => {
      window.dispatchEvent(new Event('resize'));
    }, 260);
    return () => window.clearTimeout(t);
  }, [mapCollapsed, mapExpanded]);

  const nowMillis = useMemo(() => Date.now(), [incidents, lastUpdatedAt]);

  // Animate newly arriving alert cards without re-animating the entire list on mount
  const knownIdsRef = useRef<Set<string> | null>(null);
  const [newIds, setNewIds] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    if (knownIdsRef.current === null) {
      if (incidents.length > 0) {
        knownIdsRef.current = new Set(incidents.map((i) => i.incidentId));
      }
      return;
    }
    const fresh: string[] = [];
    for (const inc of incidents) {
      if (!knownIdsRef.current.has(inc.incidentId)) {
        knownIdsRef.current.add(inc.incidentId);
        fresh.push(inc.incidentId);
      }
    }
    if (fresh.length > 0) {
      setNewIds((prev) => {
        const next = new Set(prev);
        for (const id of fresh) next.add(id);
        return next;
      });
      const timer = window.setTimeout(() => {
        setNewIds((prev) => {
          const next = new Set(prev);
          for (const id of fresh) next.delete(id);
          return next;
        });
      }, 450);
      return () => window.clearTimeout(timer);
    }
  }, [incidents]);

  const ThemeIcon = themeMode === 'dark' ? Moon : themeMode === 'light' ? Sun : MonitorIcon;
  const themeLabel =
    themeMode === 'dark' ? 'Donker thema' : themeMode === 'light' ? 'Licht thema' : 'Systeemthema';

  const toggleQuickDiscipline = (d: Discipline) => {
    const exists = filters.disciplines.includes(d);
    const next = exists
      ? filters.disciplines.filter((x) => x !== d)
      : [...filters.disciplines, d];
    if (next.length === 0) return;
    onUpdateFilters({ ...filters, disciplines: next });
  };

  return (
    <div className="pb-content-safe">
      {/* Compact Sticky App Header */}
      <header className="sticky top-0 z-30 p112-surface border-b p112-border px-4 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src="/assets/aistudio/image_d635d1a0.png"
            alt="Pulse 112 Monitor logo"
            className="w-8 h-8 rounded-lg shrink-0 object-cover"
          />
          <h1 className="text-[15px] font-bold tracking-tight p112-text whitespace-nowrap truncate">
            Pulse 112 Monitor
          </h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span
            className="inline-flex items-center gap-1.5 text-[11px] font-semibold whitespace-nowrap font-mono-data"
            style={{ color: error ? 'var(--p112-prio1)' : 'var(--p112-live)' }}
          >
            <span className="relative flex w-2.5 h-2.5 items-center justify-center" aria-hidden="true">
              {!error && (
                <span
                  className="animate-p112-radar absolute inset-0 rounded-full"
                  style={{ backgroundColor: 'var(--p112-live)' }}
                />
              )}
              <span
                className="relative w-2 h-2 rounded-full"
                style={{ backgroundColor: error ? 'var(--p112-prio1)' : 'var(--p112-live)' }}
              />
            </span>
            {error ? 'Offline' : 'Live'}
          </span>

          {onCycleTheme && (
            <button
              type="button"
              onClick={onCycleTheme}
              aria-label={`${themeLabel} — wissel thema`}
              title={themeLabel}
              className="w-9 h-9 rounded-xl p112-surface-variant flex items-center justify-center p112-text active:scale-[0.94] transition-transform"
            >
              <ThemeIcon key={themeMode} className="w-4 h-4 animate-p112-icon" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            aria-label="Meldingen vernieuwen"
            className="w-9 h-9 rounded-xl p112-surface-variant flex items-center justify-center p112-text active:scale-[0.94] transition-transform disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </header>

      {/* Optional Announcement Banner from Admin Beheer */}
      {announcementBanner && (
        <div className="animate-p112-banner px-4 py-2.5 p112-surface-variant border-b p112-border text-xs font-medium p112-text">
          {announcementBanner}
        </div>
      )}

      {/* Search & Quick Controls */}
      <div className="max-w-7xl mx-auto px-4 pt-3 space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 p112-text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              type="search"
              value={filters.searchQuery}
              onChange={(e) => onUpdateFilters({ ...filters, searchQuery: e.target.value })}
              placeholder="Zoek op straat, plaats, melding of capcode…"
              className="w-full h-11 pl-9 pr-9 rounded-xl p112-surface border p112-border text-sm p112-text placeholder:text-[var(--p112-text-muted)] focus:outline-none focus:ring-2 focus:ring-[var(--p112-primary)]"
            />
            {filters.searchQuery && (
              <button
                type="button"
                onClick={() => onUpdateFilters({ ...filters, searchQuery: '' })}
                aria-label="Zoekopdracht wissen"
                className="animate-p112-icon w-8 h-8 absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center justify-center p112-text-muted active:scale-[0.9] transition-transform"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Mobile Feed / Map Toggle */}
          <div className="lg:hidden flex items-center p-1 rounded-xl p112-surface-variant border p112-border shrink-0">
            <button
              type="button"
              onClick={() => setMobileView('feed')}
              className={`px-2.5 h-9 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                mobileView === 'feed' ? 'p112-primary-bg' : 'p112-text-muted'
              }`}
            >
              Lijst
            </button>
            <button
              type="button"
              onClick={() => setMobileView('map')}
              className={`px-2.5 h-9 rounded-lg text-xs font-semibold inline-flex items-center gap-1 transition-colors whitespace-nowrap ${
                mobileView === 'map' ? 'p112-primary-bg' : 'p112-text-muted'
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" aria-hidden="true" />
              Kaart
            </button>
          </div>
        </div>

        {/* Discipline Interactive Filter Buttons (MMT/Lifeliner/Zulu live on Luchtsteun) */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {MONITOR_DISCIPLINES.map((d) => {
            const active = filters.disciplines.includes(d);
            const hex = getDisciplineHex(d, isDark);
            return (
              <button
                key={d}
                type="button"
                onClick={() => toggleQuickDiscipline(d)}
                aria-pressed={active}
                className={`shrink-0 h-9 px-3 rounded-xl text-xs font-semibold border transition-all whitespace-nowrap active:scale-[0.97] ${
                  active
                    ? 'p112-surface p112-text'
                    : 'p112-surface-variant p112-text-muted opacity-65'
                }`}
                style={{ borderColor: active ? hex : 'var(--p112-outline)' }}
              >
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: hex }} aria-hidden="true" />
                  {DISCIPLINE_META[d].label}
                </span>
              </button>
            );
          })}
        </div>

        {/* Active profiles / proximity summary chip */}
        {(filterChipLabel || activeProfilesCount > 0 || proximityRadiusKm > 0) && (
          <div className="flex items-center gap-1.5 flex-wrap animate-p112-banner">
            {filterChipLabel ? (
              <button
                type="button"
                onClick={onOpenFilters}
                className="h-7 px-2.5 rounded-full p112-primary-bg text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap active:scale-[0.97] transition-transform"
              >
                <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                <span>{filterChipLabel}</span>
              </button>
            ) : (
              <>
                {activeProfilesCount > 0 && (
                  <button
                    type="button"
                    onClick={onOpenFilters}
                    className="h-7 px-2.5 rounded-full p112-primary-bg text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap active:scale-[0.97] transition-transform"
                  >
                    {activeProfilesCount === 1
                      ? '1 profiel actief'
                      : `${activeProfilesCount} profielen actief`}
                  </button>
                )}
                {proximityRadiusKm > 0 && (
                  <button
                    type="button"
                    onClick={onOpenFilters}
                    className="h-7 px-2.5 rounded-full p112-surface border p112-border p112-text text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap active:scale-[0.97] transition-transform"
                  >
                    <MapPin className="w-3 h-3 shrink-0" aria-hidden="true" />
                    <span>
                      {proximityLiveActive ? 'In mijn buurt · ' : 'Straal · '}
                      {proximityRadiusKm} km
                    </span>
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {/* Quiet Metadata Line (Zero-pill) */}
        <div className="flex items-center justify-between gap-2 text-[11px] p112-text-muted">
          <div className="truncate">
            <span className="font-mono-data">{incidents.length}</span>
            {totalUnfilteredCount !== incidents.length ? ` van ${totalUnfilteredCount}` : ''} meldingen
            {activeSources.length > 0 && ` · ${activeSources.join(', ')}`}
          </div>
          {lastUpdatedAt && (
            <span className="font-mono-data shrink-0">
              {new Date(lastUpdatedAt).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </span>
          )}
        </div>

        {/* Honest source offline status lines (e.g. JS-shell feeds without open RSS/JSON) */}
        {sourceStatuses.filter((s) => !s.ok && s.message).length > 0 && (
          <div className="space-y-1">
            {sourceStatuses
              .filter((s) => !s.ok && s.message)
              .map((s) => (
                <div
                  key={s.source}
                  className="p112-surface-variant border p112-border rounded-xl px-3 py-1.5 text-[11px] p112-text-muted"
                >
                  <span className="font-semibold p112-text">{s.sourceName}:</span> {s.message}
                </div>
              ))}
          </div>
        )}

        {error && (
          <div className="p112-surface border rounded-xl p-3 text-xs p112-text flex items-center justify-between gap-3" style={{ borderColor: 'var(--p112-prio1)' }}>
            <span>{error}</span>
            <button
              type="button"
              onClick={onRefresh}
              className="shrink-0 px-3 py-1.5 rounded-lg p112-primary-bg text-xs font-semibold whitespace-nowrap"
            >
              Opnieuw
            </button>
          </div>
        )}

        {/* Main Split Layout: Map + Live Feed */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Interactive Map Panel (collapsible & expandable) */}
          <div
            className={`${mapExpanded ? 'lg:col-span-12' : 'lg:col-span-6'} lg:sticky lg:top-[68px] space-y-2.5 transition-all duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
              mobileView === 'map' ? 'block' : 'hidden lg:block'
            }`}
          >
            <div className="p112-surface border p112-border rounded-2xl overflow-hidden">
              <div className="px-3 py-2 border-b p112-border flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold p112-text inline-flex items-center gap-1.5">
                  <MapIcon className="w-3.5 h-3.5 p112-text-muted" aria-hidden="true" />
                  Live kaart
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (mapCollapsed) setMapCollapsed(false);
                      setMapExpanded((v) => !v);
                    }}
                    aria-label={mapExpanded ? 'Kaart verkleinen' : 'Kaart vergroten'}
                    title={mapExpanded ? 'Verkleinen' : 'Vergroten'}
                    className="hidden lg:inline-flex w-7 h-7 rounded-lg p112-surface-variant items-center justify-center p112-text active:scale-[0.94] transition-transform"
                  >
                    {mapExpanded ? (
                      <Minimize2 key="min" className="w-3.5 h-3.5 animate-p112-icon" aria-hidden="true" />
                    ) : (
                      <Maximize2 key="max" className="w-3.5 h-3.5 animate-p112-icon" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMapCollapsed((v) => !v)}
                    aria-expanded={!mapCollapsed}
                    aria-label={mapCollapsed ? 'Kaart uitklappen' : 'Kaart inklappen'}
                    title={mapCollapsed ? 'Uitklappen' : 'Inklappen'}
                    className="w-7 h-7 rounded-lg p112-surface-variant inline-flex items-center justify-center p112-text active:scale-[0.94] transition-transform"
                  >
                    {mapCollapsed ? (
                      <ChevronDown key="open" className="w-4 h-4 animate-p112-icon" aria-hidden="true" />
                    ) : (
                      <ChevronUp key="close" className="w-4 h-4 animate-p112-icon" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
              <div className="p112-collapse" data-open={mapCollapsed ? 'false' : 'true'}>
                <div className="p112-collapse-inner">
                  <div
                    className={`relative transition-[height] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                      mapExpanded
                        ? 'h-[calc(100dvh-250px)] min-h-[400px] max-h-[780px]'
                        : 'h-[calc(100dvh-330px)] min-h-[280px] lg:h-[calc(100dvh-305px)] max-h-[640px]'
                    }`}
                  >
                    <LiveMap
                      incidents={incidents}
                      selectedIncidentId={selectedId}
                      onSelectIncident={(inc) => setSelectedId(inc.incidentId)}
                      onOpenDetails={onOpenRitHud}
                      isDark={isDark}
                      radiusKm={filters.radiusKm}
                      centerLat={
                        filters.useLiveLocation && userLocation ? userLocation[0] : filters.centerLat
                      }
                      centerLon={
                        filters.useLiveLocation && userLocation ? userLocation[1] : filters.centerLon
                      }
                    />
                  </div>
                </div>
              </div>
            </div>
            {onOpenRiskMap && (
              <button
                type="button"
                onClick={onOpenRiskMap}
                className="w-full p112-surface border rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-left transition-colors hover:bg-[var(--p112-surface-variant)] active:scale-[0.99]"
                style={{ borderColor: 'var(--p112-brandweer)' }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className="w-9 h-9 rounded-xl p112-surface-variant flex items-center justify-center shrink-0"
                  >
                    <ShieldAlert
                      className="w-4.5 h-4.5"
                      style={{ color: 'var(--p112-brandweer)' }}
                      aria-hidden="true"
                    />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold p112-text truncate">Risicokaart / GB</p>
                    <p className="text-[11px] p112-text-muted truncate">
                      Gevaarlijke stoffen &amp; aandachtsgebieden (REV)
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 p112-text-muted shrink-0" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Live Alert Feed */}
          <div
            className={`${mapExpanded ? 'lg:col-span-12' : 'lg:col-span-6'} space-y-2.5 ${
              mobileView === 'feed' ? 'block' : 'hidden lg:block'
            }`}
          >
            {loading && incidents.length === 0 ? (
              <div className="p112-surface border p112-border rounded-2xl p-8 text-center">
                <p className="text-sm font-semibold p112-text">Live P2000-meldingen laden…</p>
                <p className="text-xs p112-text-muted mt-1">Verbinding maken met Alarmeringen.nl & Sirenes.app</p>
              </div>
            ) : incidents.length === 0 ? (
              <div className="p112-surface border p112-border rounded-2xl p-8 text-center">
                <p className="text-sm font-semibold p112-text">Geen meldingen binnen je filters</p>
                <p className="text-xs p112-text-muted mt-1">Pas je zoekterm, regio of hulpdienstselectie aan.</p>
              </div>
            ) : (
              incidents.map((inc) => {
                const discColor = getDisciplineHex(inc.discipline, isDark);
                const prioColor = getPriorityHex(inc.priority, isDark);
                const discLabel = inc.subLabel || DISCIPLINE_META[inc.discipline]?.label || 'Overig';
                const niceTitle = formatAlertTitle(inc.title || inc.readableSummary, inc.street, inc.city);
                const isSelected = selectedId === inc.incidentId;
                const isFav = favoriteIds.has(inc.incidentId);
                const isFresh = nowMillis - inc.incidentTimestampMillis < 25 * 60_000;
                const secondary = getSecondarySummary(niceTitle, inc.readableSummary);
                const knownAddr = hasKnownAddress(inc);
                const mapsUrl = knownAddr ? buildGoogleMapsUrl(inc) : '';

                return (
                  <article
                    key={inc.incidentId}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setSelectedId(inc.incidentId);
                      onOpenRitHud(inc);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setSelectedId(inc.incidentId);
                        onOpenRitHud(inc);
                      }
                    }}
                    className={`p112-surface border rounded-2xl p-3.5 transition-[transform,border-color,box-shadow] duration-200 ease-out cursor-pointer active:scale-[0.985] hover:border-[var(--p112-text-muted)] motion-reduce:transition-none ${
                      isSelected ? 'ring-1' : ''
                    } ${newIds.has(inc.incidentId) ? 'animate-p112-card' : ''}`}
                    style={{
                      borderColor: isSelected ? (inc.priority === 1 ? prioColor : discColor) : 'var(--p112-outline)',
                    }}
                  >
                    {/* Quiet unboxed metadata row */}
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 min-w-0 truncate">
                        <span
                          className="font-bold whitespace-nowrap"
                          style={{ color: inc.priority === 1 ? prioColor : discColor }}
                        >
                          {inc.priorityCode}
                        </span>
                        <span className="p112-text-muted" aria-hidden="true">·</span>
                        <span className="font-semibold whitespace-nowrap" style={{ color: discColor }}>
                          {discLabel}
                        </span>
                        <span className="p112-text-muted" aria-hidden="true">·</span>
                        <span className="p112-text-muted truncate">
                          {formatRelativeNl(inc.incidentTimestampMillis, nowMillis)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {Array.isArray(inc.sources) && inc.sources.length > 1 && (
                          <span
                            className="text-[10px] font-medium p112-text-muted whitespace-nowrap"
                            title={`Samengevoegd uit: ${inc.sources.join(', ')}`}
                          >
                            {inc.sources.length} bronnen
                          </span>
                        )}
                        <span className="font-mono-data text-[11px] p112-text-muted">
                          {inc.timeDisplay}
                        </span>
                      </div>
                    </div>

                    {/* Original feed title as main headline */}
                    <h2 className="text-[14px] font-semibold p112-text leading-snug mt-1.5">
                      {niceTitle}
                    </h2>
                    {secondary && (
                      <p className="text-xs p112-text-muted mt-1 leading-snug">{secondary}</p>
                    )}

                    {/* Address with MapPin icon */}
                    <p className="text-xs p112-text-muted mt-1.5 leading-relaxed inline-flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>{displayAddress(inc)}</span>
                    </p>

                    {/* Call signs & Capcodes */}
                    {((Array.isArray(inc.callSigns) && inc.callSigns.length > 0) ||
                      (Array.isArray(inc.capcodes) && inc.capcodes.length > 0)) && (
                      <div className="mt-2 text-[11px] font-mono-data p112-text-muted leading-relaxed break-words">
                        {Array.isArray(inc.callSigns) && inc.callSigns.length > 0 && (
                          <span className="p112-text mr-2">{inc.callSigns.join('  ')}</span>
                        )}
                        {Array.isArray(inc.capcodes) && inc.capcodes.length > 0 && (
                          <span>{inc.capcodes.slice(0, 4).join(' · ')}{inc.capcodes.length > 4 ? ` +${inc.capcodes.length - 4}` : ''}</span>
                        )}
                      </div>
                    )}

                    {/* Action Row */}
                    <div
                      className="mt-3 pt-2.5 border-t p112-border flex items-center justify-between gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => onOpenRitHud(inc)}
                          className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 active:scale-[0.97] transition-transform whitespace-nowrap ${
                            isFresh
                              ? 'p112-primary-bg'
                              : 'p112-surface-variant p112-text'
                          }`}
                        >
                          <RouteIcon className="w-3.5 h-3.5" aria-hidden="true" />
                          Rit-HUD
                        </button>
                        {knownAddr && mapsUrl ? (
                          <a
                            href={mapsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[38px] px-3 rounded-xl p112-surface-variant p112-text text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                          >
                            <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                            Open op Google Maps
                          </a>
                        ) : (
                          <button
                            type="button"
                            disabled
                            className="min-h-[38px] px-3 rounded-xl p112-surface-variant p112-text-muted text-xs font-semibold inline-flex items-center gap-1.5 opacity-55 cursor-not-allowed whitespace-nowrap"
                          >
                            <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
                            Adres onbekend (Google Maps uit)
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => onToggleFavorite(inc)}
                        aria-label={isFav ? 'Verwijder uit favorieten' : 'Bewaar als favoriet'}
                        className="min-w-[40px] min-h-[38px] rounded-xl p112-surface-variant flex items-center justify-center p112-text active:scale-[0.95] transition-transform"
                      >
                        {isFav ? (
                          <BookmarkCheck className="w-4 h-4" style={{ color: 'var(--p112-live)' }} />
                        ) : (
                          <Bookmark className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
