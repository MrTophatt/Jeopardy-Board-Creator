const path = require('path');
const express = require('express');
const { createGameRouter } = require('./routes/api/gameRoutes');
const { createPageRouter } = require('./routes/pageRoutes');
const { GameRoomStore } = require('./services/GameRoomStore');

function createApp() {
  const app = express();
  const projectRoot = path.resolve(__dirname, '..');
  const nodeModules = path.join(projectRoot, 'node_modules');
  const publicDirectory = path.join(projectRoot, 'public');
  const rooms = new GameRoomStore();

  app.set('view engine', 'ejs');
  app.set('views', path.join(projectRoot, 'views'));

  app.use(express.json({ limit: '50mb' }));
  app.use('/api', createGameRouter(rooms));
  app.use('/', createPageRouter());

  app.use('/vendor/bootstrap', express.static(path.join(nodeModules, 'bootstrap', 'dist')));
  app.use('/vendor/bootstrap-icons', express.static(path.join(nodeModules, 'bootstrap-icons', 'font')));
  app.use('/vendor/marked', express.static(path.join(nodeModules, 'marked', 'lib')));
  app.use('/vendor/dompurify', express.static(path.join(nodeModules, 'dompurify', 'dist')));
  app.use('/vendor/easymde', express.static(path.join(nodeModules, 'easymde', 'dist')));
  app.use(express.static(publicDirectory));

  return app;
}

module.exports = { createApp };