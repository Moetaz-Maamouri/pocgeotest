import { useState } from 'react';
import api, { getErrorMessage, unwrap } from './api/client';
import { hasValidPosition, statusLabel } from './utils/format';

const EMPTY_RADIO = { imei: '', name: '', groupId: '', status: 'offline' };
const STATUSES = ['active', 'inactive', 'offline'];

function AdminPanel({ radios, groups, onChanged }) {
  const [form, setForm] = useState(EMPTY_RADIO);
  const [groupName, setGroupName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const resetMessages = () => {
    setError('');
    setNotice('');
  };

  const addRadio = async (event) => {
    event.preventDefault();
    resetMessages();

    if (!form.imei.trim() || !form.name.trim() || !form.groupId) {
      setError("L'IMEI, le nom et le groupe sont obligatoires.");
      return;
    }

    setBusy(true);
    try {
      unwrap(
        await api.post('/radios', {
          imei: form.imei.trim(),
          name: form.name.trim(),
          groupId: Number(form.groupId),
          status: form.status,
        })
      );
      setForm(EMPTY_RADIO);
      setNotice('Radio ajoutée.');
      onChanged();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const addGroup = async (event) => {
    event.preventDefault();
    resetMessages();
    if (!groupName.trim()) {
      setError('Le nom du groupe est obligatoire.');
      return;
    }
    setBusy(true);
    try {
      unwrap(await api.post('/groups', { name: groupName.trim() }));
      setGroupName('');
      setNotice('Groupe créé.');
      onChanged();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async () => {
    if (!editing) return;
    resetMessages();

    if (!editing.name.trim() || !editing.imei.trim() || !editing.groupId) {
      setError("Le nom, l'IMEI et le groupe sont obligatoires.");
      return;
    }

    setSavingEdit(true);
    try {
      unwrap(
        await api.put(`/radios/${editing.id}`, {
          name: editing.name.trim(),
          imei: editing.imei.trim(),
          groupId: Number(editing.groupId),
          status: editing.status,
        })
      );
      setEditing(null);
      setNotice('Radio mise à jour.');
      onChanged();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSavingEdit(false);
    }
  };

  const deleteRadio = async (radio) => {
    if (!window.confirm(`Supprimer « ${radio.name || radio.imei} » et tout son historique de positions ?`)) {
      return;
    }
    resetMessages();
    setBusy(true);
    try {
      await api.delete(`/radios/${radio.id}`);
      setNotice('Radio supprimée.');
      onChanged();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const deleteGroup = async (group) => {
    if (!window.confirm(`Supprimer le groupe « ${group.name} » ?`)) return;
    resetMessages();
    setBusy(true);
    try {
      await api.delete(`/groups/${group.id}`);
      setNotice('Groupe supprimé.');
      onChanged();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="admin-panel">
      <h2 className="section-title">Gestion admin</h2>

      {error && <div className="alert alert-error">{error}</div>}
      {notice && <div className="alert alert-success">{notice}</div>}

      <form className="admin-form" onSubmit={addRadio}>
        <h3>Ajouter une radio</h3>
        <div className="form-row">
          <input
            placeholder="IMEI"
            value={form.imei}
            maxLength={100}
            onChange={(event) => setForm({ ...form, imei: event.target.value })}
            disabled={busy}
            required
          />
          <input
            placeholder="Nom"
            value={form.name}
            maxLength={100}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
            disabled={busy}
            required
          />
          <select
            value={form.groupId}
            onChange={(event) => setForm({ ...form, groupId: event.target.value })}
            disabled={busy}
            required
          >
            <option value="">Groupe…</option>
            {groups.map((group) => (
              <option key={group.id} value={group.id}>
                {group.name}
              </option>
            ))}
          </select>
          <select
            value={form.status}
            onChange={(event) => setForm({ ...form, status: event.target.value })}
            disabled={busy}
            aria-label="Statut initial"
          >
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {statusLabel(status)}
              </option>
            ))}
          </select>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Ajouter
          </button>
        </div>
        <p className="muted small">
          Les coordonnées GPS ne sont pas saisies ici : elles proviennent des positions envoyées par la radio
          (POST /api/radio-positions).
        </p>
      </form>

      <form className="admin-form" onSubmit={addGroup}>
        <h3>Créer un groupe</h3>
        <div className="form-row">
          <input
            placeholder="Nom du groupe"
            value={groupName}
            maxLength={100}
            onChange={(event) => setGroupName(event.target.value)}
            disabled={busy}
            required
          />
          <button type="submit" className="btn" disabled={busy}>
            Créer
          </button>
        </div>
        {groups.length > 0 && (
          <ul className="group-list">
            {groups.map((group) => (
              <li key={group.id}>
                <span>
                  <strong>{group.name}</strong>
                  <span className="muted small"> · {group.radioCount ?? 0} radio(s)</span>
                </span>
                <button
                  type="button"
                  className="btn btn-small btn-danger"
                  onClick={() => deleteGroup(group)}
                  disabled={busy || (group.radioCount ?? 0) > 0}
                  title={
                    (group.radioCount ?? 0) > 0
                      ? 'Déplacez ou supprimez les radios de ce groupe avant de le supprimer'
                      : 'Supprimer le groupe'
                  }
                >
                  Supprimer
                </button>
              </li>
            ))}
          </ul>
        )}
      </form>

      <div className="admin-form">
        <h3>Radios existantes ({radios.length})</h3>
        {radios.length === 0 ? (
          <p className="muted">Aucune radio enregistrée.</p>
        ) : (
          <ul className="group-list">
            {radios.map((radio) => (
              <li key={radio.id} className="radio-row">
                {editing?.id === radio.id ? (
                  <div className="form-row form-row-edit">
                    <input
                      value={editing.name}
                      onChange={(event) => setEditing({ ...editing, name: event.target.value })}
                      maxLength={100}
                      aria-label="Nom"
                    />
                    <input
                      value={editing.imei}
                      onChange={(event) => setEditing({ ...editing, imei: event.target.value })}
                      maxLength={100}
                      aria-label="IMEI"
                    />
                    <select
                      value={editing.groupId}
                      onChange={(event) => setEditing({ ...editing, groupId: event.target.value })}
                      aria-label="Groupe"
                    >
                      {groups.map((group) => (
                        <option key={group.id} value={group.id}>
                          {group.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={editing.status}
                      onChange={(event) => setEditing({ ...editing, status: event.target.value })}
                      aria-label="Statut"
                    >
                      {STATUSES.map((status) => (
                        <option key={status} value={status}>
                          {statusLabel(status)}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-small btn-primary"
                      onClick={saveEdit}
                      disabled={savingEdit}
                    >
                      {savingEdit ? 'Enregistrement…' : 'Enregistrer'}
                    </button>
                    <button type="button" className="btn btn-small" onClick={() => setEditing(null)}>
                      Annuler
                    </button>
                  </div>
                ) : (
                  <>
                    <span>
                      <strong>{radio.name || `Radio #${radio.id}`}</strong>
                      <span className="muted small">
                        {' '}
                        · {radio.imei} · {radio.groupName || 'sans groupe'} ·{' '}
                        {hasValidPosition(radio) ? 'position connue' : 'sans position'}
                      </span>
                    </span>
                    <span className="row-actions">
                      <button
                        type="button"
                        className="btn btn-small"
                        onClick={() =>
                          setEditing({
                            id: radio.id,
                            name: radio.name || '',
                            imei: radio.imei || '',
                            groupId: String(radio.groupId ?? ''),
                            status: radio.status || 'offline',
                          })
                        }
                        disabled={busy}
                      >
                        Modifier
                      </button>
                      <button
                        type="button"
                        className="btn btn-small btn-danger"
                        onClick={() => deleteRadio(radio)}
                        disabled={busy}
                      >
                        Supprimer
                      </button>
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export default AdminPanel;
