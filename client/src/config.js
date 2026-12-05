/**
 * Single source of truth for backend URLs.
 *
 * VITE_API_URL is optional:
 *   - empty (recommended in production behind Nginx): relative "/api" paths,
 *     so the browser calls the same origin and there is no CORS/mixed content.
 *   - set to "http://192.168.1.50:5000" when the frontend is served by
 *     `vite` on another port/machine during development.
 *
 * No localhost URL is hardcoded anywhere in the source.
 */
const rawApiUrl = String(import.meta.env.VITE_API_URL || '')
  .trim()
  .replace(/\/+$/, '');

/** Backend origin, "" when using same-origin relative requests. */
export const API_ORIGIN = rawApiUrl;

/** Axios base URL. */
export const API_BASE_URL = rawApiUrl ? `${rawApiUrl}/api` : '/api';

/** Socket.IO target. undefined = same origin as the page. */
export const SOCKET_URL = String(import.meta.env.VITE_SOCKET_URL || rawApiUrl)
  .trim()
  .replace(/\/+$/, '') || undefined;

export const SOCKET_PATH = '/socket.io';

/** True when the API lives on the same origin as the app. */
export const IS_SAME_ORIGIN = !rawApiUrl;
