const express = require('express');

function createPageRouter() {
  const router = express.Router();

  router.get('/boards', (req, res) => {
    res.render('pages/boards/index');
  });

  router.get('/legal', (req, res) => {
    res.render('pages/legal/index');
  });

  router.get('/', (req, res) => {
    if (!req.query.board && !(req.query.folder && req.query.host === '1')) {
      return res.render('pages/start/index');
    }

    if (req.query.host === '1') {
      return res.render('pages/live-game/index');
    }

    return res.render('pages/editor/index');
  });

  router.get(/^\/([A-Za-z0-9]{6})\/?$/, (req, res) => {
    const pin = req.params[0].toUpperCase();
    if (req.path !== `/${pin}`) {
      return res.redirect(308, `/${pin}`);
    }

    return res.render('pages/live-game/index');
  });

  // A second screen for the audience, with nothing on it that only the host should see.
  router.get(/^\/([A-Za-z0-9]{6})\/present\/?$/, (req, res) => {
    const path = `/${req.params[0].toUpperCase()}/present`;
    if (req.path !== path) return res.redirect(308, path);
    return res.render('pages/presentation/index');
  });

  return router;
}

module.exports = { createPageRouter };