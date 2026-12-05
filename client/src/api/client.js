import axios from 'axios';
import { API_BASE_URL, API_ORIGIN } from '../config';
import { clearSession, getToken, notifyUnauthorized } from '../auth/session';

export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config) => {
  const token = getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const url = error.config?.url || '';
    // An expired/invalid token must not leave the UI in a broken half-logged state.
    if (status === 401 && !url.includes('/login')) {
      clearSession();
      notifyUnauthorized();
    }
    return Promise.reject(error);
  }
);

/** Turns any axios failure into a safe, human readable French message. */
export function getErrorMessage(error) {
  if (!error) return 'Erreur inconnue';
  if (error.code === 'ECONNABORTED') {
    return "Le serveur n'a pas répondu à temps. Vérifiez qu'il est démarré.";
  }
  if (error.response) {
    const data = error.response.data;
    if (data && typeof data === 'object' && typeof data.error === 'string') return data.error;
    if (error.response.status === 502 || error.response.status === 504) {
      return 'Le serveur API est injoignable (proxy Nginx ou backend arrêté).';
    }
    return `Erreur serveur (${error.response.status})`;
  }
  const target = API_ORIGIN || window.location.origin;
  return `Impossible de contacter l'API sur ${target}. Vérifiez le réseau, Nginx et que le backend est démarré.`;
}

/** Unwraps the standard `{ data: ... }` envelope. */
export function unwrap(response) {
  const body = response?.data;
  if (body && typeof body === 'object' && 'data' in body) return body.data;
  return body;
}

export async function getList(url, config) {
  const data = unwrap(await api.get(url, config));
  return Array.isArray(data) ? data : [];
}

export default api;
