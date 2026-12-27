const path = require('path');
const express = require('express');
const { createGameRouter } = require('./routes/api/gameRoutes');
const { createPageRouter } = require('./routes/pageRoutes');
const { GameRoomStore } = require('./services/GameRoomStore');
const { CONTENT_POLICY } = require('./services/ContentPolicy');
const { rateLimit } = require('./services/RateLimiter');

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function createApp() {
  const app = express();
  const projectRoot = path.resolve(__dirname, '..');
  const nodeModules = path.join(projectRoot, 'node_modules');
  const publicDirectory = path.join(projectRoot, 'public');
  const rooms = new GameRoomStore();

  // A proxy on this computer passes on the visitor's address, which the limits need.
  // In the container that comes through a socket file, which has no address of its own.
  app.set('trust proxy', address => !address || LOOPBACK.has(address));
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': CONTENT_POLICY,
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
      'Referrer-Policy': 'strict-origin-when-cross-origin'
    });
    next();
  });

  app.set('view engine', 'ejs');
  app.set('views', path.join(projectRoot, 'views'));

  // These come before the body is read, so a blocked request costs almost nothing.
  app.use('/api', rateLimit({ max: 6000, minutes: 1 }));
  app.post('/api/host', rateLimit({ max: 30, minutes: 10 }));
  app.post('/api/join', rateLimit({ max: 150, minutes: 1 }));
  app.use(['/api/join', '/api/game/:pin/clock', '/api/game/:pin/leave'], express.json({ limit: '10kb' }));
  app.use('/api', express.json({ limit: '50mb' }));
  app.use('/api', createGameRouter(rooms));
  app.use('/', createPageRouter());

  app.use('/vendor/bootstrap', express.static(path.join(nodeModules, 'bootstrap', 'dist')));
  app.use('/vendor/bootstrap-icons', express.static(path.join(nodeModules, 'bootstrap-icons', 'font')));
  app.use('/vendor/marked', express.static(path.join(nodeModules, 'marked', 'lib')));
  app.use('/vendor/dompurify', express.static(path.join(nodeModules, 'dompurify', 'dist')));
  app.use('/vendor/easymde', express.static(path.join(nodeModules, 'easymde', 'dist')));
  app.use('/vendor/zxing-browser', express.static(path.join(nodeModules, '@zxing', 'browser', 'umd')));
  app.use(express.static(publicDirectory));

  // Never log the request itself: it can contain names or board text.
  app.use((error, req, res, next) => {
    const status = error.status || error.statusCode || 500;
    if (status >= 500) console.error(error.stack);
    if (res.headersSent) return next(error);
    const message = status === 413 ? 'This is too large to send to the server.'
      : status < 500 ? 'The server could not read that request.'
        : 'Something went wrong on the server.';
    return res.status(status).json({ error: message });
  });

  return { app, rooms };
}

module.exports = { createApp };