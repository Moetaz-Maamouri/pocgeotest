import { useCallback, useEffect, useMemo, useState } from 'react';
import { io } from 'socket.io-client';
import { getErrorMessage, getList } from './api/client';
import { SOCKET_PATH, SOCKET_URL } from './config';
import { getToken, notifyUnauthorized } from './auth/session';
import { batteryLabel, formatTime, hasValidPosition, statusLabel } from './utils/format';
import MapComponent from './MapComponent';
import AdminPanel from './AdminPanel';
import RadioHistory from './RadioHistory';

function Dashboard({ auth, onLogout }) {
  const [radios, setRadios] = useState([]);
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [live, setLive] = useState(false);
  const [socketError, setSocketError] = useState('');
  const [showAdmin, setShowAdmin] = useState(false);
  const [historyRadio, setHistoryRadio] = useState(null);
  const [groupFilter, setGroupFilter] = useState('');
  const [lastUpdate, setLastUpdate] = useState(null);
  const [refreshing, setRefreshing] = useState(false);

  const isAdmin = auth?.user?.role === 'admin';

  const loadData = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setRefreshing(true);
    try {
      // getList() guarantees arrays even if the API returns an unexpected body.
      const [radioList, groupList] = await Promise.all([getList('/radios'), getList('/groups')]);
      setRadios(radioList);
      setGroups(groupList);
      setError('');
      setLastUpdate(new Date());
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setRefreshing(false);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // --- Real-time ---------------------------------------------------------
  useEffect(() => {
    const token = getToken();
    if (!token) return undefined;

    const socket = io(SOCKET_URL, {
      path: SOCKET_PATH,
      auth: { token },
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
      timeout: 15000,
    });

    const applyPosition = ({ radio, position }) => {
      if (!radio || !position) return;
      setRadios((previous) => {
        const index = previous.findIndex((item) => item.id === radio.id);
        if (index === -1) {
          // Unknown radio (created elsewhere): reload the authoritative list.
          loadData({ silent: true });
          return previous;
        }
        const next = [...previous];
        next[index] = {
          ...previous[index],
          status: radio.status ?? previous[index].status,
          batteryLevel: radio.batteryLevel ?? previous[index].batteryLevel,
          latitude: position.latitude,
          longitude: position.longitude,
          lastPositionAt: position.recordedAt,
          signalQuality: position.signalQuality,
        };
        return next;
      });
      setLastUpdate(new Date());
    };

    socket.on('connect', () => {
      setLive(true);
      setSocketError('');
    });

    socket.on('disconnect', (reason) => {
      setLive(false);
      if (reason !== 'io client disconnect') {
        setSocketError('Temps réel interrompu, reconnexion automatique…');
      }
    });

    socket.on('connect_error', (err) => {
      setLive(false);
      if (['AUTH_REQUIRED', 'INVALID_TOKEN', 'TOKEN_EXPIRED'].includes(err.message)) {
        setSocketError('Session expirée pour le temps réel.');
        notifyUnauthorized();
        return;
      }
      setSocketError('Connexion temps réel indisponible, reconnexion…');
    });

    socket.on('radio:position', applyPosition);
    socket.on('radio:created', () => loadData({ silent: true }));
    socket.on('radio:updated', () => loadData({ silent: true }));
    socket.on('radio:deleted', ({ id } = {}) => {
      if (id === undefined) return;
      setRadios((previous) => previous.filter((radio) => radio.id !== id));
    });

    return () => {
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [loadData]);

  // Fallback polling only while the socket is down.
  useEffect(() => {
    if (live) return undefined;
    const timer = setInterval(() => loadData({ silent: true }), 15000);
    return () => clearInterval(timer);
  }, [live, loadData]);

  const visibleRadios = useMemo(() => {
    if (!groupFilter) return radios;
    return radios.filter((radio) => String(radio.groupId) === groupFilter);
  }, [radios, groupFilter]);

  const stats = useMemo(
    () => ({
      total: visibleRadios.length,
      active: visibleRadios.filter((radio) => radio.status === 'active').length,
      located: visibleRadios.filter(hasValidPosition).length,
    }),
    [visibleRadios]
  );

  return (
    <div className="dashboard">
      <aside className="panel">
        <header className="panel-header">
          <div>
            <h1 className="panel-title">Flotte</h1>
            <p className="panel-subtitle">
              {stats.total} radio(s) · {stats.active} active(s) · {stats.located} localisée(s)
            </p>
          </div>
          <span className={`badge ${live ? 'badge-live' : 'badge-offline'}`}>
            <span className="dot" />
            {live ? 'Temps réel' : 'Hors ligne'}
          </span>
        </header>

        <div className="toolbar">
          <select
            value={groupFilter}
            onChange={(event) => setGroupFilter(event.target.value)}
            aria-label="Filtrer par groupe"
          >
            <option value="">Tous les groupes</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>

          <button type="button" className="btn" onClick={() => loadData()} disabled={refreshing}>
            {refreshing ? 'Actualisation…' : 'Actualiser'}
          </button>

          {isAdmin && (
            <button type="button" className="btn" onClick={() => setShowAdmin((value) => !value)}>
              {showAdmin ? 'Masquer admin' : 'Gestion admin'}
            </button>
          )}

          <button type="button" className="btn btn-danger" onClick={onLogout}>
            Déconnexion
          </button>
        </div>

        <div className="session-line">
          Connecté : <strong>{auth?.user?.name || auth?.user?.email}</strong> ({auth?.user?.role})
          {lastUpdate && <span className="muted"> · maj {formatTime(lastUpdate)}</span>}
        </div>

        {error && (
          <div className="alert alert-error" role="alert">
            <span>{error}</span>
            <button type="button" className="btn btn-small" onClick={() => loadData()}>
              Réessayer
            </button>
          </div>
        )}

        {socketError && !error && <div className="alert alert-warning">{socketError}</div>}

        {showAdmin && isAdmin && (
          <AdminPanel radios={radios} groups={groups} onChanged={() => loadData({ silent: true })} />
        )}

        {loading ? (
          <div className="empty-state">
            <div className="spinner" aria-hidden="true" />
            <p>Chargement des radios…</p>
          </div>
        ) : visibleRadios.length === 0 ? (
          <div className="empty-state">
            <p>
              Aucune radio {groupFilter ? 'dans ce groupe' : 'visible'} pour le moment.
              {isAdmin && ' Utilisez « Gestion admin » pour en ajouter.'}
            </p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Nom</th>
                  <th>Groupe</th>
                  <th>Statut</th>
                  <th>Batterie</th>
                  <th>Dernière position</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {visibleRadios.map((radio) => (
                  <tr key={radio.id}>
                    <td>
                      <button
                        type="button"
                        className="link-button"
                        onClick={() => setHistoryRadio(radio)}
                        title="Voir l'historique des positions"
                      >
                        {radio.name || `Radio #${radio.id}`}
                      </button>
                      <div className="muted small">{radio.imei}</div>
                    </td>
                    <td>{radio.groupName || '—'}</td>
                    <td>
                      <span className={`status status-${radio.status || 'unknown'}`}>
                        {statusLabel(radio.status)}
                      </span>
                    </td>
                    <td>{batteryLabel(radio.batteryLevel)}</td>
                    <td>
                      {hasValidPosition(radio) ? (
                        <>
                          {formatTime(radio.lastPositionAt)}
                          <div className="muted small">
                            {Number(radio.latitude).toFixed(4)}, {Number(radio.longitude).toFixed(4)}
                          </div>
                        </>
                      ) : (
                        <span className="muted">Aucune position</span>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-small"
                        onClick={() => setHistoryRadio(radio)}
                      >
                        Historique
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </aside>

      <main className="map-panel">
        <MapComponent radios={visibleRadios} focusRadioId={historyRadio?.id ?? null} />
      </main>

      {historyRadio && (
        <RadioHistory
          key={historyRadio.id}
          radio={historyRadio}
          onClose={() => setHistoryRadio(null)}
        />
      )}
    </div>
  );
}

export default Dashboard;
