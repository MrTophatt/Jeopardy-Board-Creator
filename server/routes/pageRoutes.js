const express = require('express');

function createPageRouter() {
  const router = express.Router();

  router.get('/boards', (req, res) => {
    res.render('pages/boards/index');
  });

  router.get('/', (req, res) => {
    if (!req.query.board) {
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

  return router;
}

module.exports = { createPageRouter };