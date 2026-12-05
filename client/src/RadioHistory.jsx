import { useEffect, useState } from 'react';
import { getErrorMessage, getList } from './api/client';
import { batteryLabel, formatCoordinate, formatDateTime } from './utils/format';

/**
 * Mounted with key={radio.id} by Dashboard, so the initial state below is
 * always correct for the radio being displayed.
 */
function RadioHistory({ radio, onClose }) {
  const [state, setState] = useState({ positions: [], loading: true, error: '' });

  useEffect(() => {
    let cancelled = false;

    getList('/radio-positions', { params: { radioId: radio.id, limit: 200 } })
      .then((data) => {
        if (!cancelled) setState({ positions: data, loading: false, error: '' });
      })
      .catch((err) => {
        if (!cancelled) setState({ positions: [], loading: false, error: getErrorMessage(err) });
      });

    return () => {
      cancelled = true;
    };
  }, [radio.id]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const { positions, loading, error } = state;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Historique des positions">
      <div className="modal">
        <header className="modal-header">
          <div>
            <h2>Historique — {radio.name || `Radio #${radio.id}`}</h2>
            <p className="muted small">{radio.imei} · 200 dernières positions enregistrées</p>
          </div>
          <button type="button" className="btn btn-small" onClick={onClose}>
            Fermer
          </button>
        </header>

        {loading && <p className="muted">Chargement de l’historique…</p>}
        {error && <div className="alert alert-error">{error}</div>}

        {!loading && !error && positions.length === 0 && (
          <p className="muted">Aucune position enregistrée pour cette radio.</p>
        )}

        {!loading && positions.length > 0 && (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Horodatage</th>
                  <th>Latitude</th>
                  <th>Longitude</th>
                  <th>Signal</th>
                  <th>Batterie</th>
                </tr>
              </thead>
              <tbody>
                {positions.map((position) => (
                  <tr key={position.id}>
                    <td>{position.id}</td>
                    <td>{formatDateTime(position.recordedAt)}</td>
                    <td>{formatCoordinate(position.latitude)}</td>
                    <td>{formatCoordinate(position.longitude)}</td>
                    <td>{position.signalQuality ?? '—'}</td>
                    <td>{batteryLabel(position.batteryLevel)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export default RadioHistory;
