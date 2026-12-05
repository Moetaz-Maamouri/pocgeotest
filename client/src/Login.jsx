import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import api, { getErrorMessage, unwrap } from './api/client';
import { saveSession } from './auth/session';

function Login({ setAuth }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();

  const handleLogin = async (event) => {
    event.preventDefault();
    if (loading) return;

    if (!username.trim() || !password) {
      setError('Renseignez votre identifiant et votre mot de passe.');
      return;
    }

    setLoading(true);
    setError('');

    try {
      const data = unwrap(await api.post('/login', { username: username.trim(), password }));
      if (!data?.token || !data?.user) {
        throw new Error('Réponse du serveur invalide');
      }
      saveSession(data.token, data.user);
      setAuth({ token: data.token, user: data.user });
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      <form className="login-card" onSubmit={handleLogin} noValidate>
        <h1 className="login-title">POC Géolocalisation Radio</h1>
        <p className="login-subtitle">Suivi de flotte en temps réel</p>

        <label className="field">
          <span>Identifiant ou email</span>
          <input
            type="text"
            autoComplete="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            disabled={loading}
            required
          />
        </label>

        <label className="field">
          <span>Mot de passe</span>
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={loading}
            required
          />
        </label>

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        <button type="submit" className="btn btn-primary btn-block" disabled={loading}>
          {loading ? 'Connexion…' : 'Se connecter'}
        </button>
      </form>
    </div>
  );
}

export default Login;
