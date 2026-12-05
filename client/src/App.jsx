import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import Login from './Login';
import Dashboard from './Dashboard';
import api, { unwrap } from './api/client';
import { UNAUTHORIZED_EVENT, clearSession, getToken, getUser, saveSession } from './auth/session';

function App() {
  const [auth, setAuth] = useState(null);
  const [checking, setChecking] = useState(true);

  const logout = useCallback(() => {
    clearSession();
    setAuth(null);
  }, []);

  // Restore the session from storage, then confirm the token with the API.
  useEffect(() => {
    let cancelled = false;

    async function restore() {
      const token = getToken();
      const storedUser = getUser();

      if (!token || !storedUser) {
        clearSession();
        if (!cancelled) setChecking(false);
        return;
      }

      if (!cancelled) setAuth({ token, user: storedUser });

      try {
        const freshUser = unwrap(await api.get('/me'));
        if (cancelled || !freshUser) return;
        saveSession(token, freshUser);
        setAuth({ token, user: freshUser });
      } catch (error) {
        // Network/5xx: keep the cached session, the dashboard shows the error.
        // 401: the axios interceptor already cleared the session.
        if (error.response?.status === 401 && !cancelled) setAuth(null);
      } finally {
        if (!cancelled) setChecking(false);
      }
    }

    restore();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    window.addEventListener(UNAUTHORIZED_EVENT, logout);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, logout);
  }, [logout]);

  if (checking) {
    return (
      <div className="app-loading">
        <div className="spinner" aria-hidden="true" />
        <p>Chargement de la session…</p>
      </div>
    );
  }

  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/"
          element={auth ? <Navigate to="/dashboard" replace /> : <Login setAuth={setAuth} />}
        />
        <Route
          path="/dashboard"
          element={
            auth ? (
              <Dashboard auth={auth} onLogout={logout} />
            ) : (
              <Navigate to="/" replace />
            )
          }
        />
        <Route path="*" element={<Navigate to={auth ? '/dashboard' : '/'} replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
