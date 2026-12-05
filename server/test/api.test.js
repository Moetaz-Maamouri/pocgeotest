#!/usr/bin/env node
'use strict';

/**
 * End-to-end API test against a running instance.
 *
 *   cd server
 *   API_URL=http://127.0.0.1:5000 TEST_USERNAME=admin TEST_PASSWORD=password123 npm run test:api
 *
 * The test creates one radio + one group + one position of its own, then
 * deletes them, so existing data is never modified.
 */

const config = require('../src/config');

const API_URL = (process.env.API_URL || `http://127.0.0.1:${config.port}`).replace(/\/+$/, '');
const USERNAME = process.env.TEST_USERNAME || 'admin';
const PASSWORD = process.env.TEST_PASSWORD || 'password123';

const results = [];
let token = null;
let createdRadioId = null;
let createdGroupId = null;

function record(name, passed, detail = '') {
  results.push({ name, passed, detail });
  const icon = passed ? 'PASS' : 'FAIL';
  console.log(`[${icon}] ${name}${detail ? ` -> ${detail}` : ''}`);
}

async function call(method, path, { body, auth = true, headers = {} } = {}) {
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(auth && token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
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
  return { status: response.status, body: json, text, headers: response.headers };
}

async function main() {
  console.log(`API: ${API_URL}\n`);

  // ---------- Health ----------
  const health = await call('GET', '/api/health', { auth: false });
  record(
    'GET /api/health -> 200 + database up',
    health.status === 200 && health.body?.database?.status === 'up',
    `${health.status} database=${health.body?.database?.status}`
  );
  record(
    'health does not leak credentials',
    !health.text.toLowerCase().includes('password') && !health.text.toLowerCase().includes('db_user'),
    ''
  );

  // ---------- Auth ----------
  const anonymous = await call('GET', '/api/radios', { auth: false });
  record('GET /api/radios without token -> 401', anonymous.status === 401, String(anonymous.status));

  const badLogin = await call('POST', '/api/login', {
    auth: false,
    body: { username: USERNAME, password: 'definitely-wrong' },
  });
  record('POST /api/login wrong password -> 401', badLogin.status === 401, String(badLogin.status));

  const login = await call('POST', '/api/login', {
    auth: false,
    body: { username: USERNAME, password: PASSWORD },
  });
  token = login.body?.data?.token || null;
  record(
    'POST /api/login valid -> 200 + token + user',
    login.status === 200 && Boolean(token) && Boolean(login.body?.data?.user?.role),
    login.status === 200 ? `role=${login.body?.data?.user?.role}` : JSON.stringify(login.body)
  );

  if (!token) {
    console.log('\nImpossible de continuer sans token.');
    return;
  }

  const me = await call('GET', '/api/me');
  record('GET /api/me -> 200', me.status === 200 && me.body?.data?.id !== undefined, String(me.status));

  const requestWithTokenQuery = await call('GET', `/api/me`, { auth: false, headers: {} });
  record('GET /api/me without header -> 401', requestWithTokenQuery.status === 401, '');

  // ---------- Radios ----------
  const radios = await call('GET', '/api/radios');
  record(
    'GET /api/radios -> 200 + array + last position fields',
    radios.status === 200 &&
      Array.isArray(radios.body?.data) &&
      radios.body.data.every((radio) => 'latitude' in radio && 'groupName' in radio),
    `${radios.status} count=${radios.body?.data?.length ?? 'n/a'}`
  );

  // ---------- Groups ----------
  const groups = await call('GET', '/api/groups');
  record(
    'GET /api/groups -> 200 + array (table radio_groups)',
    groups.status === 200 && Array.isArray(groups.body?.data),
    `${groups.status} count=${groups.body?.data?.length ?? 'n/a'}`
  );

  // ---------- Positions ----------
  const positions = await call('GET', '/api/radio-positions?limit=5');
  record(
    'GET /api/radio-positions -> 200 + array',
    positions.status === 200 && Array.isArray(positions.body?.data),
    `${positions.status} count=${positions.body?.data?.length ?? 'n/a'}`
  );

  const latest = await call('GET', '/api/radio-positions/latest');
  record(
    'GET /api/radio-positions/latest -> 200',
    latest.status === 200 && Array.isArray(latest.body?.data),
    String(latest.status)
  );

  // ---------- Validation ----------
  const invalidRadio = await call('POST', '/api/radios', { body: { name: 'sans imei' } });
  record('POST /api/radios without imei -> 400', invalidRadio.status === 400, String(invalidRadio.status));

  const invalidPosition = await call('POST', '/api/radio-positions', {
    body: { radioId: 1, latitude: 500, longitude: 10 },
  });
  record('POST /api/radio-positions latitude 500 -> 400', invalidPosition.status === 400, String(invalidPosition.status));

  // ---------- Create / read / update / delete ----------
  const groupName = `Test groupe ${Date.now()}`;
  const group = await call('POST', '/api/groups', { body: { name: groupName } });
  createdGroupId = group.body?.data?.id ?? null;
  record('POST /api/groups -> 201', group.status === 201 && Boolean(createdGroupId), String(group.status));

  if (createdGroupId) {
    const imei = `TEST-${Date.now()}`;
    const radio = await call('POST', '/api/radios', {
      body: { imei, name: 'Radio de test', groupId: createdGroupId, status: 'offline' },
    });
    createdRadioId = radio.body?.data?.id ?? null;
    record(
      'POST /api/radios -> 201 with id',
      radio.status === 201 && Boolean(createdRadioId) && radio.body?.data?.imei === imei,
      `${radio.status} id=${createdRadioId}`
    );

    record(
      'new radio has no position yet (no fake GPS)',
      createdRadioId !== null && radio.body?.data?.latitude === null,
      `latitude=${radio.body?.data?.latitude}`
    );

    const duplicate = await call('POST', '/api/radios', {
      body: { imei, name: 'Doublon', groupId: createdGroupId },
    });
    record('POST /api/radios duplicate imei -> 409', duplicate.status === 409, String(duplicate.status));

    if (createdRadioId) {
      const updated = await call('PUT', `/api/radios/${createdRadioId}`, {
        body: { name: 'Radio de test modifiée', status: 'active' },
      });
      record(
        'PUT /api/radios/:id -> 200 + updated status',
        updated.status === 200 && updated.body?.data?.status === 'active',
        String(updated.status)
      );

      const position = await call('POST', '/api/radio-positions', {
        body: {
          radioId: createdRadioId,
          latitude: 36.8,
          longitude: 10.18,
          signalQuality: -70,
          batteryLevel: 55,
        },
      });
      record('POST /api/radio-positions -> 201', position.status === 201, String(position.status));

      const history = await call('GET', `/api/radios/${createdRadioId}/positions`);
      record(
        'GET /api/radios/:id/positions returns the stored fix',
        history.status === 200 && history.body?.data?.length === 1,
        `count=${history.body?.data?.length}`
      );

      const withPosition = await call('GET', `/api/radios/${createdRadioId}`);
      record(
        'GET /api/radios/:id exposes joined latitude/longitude',
        withPosition.status === 200 && Number(withPosition.body?.data?.latitude) === 36.8,
        `lat=${withPosition.body?.data?.latitude}`
      );

      const removed = await call('DELETE', `/api/radios/${createdRadioId}`);
      record('DELETE /api/radios/:id -> 200', removed.status === 200, String(removed.status));
      createdRadioId = null;

      const gone = await call('GET', `/api/radios/${radio.body.data.id}`);
      record('deleted radio -> 404', gone.status === 404, String(gone.status));
    }
  }

  if (createdGroupId) {
    const groupDeleted = await call('DELETE', `/api/groups/${createdGroupId}`);
    record('DELETE /api/groups/:id -> 200', groupDeleted.status === 200, String(groupDeleted.status));
    createdGroupId = null;
  }

  // ---------- Unknown route ----------
  const notFound = await call('GET', '/api/does-not-exist');
  record('unknown /api route -> 404 JSON', notFound.status === 404 && notFound.body?.code === 'NOT_FOUND', String(notFound.status));

  // ---------- Non-admin account: role + group scoping ----------
  if (process.env.TEST_VIEWER_USERNAME && process.env.TEST_VIEWER_PASSWORD) {
    const viewerLogin = await call('POST', '/api/login', {
      auth: false,
      body: { username: process.env.TEST_VIEWER_USERNAME, password: process.env.TEST_VIEWER_PASSWORD },
    });
    const viewerToken = viewerLogin.body?.data?.token || null;
    const viewer = viewerLogin.body?.data?.user;

    record('viewer login -> role non admin', viewerLogin.status === 200 && viewer?.role !== 'admin', viewer?.role || 'no token');

    if (viewerToken) {
      const forbidden = await call('POST', '/api/radios', {
        auth: false,
        headers: { Authorization: `Bearer ${viewerToken}` },
        body: { imei: `NOPE-${Date.now()}`, name: 'Interdit', groupId: 1 },
      });
      record('non-admin POST /api/radios -> 403', forbidden.status === 403, String(forbidden.status));

      const adminUsers = await call('GET', '/api/users', {
        auth: false,
        headers: { Authorization: `Bearer ${viewerToken}` },
      });
      record('non-admin GET /api/users -> 403', adminUsers.status === 403, String(adminUsers.status));

      const viewerRadios = await call('GET', '/api/radios', {
        auth: false,
        headers: { Authorization: `Bearer ${viewerToken}` },
      });
      const viewerGroups = Array.isArray(viewer?.groupIds) ? viewer.groupIds : [];
      const scoped =
        viewerRadios.status === 200 &&
        Array.isArray(viewerRadios.body?.data) &&
        viewerRadios.body.data.every((radio) => viewerGroups.includes(radio.groupId));
      record(
        'non-admin GET /api/radios is limited to own groups',
        scoped,
        `groups=${JSON.stringify(viewerGroups)} radios=${viewerRadios.body?.data?.length}`
      );

      const anyRadioId = radios.body?.data?.[0]?.id;
      if (anyRadioId) {
        const forbiddenPosition = await call('POST', '/api/radio-positions', {
          auth: false,
          headers: { Authorization: `Bearer ${viewerToken}` },
          body: { radioId: anyRadioId, latitude: 36.8, longitude: 10.18 },
        });
        record(
          'non-admin POST /api/radio-positions -> 403',
          forbiddenPosition.status === 403,
          String(forbiddenPosition.status)
        );
      }
    }
  } else {
    record('non-admin authorization', true, 'IGNORÉ (TEST_VIEWER_USERNAME non défini)');
  }
}

main()
  .catch((err) => {
    record('test run completed without exception', false, err.message);
  })
  .finally(async () => {
    // Safety net: never leave test rows behind.
    if (createdRadioId !== null || createdGroupId !== null) {
      try {
        if (token && createdRadioId !== null) await call('DELETE', `/api/radios/${createdRadioId}`);
        if (token && createdGroupId !== null) await call('DELETE', `/api/groups/${createdGroupId}`);
      } catch {
        /* ignore cleanup errors */
      }
    }
    const passed = results.filter((r) => r.passed).length;
    const failed = results.length - passed;
    console.log(`\nRésultat: ${passed} réussi(s), ${failed} échoué(s) sur ${results.length}`);
    process.exitCode = failed === 0 ? 0 : 1;
  });
