#!/usr/bin/env node
'use strict';

/**
 * Socket.IO integration test against a running instance.
 *
 *   cd server
 *   API_URL=http://127.0.0.1:5000 TEST_PASSWORD=password123 node test/socket.test.js
 *
 * Requires socket.io-client (installed with the client, or add it as a
 * devDependency of the server). Creates and deletes its own radio/group.
 */

const path = require('node:path');
const config = require('../src/config');

function loadIoClient() {
  try {
    return require('socket.io-client');
  } catch {
    // Fallback: reuse the copy installed for the frontend.
    return require(path.resolve(__dirname, '../../client/node_modules/socket.io-client'));
  }
}

const { io } = loadIoClient();

const API_URL = (process.env.API_URL || `http://127.0.0.1:${config.port}`).replace(/\/+$/, '');
const ADMIN_USER = process.env.TEST_USERNAME || 'admin';
const ADMIN_PASS = process.env.TEST_PASSWORD || 'password123';
const VIEWER_USER = process.env.TEST_VIEWER_USERNAME || 'SecurityTeam';
const VIEWER_PASS = process.env.TEST_VIEWER_PASSWORD || '123456789';

const results = [];
let token = null;
let viewerToken = null;
let groupId = null;
let radioId = null;
const sockets = [];

function record(name, passed, detail = '') {
  results.push({ name, passed });
  console.log(`[${passed ? 'PASS' : 'FAIL'}] ${name}${detail ? ` -> ${detail}` : ''}`);
}

async function apiCall(method, url, body, authToken = token) {
  const response = await fetch(`${API_URL}${url}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: response.status, body: json };
}

function connect(authToken) {
  const socket = io(API_URL, {
    path: '/socket.io',
    auth: authToken ? { token: authToken } : {},
    transports: ['websocket'],
    reconnection: false,
    timeout: 5000,
    forceNew: true,
  });
  sockets.push(socket);
  return socket;
}

function waitFor(socket, event, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout en attendant ${event}`)), timeoutMs);
    socket.once(event, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  console.log(`API: ${API_URL}\n`);

  const login = await apiCall('POST', '/api/login', { username: ADMIN_USER, password: ADMIN_PASS }, null);
  token = login.body?.data?.token || null;
  record('admin login for socket test', Boolean(token), String(login.status));
  if (!token) return;

  // Unauthorized handshake must be rejected.
  const anonymous = connect(null);
  const authError = await waitFor(anonymous, 'connect_error').catch((err) => ({ message: err.message }));
  record('socket without token -> connect_error AUTH_REQUIRED', authError?.message === 'AUTH_REQUIRED', authError?.message);
  anonymous.close();

  // Invalid token must also be rejected.
  const badToken = connect('not-a-real-token');
  const badError = await waitFor(badToken, 'connect_error').catch((err) => ({ message: err.message }));
  record('socket with invalid token -> connect_error', ['INVALID_TOKEN', 'TOKEN_EXPIRED'].includes(badError?.message), badError?.message);
  badToken.close();

  // Create an isolated group + radio so existing fleet data is untouched.
  const group = await apiCall('POST', '/api/groups', { name: `Socket test ${Date.now()}` });
  groupId = group.body?.data?.id ?? null;
  record('test group created', Boolean(groupId), String(groupId));
  if (!groupId) return;

  const created = await apiCall('POST', '/api/radios', {
    imei: `SOCKET-${Date.now()}`,
    name: 'Radio socket test',
    groupId,
    status: 'offline',
  });
  radioId = created.body?.data?.id ?? null;
  record('test radio created', Boolean(radioId), String(radioId));
  if (!radioId) return;

  // --- Admin receives the broadcast ---
  const adminSocket = connect(token);
  const ready = await waitFor(adminSocket, 'session:ready').catch((err) => ({ error: err.message }));
  record('socket with valid token -> session:ready', ready?.role === 'admin', JSON.stringify(ready?.groupIds ?? ready));

  const positionPromise = waitFor(adminSocket, 'radio:position', 6000);
  const posted = await apiCall('POST', '/api/radio-positions', {
    radioId,
    latitude: 36.8001,
    longitude: 10.1801,
    signalQuality: -65,
    batteryLevel: 42,
  });
  record('POST /api/radio-positions -> 201', posted.status === 201, String(posted.status));

  const event = await positionPromise.catch((err) => ({ error: err.message }));
  record(
    'radio:position received with committed data',
    event?.radio?.id === radioId && Number(event?.position?.latitude) === 36.8001,
    event?.error || `radio=${event?.radio?.id} lat=${event?.position?.latitude}`
  );

  // --- A user outside the group must not receive it ---
  const viewerLogin = await apiCall('POST', '/api/login', { username: VIEWER_USER, password: VIEWER_PASS }, null);
  viewerToken = viewerLogin.body?.data?.token || null;
  if (viewerToken) {
    const viewerSocket = connect(viewerToken);
    const viewerReady = await waitFor(viewerSocket, 'session:ready').catch(() => null);
    record('viewer socket -> session:ready', Boolean(viewerReady), JSON.stringify(viewerReady?.groupIds));

    let leaked = false;
    viewerSocket.on('radio:position', (payload) => {
      if (payload?.radio?.id === radioId) leaked = true;
    });

    const secondPosition = await apiCall('POST', '/api/radio-positions', {
      radioId,
      latitude: 36.8002,
      longitude: 10.1802,
    });
    record('second position stored', secondPosition.status === 201, String(secondPosition.status));

    await sleep(1200);
    record('viewer outside the group receives nothing', leaked === false, leaked ? 'FUITE' : 'aucun événement');
    viewerSocket.close();
  } else {
    record('viewer socket isolation', true, 'IGNORÉ (compte lecteur indisponible)');
  }

  // --- Reconnection ---
  adminSocket.disconnect();
  const reconnected = connect(token);
  const readyAgain = await waitFor(reconnected, 'session:ready').catch(() => null);
  record('reconnection -> session:ready', Boolean(readyAgain), readyAgain ? 'ok' : 'échec');
  reconnected.close();
}

main()
  .catch((err) => record('test run completed without exception', false, err.message))
  .finally(async () => {
    for (const socket of sockets) {
      try {
        socket.close();
      } catch {
        /* ignore */
      }
    }
    try {
      if (radioId && token) await apiCall('DELETE', `/api/radios/${radioId}`);
      if (groupId && token) await apiCall('DELETE', `/api/groups/${groupId}`);
    } catch {
      /* ignore */
    }
    const passed = results.filter((r) => r.passed).length;
    const failed = results.length - passed;
    console.log(`\nRésultat: ${passed} réussi(s), ${failed} échoué(s) sur ${results.length}`);
    process.exitCode = failed === 0 ? 0 : 1;
  });
