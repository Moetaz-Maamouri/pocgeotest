'use strict';

const http = require('node:http');
const express = require('express');
const cors = require('cors');

const config = require('./src/config');
const db = require('./src/db');
const { initSockets } = require('./src/sockets');
const { notFound, errorHandler } = require('./src/middleware/errors');
const apiRoutes = require('./src/routes');

const app = express();

app.disable('x-powered-by');
// Nginx terminates the connection and forwards X-Forwarded-For.
app.set('trust proxy', 1);

app.use(
  cors({
    origin(origin, callback) {
      // No Origin header = same-origin, curl, or server-to-server call.
      if (!origin) return callback(null, true);
      const allowed = config.corsOrigins.includes(origin.replace(/\/+$/, ''));
      if (!allowed && config.logRequests) {
        console.warn(`[cors] origine refusée: ${origin}`);
      }
      return callback(null, allowed);
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    exposedHeaders: ['Content-Length'],
    maxAge: 86_400,
  })
);

app.use(express.json({ limit: '256kb' }));

if (config.logRequests) {
  app.use((req, res, next) => {
    const startedAt = Date.now();
    res.on('finish', () => {
      const duration = Date.now() - startedAt;
      console.log(`[http] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${duration}ms)`);
    });
    next();
  });
}

app.get('/', (req, res) => {
  res.json({ name: 'pocgeo-api', version: '1.0.0', health: '/api/health' });
});

app.use('/api', apiRoutes);
app.use(notFound);
app.use(errorHandler);

const server = http.createServer(app);
const io = initSockets(server);
app.set('io', io);

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[serveur] le port ${config.port} est déjà utilisé.`);
  } else {
    console.error('[serveur] erreur:', err);
  }
  process.exit(1);
});

server.listen(config.port, config.host, async () => {
  console.log(
    `[serveur] pocgeo-api à l'écoute sur http://${config.host}:${config.port} (${config.nodeEnv})`
  );
  const health = await db.checkDatabase();
  if (health.status === 'up') {
    console.log(`[serveur] PostgreSQL connecté (${health.latencyMs} ms)`);
  } else {
    console.error(
      `[serveur] PostgreSQL INJOIGNABLE (${health.error}) - l'API répondra 503. Vérifiez server/.env et que PostgreSQL est démarré.`
    );
  }
});

async function shutdown(signal) {
  console.log(`[serveur] ${signal} reçu, arrêt en cours...`);
  io.close();
  server.close(async () => {
    try {
      await db.closeDatabase();
    } catch (err) {
      console.error('[serveur] fermeture du pool:', err.message);
    }
    process.exit(0);
  });
  // Never hang forever on stuck sockets.
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => {
  console.error('[serveur] promesse non gérée:', reason);
});

module.exports = { app, server, io };
