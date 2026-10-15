const express = require('express');

function createGameRouter(roomStore) {
  const router = express.Router();

  router.post('/host', (req, res) => {
    const { board } = req.body || {};
    if (!board || !Array.isArray(board.categories) || !Array.isArray(board.points)) {
      return res.status(400).json({ error: 'Choose a valid board before hosting.' });
    }

    const room = roomStore.create(board);
    return res.status(201).json({
      pin: room.pin,
      token: room.token,
      state: room.toPublicState(true)
    });
  });

  router.post('/join', (req, res) => {
    const pin = String(req.body.pin || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 6);
    const room = roomStore.get(pin);
    if (!room) {
      return res.status(404).json({ error: 'We could not find a game with that PIN.' });
    }

    const name = String(req.body.name || '').trim().slice(0, 24);
    if (!name) {
      return res.status(400).json({ error: 'Add your name to join.' });
    }

    const player = room.addPlayer(name);
    return res.json({ playerId: player.id, state: room.toPublicState() });
  });

  router.get('/state', (req, res) => {
    const room = roomStore.get(req.query.pin);
    if (!room) {
      return res.status(404).json({ error: 'This game has ended or the PIN is incorrect.' });
    }

    const hostToken = req.get('x-host-token');
    if (hostToken && hostToken !== room.token) {
      return res.status(403).json({ error: 'The host session is not valid.' });
    }

    return res.json(room.toPublicState(hostToken === room.token));
  });

  router.get('/game/:pin/media/:mediaId', (req, res) => {
    const room = roomStore.get(req.params.pin);
    const asset = room?.getMedia(req.params.mediaId);
    if (!asset) {
      return res.status(404).json({ error: 'This media is no longer available.' });
    }

    res.set('Cache-Control', 'no-store');
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Accept-Ranges', 'bytes');

    const range = req.get('range');
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match || (!match[1] && !match[2])) {
        return res.status(416).set('Content-Range', `bytes */${asset.buffer.length}`).end();
      }

      const suffixLength = match[1] ? null : Number(match[2]);
      const start = suffixLength === null
        ? Number(match[1])
        : Math.max(0, asset.buffer.length - suffixLength);
      const end = match[2] && suffixLength === null
        ? Math.min(Number(match[2]), asset.buffer.length - 1)
        : asset.buffer.length - 1;

      if (start >= asset.buffer.length || start > end) {
        return res.status(416).set('Content-Range', `bytes */${asset.buffer.length}`).end();
      }

      const partial = asset.buffer.subarray(start, end + 1);
      res.status(206);
      res.set('Content-Range', `bytes ${start}-${end}/${asset.buffer.length}`);
      res.set('Content-Length', String(partial.length));
      res.type(asset.contentType);
      return res.send(partial);
    }

    res.type(asset.contentType);
    return res.send(asset.buffer);
  });

  router.post('/game/:pin/leave', (req, res) => {
    const room = roomStore.get(req.params.pin);
    if (!room) {
      return res.status(404).json({ error: 'Game not found.' });
    }

    const { playerId } = req.body || {};
    if (!room.removePlayer(playerId)) {
      return res.status(404).json({ error: 'Player not found in this game.' });
    }

    return res.json({ ok: true, state: room.toPublicState() });
  });

  router.post('/game/:pin', (req, res) => {
    const room = roomStore.get(req.params.pin);
    if (!room) {
      return res.status(404).json({ error: 'Game not found.' });
    }

    const { action, token } = req.body || {};
    if (action === 'buzz') {
      const result = room.buzz(req.body.playerId);
      if (result.error) {
        return res.status(409).json({ error: result.error });
      }
      return res.json(result.state);
    }

    if (!token || token !== room.token) {
      return res.status(403).json({ error: 'Only the host can update the game.' });
    }

    if (action === 'sync') {
      room.updateBoard(req.body.board || room.board);
    } else if (action === 'select') {
      room.selectClue(req.body.clueId);
    } else if (action === 'reveal') {
      room.revealAnswer(req.body.revealed);
    } else if (action === 'finish-clue') {
      room.finishClue();
    } else if (action === 'score') {
      const updated = room.awardPoints(req.body.playerId, req.body.delta);
      if (!updated) {
        return res.status(400).json({ error: 'Choose an open clue and a valid whole-number score adjustment.' });
      }
    } else if (action === 'adjust-score') {
      const updated = room.adjustPlayerScore(req.body.playerId, req.body.delta);
      if (!updated) {
        return res.status(400).json({ error: 'Choose a player and enter a valid whole-number adjustment.' });
      }
    } else if (action === 'reset-buzz') {
      room.resetBuzz();
    } else if (action === 'reset-board') {
      room.resetBoard();
    } else if (action === 'reset-points') {
      room.resetPoints();
    } else if (action === 'set-buzzers') {
      room.setBuzzersEnabled(req.body.enabled);
    } else {
      return res.status(400).json({ error: 'Unknown game action.' });
    }

    return res.json(room.toPublicState(true));
  });

  router.delete('/game/:pin', (req, res) => {
    const room = roomStore.get(req.params.pin);
    if (!room) {
      return res.status(404).json({ error: 'Game not found.' });
    }
    if (req.body.token !== room.token) {
      return res.status(403).json({ error: 'Only the host can end this game.' });
    }

    roomStore.remove(room.pin);
    return res.json({ ok: true });
  });

  return router;
}

module.exports = { createGameRouter };