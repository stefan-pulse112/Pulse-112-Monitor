import { useRef, useState } from 'react';
import { Bookmark, Check, MapPin, Navigation, Route as RouteIcon, Trash2 } from 'lucide-react';
import { FavoriteItem, Incident } from '../types/pulse';
import { DISCIPLINE_META, getDisciplineHex, getPriorityHex } from '../lib/theme';
import {
  buildGoogleMapsUrl,
  displayAddress,
  formatAlertTitle,
  getSecondarySummary,
  hasKnownAddress,
} from '../lib/geo';

interface FavoritesViewProps {
  favorites: FavoriteItem[];
  onUpdateNote: (incidentId: string, note: string) => void;
  onDelete: (incidentId: string) => void;
  onOpenRitHud: (incident: Incident) => void;
  isDark: boolean;
}

function favoriteToIncident(fav: FavoriteItem): Incident {
  return {
    incidentId: fav.incidentId,
    title: fav.title,
    readableSummary: fav.readableSummary,
    rawMessage: fav.rawMessage,
    discipline: fav.discipline,
    priority: fav.priority,
    priorityCode: fav.priorityCode,
    street: fav.street,
    ...(fav.postalCode ? { postalCode: fav.postalCode } : {}),
    city: fav.city,
    ...(fav.municipality ? { municipality: fav.municipality } : {}),
    region: fav.region,
    province: fav.province,
    road: fav.road,
    timeDisplay: fav.timeDisplay,
    incidentTimestampMillis: fav.incidentTimestampMillis,
    latitude: fav.latitude,
    longitude: fav.longitude,
    exactLocation: fav.exactLocation,
    capcodes: fav.capcodes,
    callSigns: [],
    sourceName: fav.sourceName,
    sourceUrl: fav.sourceUrl,
  };
}

interface SwipeFavoriteCardProps {
  item: FavoriteItem;
  isDark: boolean;
  onUpdateNote: (incidentId: string, note: string) => void;
  onDelete: (incidentId: string) => void;
  onOpenRitHud: (incident: Incident) => void;
}

function SwipeFavoriteCard({
  item,
  isDark,
  onUpdateNote,
  onDelete,
  onOpenRitHud,
}: SwipeFavoriteCardProps) {
  const [noteDraft, setNoteDraft] = useState(item.note);
  const [savedToast, setSavedToast] = useState(false);
  const [offsetX, setOffsetX] = useState(0);
  const startXRef = useRef<number | null>(null);
  const movedRef = useRef(false);

  const discColor = getDisciplineHex(item.discipline, isDark);
  const prioColor = getPriorityHex(item.priority, isDark);
  const discLabel = DISCIPLINE_META[item.discipline]?.label || 'Overig';
  const niceTitle = formatAlertTitle(item.title || item.readableSummary, item.street, item.city);
  const secondary = getSecondarySummary(niceTitle, item.readableSummary);
  const knownAddr = hasKnownAddress(item);
  const mapsUrl = knownAddr ? buildGoogleMapsUrl(item) : '';

  const handleTouchStart = (e: React.TouchEvent) => {
    startXRef.current = e.touches[0].clientX;
    movedRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (startXRef.current === null) return;
    const dx = e.touches[0].clientX - startXRef.current;
    if (Math.abs(dx) > 10) movedRef.current = true;
    if (dx < 0) {
      setOffsetX(Math.max(-110, dx));
    } else {
      setOffsetX(0);
    }
  };

  const handleTouchEnd = () => {
    if (offsetX < -78) {
      onDelete(item.incidentId);
    } else {
      setOffsetX(0);
    }
    startXRef.current = null;
  };

  const handleSaveNote = () => {
    if (noteDraft !== item.note) {
      onUpdateNote(item.incidentId, noteDraft);
      setSavedToast(true);
      window.setTimeout(() => setSavedToast(false), 1500);
    }
  };

  return (
    <div className="relative rounded-2xl overflow-hidden">
      {/* Delete reveal background for swipe gesture */}
      <div
        className="absolute inset-0 flex items-center justify-end pr-5 rounded-2xl"
        style={{ backgroundColor: 'var(--p112-prio1)' }}
        aria-hidden="true"
      >
        <div className="flex items-center gap-1.5 text-white text-xs font-semibold">
          <Trash2 className="w-4 h-4" />
          <span>Verwijderen</span>
        </div>
      </div>

      {/* Foreground Card */}
      <article
        role="button"
        tabIndex={0}
        onClick={() => {
          if (movedRef.current) {
            movedRef.current = false;
            return;
          }
          onOpenRitHud(favoriteToIncident(item));
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onOpenRitHud(favoriteToIncident(item));
          }
        }}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{
          transform: `translateX(${offsetX}px)`,
          transition: startXRef.current === null ? 'transform 180ms cubic-bezier(0.16,1,0.3,1)' : 'none',
        }}
        className="relative p112-surface border p112-border rounded-2xl p-4 cursor-pointer"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs">
              <span className="font-bold" style={{ color: item.priority === 1 ? prioColor : discColor }}>
                {item.priorityCode}
              </span>
              <span className="p112-text-muted" aria-hidden="true">·</span>
              <span className="font-semibold" style={{ color: discColor }}>
                {discLabel}
              </span>
              <span className="p112-text-muted" aria-hidden="true">·</span>
              <span className="font-mono-data p112-text-muted">{item.timeDisplay}</span>
            </div>
            <h2 className="text-sm font-semibold p112-text mt-1 leading-snug">
              {niceTitle}
            </h2>
            {secondary && (
              <p className="text-xs p112-text-muted mt-0.5 leading-snug">{secondary}</p>
            )}
            <p className="text-xs p112-text-muted mt-1 inline-flex items-start gap-1.5">
              <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{displayAddress(item)}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(item.incidentId);
            }}
            aria-label="Verwijder favoriet"
            className="shrink-0 w-10 h-10 -mr-1.5 -mt-1.5 rounded-xl flex items-center justify-center hover:opacity-80 active:scale-[0.94] transition-transform"
            style={{ color: 'var(--p112-prio1)' }}
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>

        {/* Personal Note */}
        <div
          className="mt-3 pt-3 border-t p112-border"
          onClick={(e) => e.stopPropagation()}
        >
          <label className="block text-[11px] font-medium p112-text-muted mb-1">
            Persoonlijke notitie
          </label>
          <div className="flex items-start gap-2">
            <textarea
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              onBlur={handleSaveNote}
              rows={2}
              placeholder="Voeg een eigen notitie toe…"
              className="flex-1 rounded-xl p112-surface-variant border p112-border px-3 py-2 text-xs p112-text placeholder:text-[var(--p112-text-muted)] resize-none focus:outline-none focus:ring-2 focus:ring-[var(--p112-primary)]"
            />
            <button
              type="button"
              onClick={handleSaveNote}
              aria-label="Notitie opslaan"
              className="min-w-[40px] min-h-[40px] rounded-xl p112-primary-bg flex items-center justify-center shrink-0"
            >
              {savedToast ? <Check className="w-4 h-4" /> : <span className="text-xs font-semibold px-2">Opslaan</span>}
            </button>
          </div>
        </div>

        <div className="mt-3 flex items-center gap-2 flex-wrap" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => onOpenRitHud(favoriteToIncident(item))}
            className="min-h-[38px] px-3 rounded-xl p112-surface-variant p112-text text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RouteIcon className="w-3.5 h-3.5" aria-hidden="true" />
            Rit-HUD
          </button>
          {knownAddr && mapsUrl ? (
            <a
              href={mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[38px] px-3 rounded-xl p112-surface-variant p112-text text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
              Open op Google Maps
            </a>
          ) : (
            <button
              type="button"
              disabled
              className="min-h-[38px] px-3 rounded-xl p112-surface-variant p112-text-muted text-xs font-semibold inline-flex items-center gap-1.5 opacity-55 cursor-not-allowed"
            >
              <Navigation className="w-3.5 h-3.5" aria-hidden="true" />
              Adres onbekend (Google Maps uit)
            </button>
          )}
        </div>
      </article>
    </div>
  );
}

export function FavoritesView({
  favorites,
  onUpdateNote,
  onDelete,
  onOpenRitHud,
  isDark,
}: FavoritesViewProps) {
  return (
    <div className="pb-content-safe">
      <header className="sticky top-0 z-30 p112-surface border-b p112-border px-4 py-3 flex items-center justify-between gap-2">
        <h1 className="text-[15px] font-bold tracking-tight p112-text">Favorieten</h1>
        <span className="text-xs font-mono-data p112-text-muted">{favorites.length} opgeslagen</span>
      </header>

      <div className="max-w-3xl mx-auto px-4 pt-4 space-y-3">
        {favorites.length === 0 ? (
          <div className="p112-surface border p112-border rounded-2xl p-10 text-center">
            <Bookmark className="w-7 h-7 p112-text-muted mx-auto mb-2.5" aria-hidden="true" />
            <p className="text-sm font-semibold p112-text">Nog geen favoriete meldingen</p>
            <p className="text-xs p112-text-muted mt-1 leading-relaxed">
              Tik op het bladwijzer-icoon bij een melding in Monitor om deze lokaal te bewaren met een eigen notitie.
            </p>
          </div>
        ) : (
          <>
            <p className="text-[11px] p112-text-muted">
              Veeg een kaart naar links of tik op de prullenbak om direct te verwijderen.
            </p>
            {favorites.map((item) => (
              <SwipeFavoriteCard
                key={item.incidentId}
                item={item}
                isDark={isDark}
                onUpdateNote={onUpdateNote}
                onDelete={onDelete}
                onOpenRitHud={onOpenRitHud}
              />
            ))}
          </>
        )}
      </div>
    </div>
  );
}
