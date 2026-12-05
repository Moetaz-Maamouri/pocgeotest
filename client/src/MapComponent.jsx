import { useEffect, useMemo, useRef } from 'react';
import { LayersControl, MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  batteryLabel,
  formatCoordinate,
  formatDateTime,
  hasValidPosition,
  statusLabel,
} from './utils/format';

// CSS-only markers: no image import to break under Vite/Nginx asset paths.
const ICONS = {};
function iconFor(status) {
  const key = ['active', 'inactive', 'offline'].includes(status) ? status : 'unknown';
  if (!ICONS[key]) {
    ICONS[key] = L.divIcon({
      className: `radio-pin radio-pin--${key}`,
      html: '<span class="radio-pin__dot"></span>',
      iconSize: [22, 22],
      iconAnchor: [11, 11],
      popupAnchor: [0, -12],
    });
  }
  return ICONS[key];
}

/** Fits the view once each time the set of located radios changes. */
function FitBounds({ points, signature }) {
  const map = useMap();
  const lastSignature = useRef('');

  useEffect(() => {
    if (!signature || signature === lastSignature.current) return;
    lastSignature.current = signature;

    if (points.length === 1) {
      map.setView([points[0].lat, points[0].lng], 14);
      return;
    }
    map.fitBounds(
      L.latLngBounds(points.map((point) => [point.lat, point.lng])),
      { padding: [40, 40], maxZoom: 15 }
    );
  }, [map, points, signature]);

  return null;
}

function FocusRadio({ target }) {
  const map = useMap();
  const lastKey = useRef('');

  useEffect(() => {
    if (!target) return;
    const key = `${target.id}:${target.latitude}:${target.longitude}`;
    if (key === lastKey.current) return;
    lastKey.current = key;
    map.flyTo([target.latitude, target.longitude], Math.max(map.getZoom(), 14), { duration: 0.8 });
  }, [map, target]);

  return null;
}

function MapComponent({ radios = [], focusRadioId = null }) {
  const list = useMemo(() => (Array.isArray(radios) ? radios : []), [radios]);

  const located = useMemo(
    () =>
      list
        .filter(hasValidPosition)
        .map((radio) => ({
          ...radio,
          latitude: Number(radio.latitude),
          longitude: Number(radio.longitude),
        })),
    [list]
  );

  const points = useMemo(
    () => located.map((radio) => ({ lat: radio.latitude, lng: radio.longitude })),
    [located]
  );

  // A stable signature prevents the camera from moving on every GPS update.
  const signature = useMemo(
    () =>
      located
        .map((radio) => radio.id)
        .sort((a, b) => a - b)
        .join(','),
    [located]
  );

  const focusTarget = useMemo(() => {
    if (!focusRadioId) return null;
    const radio = located.find((item) => item.id === focusRadioId);
    if (!radio) return null;
    return { id: radio.id, latitude: radio.latitude, longitude: radio.longitude };
  }, [focusRadioId, located]);

  return (
    <div className="map-wrap">
      <MapContainer center={[20, 0]} zoom={2} className="leaflet-container" worldCopyJump>
        <LayersControl position="topright">
          <LayersControl.BaseLayer checked name="OpenStreetMap">
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
          </LayersControl.BaseLayer>
          <LayersControl.BaseLayer name="Satellite">
            <TileLayer
              attribution="Tiles &copy; Esri"
              url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"
            />
          </LayersControl.BaseLayer>
        </LayersControl>

        <FitBounds points={points} signature={signature} />
        <FocusRadio target={focusTarget} />

        {/* key={radio.id} guarantees one marker per radio, updated in place. */}
        {located.map((radio) => (
          <Marker
            key={radio.id}
            position={[radio.latitude, radio.longitude]}
            icon={iconFor(radio.status)}
          >
            <Popup>
              <div className="popup">
                <strong>{radio.name || `Radio #${radio.id}`}</strong>
                <div>IMEI : {radio.imei || '—'}</div>
                <div>Groupe : {radio.groupName || '—'}</div>
                <div>Statut : {statusLabel(radio.status)}</div>
                <div>Batterie : {batteryLabel(radio.batteryLevel)}</div>
                <div>
                  Position : {formatCoordinate(radio.latitude)}, {formatCoordinate(radio.longitude)}
                </div>
                <div>Dernière mesure : {formatDateTime(radio.lastPositionAt)}</div>
                {radio.signalQuality !== null && radio.signalQuality !== undefined && (
                  <div>Signal : {radio.signalQuality}</div>
                )}
              </div>
            </Popup>
          </Marker>
        ))}
      </MapContainer>

      {located.length === 0 && (
        <div className="map-empty">
          Aucune radio avec une position GPS valide.
          <span>Les marqueurs apparaîtront dès la première position enregistrée.</span>
        </div>
      )}

      <div className="map-legend">
        <span>
          <i className="legend-dot legend-active" /> Active
        </span>
        <span>
          <i className="legend-dot legend-inactive" /> Inactive
        </span>
        <span>
          <i className="legend-dot legend-offline" /> Hors ligne
        </span>
      </div>
    </div>
  );
}

export default MapComponent;
