import L from 'leaflet';

let zoomPatchInstalled = false;

/**
 * Esri World_Topo_Map tiles — verified HTTP 200 full-detail tiles from zoom 6 through 19
 * covering all of the Netherlands, Belgium, Germany and the North Sea seamlessly (no border cutoff).
 * Note: ArcGIS tile URLs use `/{z}/{y}/{x}` order.
 */
export function getBaseTileUrl(_isDark: boolean): string {
  return 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}';
}

export function createBaseTileLayer(
  isDark: boolean,
  options?: { pane?: string; attributionSuffix?: string }
): L.TileLayer {
  const attribution = options?.attributionSuffix
    ? `Kaart: Esri, HERE, Garmin, OpenStreetMap · ${options.attributionSuffix}`
    : 'Kaart: Esri, HERE, Garmin, OpenStreetMap';

  return L.tileLayer(getBaseTileUrl(isDark), {
    ...(options?.pane ? { pane: options.pane } : {}),
    className: 'p112-base-tile',
    maxZoom: 20,
    maxNativeZoom: 19,
    minZoom: 6,
    keepBuffer: 4,
    updateWhenZooming: false,
    attribution,
  });
}

/**
 * Guards Leaflet's zoom transition callback against firing after a map
 * container/pane has been torn down (prevents `_leaflet_pos` TypeError).
 */
export function ensureLeafletZoomGuard(): void {
  if (zoomPatchInstalled) return;
  zoomPatchInstalled = true;

  const proto = L.Map.prototype as unknown as {
    _onZoomTransitionEnd?: (...args: unknown[]) => void;
    _mapPane?: HTMLElement;
    _loaded?: boolean;
  };
  const orig = proto._onZoomTransitionEnd;
  if (typeof orig === 'function') {
    proto._onZoomTransitionEnd = function (this: typeof proto, ...args: unknown[]) {
      if (!this._mapPane || !this._loaded) return;
      return orig.apply(this, args);
    };
  }
}

/**
 * Stops active Leaflet animations, clears pending zoom timers, detaches
 * listeners, and removes the map cleanly so late transitionend events never throw.
 */
export function safeRemoveLeafletMap(map: L.Map): void {
  const m = map as unknown as {
    _animatingZoom?: boolean;
    _zoomTimer?: ReturnType<typeof setTimeout>;
    _onZoomTransitionEnd?: () => void;
    stop: () => void;
    off: () => void;
    remove: () => void;
  };
  try {
    m.stop();
    m._animatingZoom = false;
    if (m._zoomTimer) {
      clearTimeout(m._zoomTimer);
      m._zoomTimer = undefined;
    }
    m._onZoomTransitionEnd = () => {};
    m.off();
    m.remove();
  } catch {
    // Ignore teardown race errors on unmounted map containers
  }
}
