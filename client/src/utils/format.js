export function formatDateTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatTime(value) {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleTimeString('fr-FR');
}

export function formatCoordinate(value) {
  // Number(null) and Number('') are 0: reject empty values explicitly.
  if (value === null || value === undefined || value === '') return '—';
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return num.toFixed(5);
}

/** Coordinates coming from PostgreSQL NUMERIC are strings; validate before use. */
export function hasValidPosition(radio) {
  if (!radio) return false;
  const lat = Number(radio.latitude);
  const lon = Number(radio.longitude);
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180 &&
    !(lat === 0 && lon === 0)
  );
}

export function batteryLabel(level) {
  if (level === null || level === undefined || level === '') return '—';
  const num = Number(level);
  return Number.isFinite(num) ? `${Math.round(num)} %` : '—';
}

export function statusLabel(status) {
  if (!status) return 'Inconnu';
  const map = { active: 'Actif', inactive: 'Inactif', offline: 'Hors ligne' };
  return map[String(status).toLowerCase()] || status;
}
