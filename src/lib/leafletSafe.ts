import L from 'leaflet';

let zoomPatchInstalled = false;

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
