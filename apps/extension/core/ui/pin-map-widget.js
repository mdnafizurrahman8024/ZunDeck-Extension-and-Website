import { escapeHtml } from '../security/index.js';

const TILE_SIZE = 256;
const MIN_ZOOM = 2;
const MAX_ZOOM = 18;
const DEFAULT_LAT = 24.3745;
const DEFAULT_LNG = 88.6042;

export function clampLat(lat) {
  return Math.max(-85.0511, Math.min(85.0511, Number(lat) || 0));
}

export function normalizeLng(lng) {
  let x = Number(lng) || 0;
  while (x > 180) x -= 360;
  while (x < -180) x += 360;
  return x;
}

export function latLngToWorldPx(lat, lng, zoom) {
  const clamped = clampLat(lat);
  const sinLat = Math.sin((clamped * Math.PI) / 180);
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const x = ((normalizeLng(lng) + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

export function worldPxToLatLng(x, y, zoom) {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const lng = (x / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return {
    lat: parseFloat(clampLat(lat).toFixed(6)),
    lng: parseFloat(normalizeLng(lng).toFixed(6))
  };
}

export async function reverseNominatimLocation(lat, lng, options = {}) {
  const safeLat = clampLat(lat);
  const safeLng = normalizeLng(lng);
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&lat=${encodeURIComponent(safeLat)}&lon=${encodeURIComponent(safeLng)}`;

  try {
    const fetchFn = options.fetch || globalThis.fetch;
    if (!fetchFn) throw new Error('fetch unavailable');
    const res = await fetchFn(url, {
      headers: { Accept: 'application/json' },
      signal: options.signal
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const addr = data?.address || {};
    const city =
      addr.city ||
      addr.town ||
      addr.village ||
      addr.municipality ||
      addr.county ||
      addr.state_district ||
      addr.state ||
      '';
    const country = addr.country || '';
    const institution = addr.university || addr.college || addr.amenity || addr.building || '';
    const parts = [institution, data?.display_name].filter(Boolean);
    return {
      city,
      country,
      rawAddress: data?.display_name || parts.join(', ') || `${safeLat.toFixed(4)}, ${safeLng.toFixed(4)}`,
      lat: parseFloat(safeLat.toFixed(6)),
      lng: parseFloat(safeLng.toFixed(6))
    };
  } catch {
    return {
      city: options.fallbackCity || '',
      country: options.fallbackCountry || '',
      rawAddress: options.fallbackAddress || `${safeLat.toFixed(4)}°, ${safeLng.toFixed(4)}°`,
      lat: parseFloat(safeLat.toFixed(6)),
      lng: parseFloat(safeLng.toFixed(6))
    };
  }
}

export class InteractivePinMapController {
  constructor(options = {}) {
    this.container = options.container || null;
    const initLat = typeof options.lat === 'number' && !Number.isNaN(options.lat) && (Math.abs(options.lat) > 0.0005 || Math.abs(options.lng || 0) > 0.0005)
      ? options.lat
      : DEFAULT_LAT;
    const initLng = typeof options.lng === 'number' && !Number.isNaN(options.lng) && (Math.abs(options.lat || 0) > 0.0005 || Math.abs(options.lng) > 0.0005)
      ? options.lng
      : DEFAULT_LNG;

    this.hasPin = typeof options.hasPin === 'boolean'
      ? options.hasPin
      : (typeof options.lat === 'number' && !Number.isNaN(options.lat) && (Math.abs(options.lat) > 0.0005 || Math.abs(options.lng || 0) > 0.0005));

    this.pinLat = initLat;
    this.pinLng = initLng;
    this.centerLat = initLat;
    this.centerLng = initLng;
    this.zoom = options.zoom || (this.hasPin ? 14 : 4);
    this.onPinSelect = typeof options.onPinSelect === 'function' ? options.onPinSelect : () => {};
    this._dragging = false;
    this._dragMoved = false;
    this._startX = 0;
    this._startY = 0;
    this._startCenterPx = null;
  }

  setView(lat, lng, zoom = null, { dropPin = false } = {}) {
    if (typeof lat !== 'number' || typeof lng !== 'number' || Number.isNaN(lat) || Number.isNaN(lng)) return;
    this.centerLat = clampLat(lat);
    this.centerLng = normalizeLng(lng);
    if (typeof zoom === 'number') {
      this.zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
    }
    if (dropPin) {
      this.pinLat = this.centerLat;
      this.pinLng = this.centerLng;
      this.hasPin = true;
    }
    this.render();
  }

  _getViewportSize() {
    const w = this.container?.clientWidth || 420;
    const h = this.container?.clientHeight || 240;
    return { width: w, height: h };
  }

  render() {
    if (!this.container) return;
    const { width, height } = this._getViewportSize();
    const centerPx = latLngToWorldPx(this.centerLat, this.centerLng, this.zoom);
    const topLeftX = centerPx.x - width / 2;
    const topLeftY = centerPx.y - height / 2;

    const maxTileIdx = Math.pow(2, this.zoom);
    const startCol = Math.floor(topLeftX / TILE_SIZE);
    const endCol = Math.floor((topLeftX + width) / TILE_SIZE);
    const startRow = Math.floor(topLeftY / TILE_SIZE);
    const endRow = Math.floor((topLeftY + height) / TILE_SIZE);

    let tilesHtml = '';
    for (let col = startCol; col <= endCol; col++) {
      for (let row = startRow; row <= endRow; row++) {
        if (row < 0 || row >= maxTileIdx) continue;
        const wrappedCol = ((col % maxTileIdx) + maxTileIdx) % maxTileIdx;
        const left = Math.round(col * TILE_SIZE - topLeftX);
        const top = Math.round(row * TILE_SIZE - topLeftY);
        const src = `https://tile.openstreetmap.org/${this.zoom}/${wrappedCol}/${row}.png`;
        tilesHtml += `
          <img
            src="${src}"
            alt=""
            draggable="false"
            loading="eager"
            style="position:absolute;left:${left}px;top:${top}px;width:${TILE_SIZE}px;height:${TILE_SIZE}px;pointer-events:none;user-select:none;display:block;"
            onerror="this.style.opacity='0'"
          />
        `;
      }
    }

    const pinPx = latLngToWorldPx(this.pinLat, this.pinLng, this.zoom);
    const pinLeft = Math.round(pinPx.x - topLeftX);
    const pinTop = Math.round(pinPx.y - topLeftY);
    const pinVisible = this.hasPin && pinLeft >= -30 && pinLeft <= width + 30 && pinTop >= -40 && pinTop <= height + 40;
    const coordText = this.hasPin
      ? `${Math.abs(this.pinLat).toFixed(4)}° ${this.pinLat >= 0 ? 'N' : 'S'}, ${Math.abs(this.pinLng).toFixed(4)}° ${this.pinLng >= 0 ? 'E' : 'W'}`
      : 'Click anywhere on map to drop pinpoint';

    this.container.innerHTML = `
      <div class="pin-map-stage" data-pin-stage style="position:relative;width:100%;height:100%;overflow:hidden;cursor:crosshair;user-select:none;">
        <div class="pin-map-grid-backdrop"></div>
        <div class="pin-map-tiles-layer" style="position:absolute;inset:0;">${tilesHtml}</div>
        ${pinVisible ? `
          <div class="pin-map-marker" style="position:absolute;left:${pinLeft}px;top:${pinTop}px;transform:translate(-50%,-100%);pointer-events:none;z-index:4;">
            <div class="pin-map-pulse"></div>
            <div class="pin-map-pin"><i class="fa-solid fa-location-dot"></i></div>
          </div>
        ` : ''}
        <div class="pin-map-controls" style="position:absolute;top:10px;right:10px;z-index:6;display:flex;flex-direction:column;gap:4px;">
          <button type="button" class="pin-map-ctrl-btn" data-map-action="zoom-in" title="Zoom In">+</button>
          <button type="button" class="pin-map-ctrl-btn" data-map-action="zoom-out" title="Zoom Out">&minus;</button>
          <button type="button" class="pin-map-ctrl-btn" data-map-action="recenter" title="Center on Pin"><i class="fa-solid fa-crosshairs"></i></button>
        </div>
        <div class="pin-map-hud">
          <span class="pin-map-hud-dot ${this.hasPin ? 'active' : ''}"></span>
          <span>${escapeHtml(coordText)}</span>
        </div>
      </div>
    `;

    this._bindStageEvents();
  }

  _bindStageEvents() {
    const stage = this.container?.querySelector('[data-pin-stage]');
    if (!stage) return;

    stage.querySelectorAll('[data-map-action]').forEach((btn) => {
      btn.addEventListener('pointerdown', (e) => e.stopPropagation());
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const act = btn.getAttribute('data-map-action');
        if (act === 'zoom-in') {
          this.setView(this.centerLat, this.centerLng, this.zoom + 1);
        } else if (act === 'zoom-out') {
          this.setView(this.centerLat, this.centerLng, this.zoom - 1);
        } else if (act === 'recenter') {
          this.setView(this.pinLat, this.pinLng, Math.max(this.zoom, 13));
        }
      });
    });

    stage.addEventListener('wheel', (e) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 1 : -1;
      this.setView(this.centerLat, this.centerLng, this.zoom + delta);
    }, { passive: false });

    stage.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      this._dragging = true;
      this._dragMoved = false;
      this._startX = e.clientX;
      this._startY = e.clientY;
      this._startCenterPx = latLngToWorldPx(this.centerLat, this.centerLng, this.zoom);
      try { stage.setPointerCapture(e.pointerId); } catch {}
    });

    stage.addEventListener('pointermove', (e) => {
      if (!this._dragging || !this._startCenterPx) return;
      const dx = e.clientX - this._startX;
      const dy = e.clientY - this._startY;
      if (Math.hypot(dx, dy) > 5) {
        this._dragMoved = true;
      }
      if (this._dragMoved) {
        const nextCenter = worldPxToLatLng(this._startCenterPx.x - dx, this._startCenterPx.y - dy, this.zoom);
        this.centerLat = nextCenter.lat;
        this.centerLng = nextCenter.lng;
        this._updateLayerPositionsOnly();
      }
    });

    const handleEnd = (e) => {
      if (!this._dragging) return;
      const wasDrag = this._dragMoved;
      this._dragging = false;
      try { stage.releasePointerCapture(e.pointerId); } catch {}

      if (wasDrag) {
        this.render();
        return;
      }

      const rect = stage.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const clickY = e.clientY - rect.top;
      const { width, height } = { width: rect.width || 420, height: rect.height || 240 };
      const centerPx = latLngToWorldPx(this.centerLat, this.centerLng, this.zoom);
      const targetWorldX = centerPx.x - width / 2 + clickX;
      const targetWorldY = centerPx.y - height / 2 + clickY;
      const picked = worldPxToLatLng(targetWorldX, targetWorldY, this.zoom);

      this.pinLat = picked.lat;
      this.pinLng = picked.lng;
      this.hasPin = true;
      this.render();
      this.onPinSelect({ lat: picked.lat, lng: picked.lng, zoom: this.zoom });
    };

    stage.addEventListener('pointerup', handleEnd);
    stage.addEventListener('pointercancel', () => { this._dragging = false; });
  }

  _updateLayerPositionsOnly() {
    const tilesLayer = this.container?.querySelector('.pin-map-tiles-layer');
    if (!tilesLayer || !this._startCenterPx) return;
    const { width, height } = this._getViewportSize();
    const centerPx = latLngToWorldPx(this.centerLat, this.centerLng, this.zoom);
    const dx = Math.round(this._startCenterPx.x - centerPx.x);
    const dy = Math.round(this._startCenterPx.y - centerPx.y);
    tilesLayer.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;

    const marker = this.container?.querySelector('.pin-map-marker');
    if (marker && this.hasPin) {
      const pinPx = latLngToWorldPx(this.pinLat, this.pinLng, this.zoom);
      const pinLeft = Math.round(pinPx.x - (centerPx.x - width / 2));
      const pinTop = Math.round(pinPx.y - (centerPx.y - height / 2));
      marker.style.left = `${pinLeft}px`;
      marker.style.top = `${pinTop}px`;
    }
  }
}
