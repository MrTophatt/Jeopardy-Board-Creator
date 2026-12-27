const express = require('express');
const QRCode = require('qrcode');
const { serverNow } = require('../../services/GameRoom');
const { streamRoom } = require('./roomStream');

// Player ids are public, so a request only counts as a person's own when it carries their secret key.
const senderOf = (room, req) => room.personIdFor(req.get('x-player-key'));

function createGameRouter(roomStore) {
  const router = express.Router();

  router.get('/join-qr', async (req, res) => {
    let joinUrl;
    try {
      if (typeof req.query.url !== 'string' || req.query.url.length > 2048) {
        throw new Error('Invalid game link');
      }
      joinUrl = new URL(req.query.url);
      if (!['http:', 'https:'].includes(joinUrl.protocol)
        || joinUrl.username || joinUrl.password
        || !/^\/[A-Z0-9]{6}$/.test(joinUrl.pathname)
        || joinUrl.search || joinUrl.hash) {
        throw new Error('Invalid game link');
      }
    } catch {
      return res.status(400).json({ error: 'Choose a valid game link.' });
    }

    const image = await QRCode.toBuffer(joinUrl.href, {
      type: 'png',
      errorCorrectionLevel: 'M',
      margin: 4,
      scale: 8,
    });
    res.set('Cache-Control', 'private, max-age=3600');
    return res.type('png').send(image);
  });

  router.post('/host', (req, res) => {
    const { boards, settings } = req.body || {};
    const isValid = board => Array.isArray(board?.points) && Array.isArray(board?.categories)
      && board.categories.length > 0 && board.categories.every(category => Array.isArray(category?.clues));
    if (!Array.isArray(boards) || !boards.length || !boards.every(isValid)) {
      return res.status(400).json({ error: 'Choose a valid board before hosting.' });
    }

    if (roomStore.isFull() || !roomStore.hasSpaceFor(Number(req.get('content-length')) || 0)) {
      return res.status(503).json({ error: 'The server is full right now. Try again later.' });
    }

    const room = roomStore.create(boards, settings);
    return res.status(201).json({
      pin: room.pin,
      token: room.token,
      state: room.toPublicState('host')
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
      return res.status(400).json({ error: 'Add a nickname to join.' });
    }

    const browserId = /^[0-9a-f]{32}$/.test(req.body.browserId) ? req.body.browserId : null;
    const { person, key, error } = room.join(name, browserId);
    if (error) {
      return res.status(409).json({ error });
    }
    return res.json({ playerId: person.id, playerKey: key, state: room.toPublicState(room.viewerFor(person.id)) });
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

    if (hostToken) room.hostSeen = Date.now();
    const viewer = hostToken === room.token ? 'host' : room.viewerFor(senderOf(room, req));
    const sameBoard = req.query.boardVersion === room.boardVersion(viewer);
    if (sameBoard && Number(req.query.since) === room.updatedAt) {
      return res.json({ unchanged: true });
    }

    return res.json(room.toPublicState(viewer, !sameBoard));
  });

  router.get('/game/:pin/events', (req, res) => {
    const room = roomStore.get(req.params.pin);
    if (!room) {
      return res.status(404).json({ error: 'This game has ended or the PIN is incorrect.' });
    }

    const hostToken = req.get('x-host-token');
    if (hostToken && hostToken !== room.token) {
      return res.status(403).json({ error: 'The host session is not valid.' });
    }

    return streamRoom(room, req, res, {
      isHost: Boolean(hostToken),
      playerId: hostToken ? null : senderOf(room, req)
    });
  });

  router.post('/game/:pin/clock', (req, res) => {
    const room = roomStore.get(req.params.pin);
    room?.recordPing(senderOf(room, req), req.body?.roundTrip);
    return res.json({ now: serverNow() });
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

    if (!room.removePerson(senderOf(room, req))) {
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
      const result = room.buzz(senderOf(room, req), {
        round: req.body.round,
        reaction: req.body.reaction
      });
      if (result.error) {
        return res.status(409).json({ error: result.error });
      }
      return res.json(result.state);
    }

    // The chosen player can enter their own Daily Double wager.
    if (action === 'wager' && !token) {
      const isTheirTurn = room.dailyDouble?.playerId && room.dailyDouble.playerId === senderOf(room, req);
      const error = isTheirTurn ? room.setWager(req.body.wager) : 'It is not your turn to wager.';
      return error
        ? res.status(409).json({ error })
        : res.json(room.toPublicState('player', false));
    }

    if (!token || token !== room.token) {
      return res.status(403).json({ error: 'Only the host can update the game.' });
    }

    room.hostSeen = Date.now();
    if (action === 'sync') {
      if (!roomStore.hasSpaceFor(Number(req.get('content-length')) || 0)) {
        return res.status(503).json({ error: 'The server is full right now. Try again later.' });
      }
      room.updateBoard(req.body.board || room.board);
    } else if (action === 'settings') {
      room.updateSettings(req.body.settings);
    } else if (action === 'start') {
      room.start();
    } else if (action === 'intro-step') {
      room.setIntroStep(req.body.step);
    } else if (action === 'next-board') {
      if (!room.nextBoard()) {
        return res.status(409).json({ error: 'This was the last board.' });
      }
    } else if (action === 'finish-game') {
      room.setFinished(req.body.finished);
    } else if (action === 'kick') {
      const isGone = req.body.block === true ? room.block(req.body.playerId) : room.removePerson(req.body.playerId);
      if (!isGone) {
        return res.status(404).json({ error: 'That person is no longer in this game.' });
      }
    } else if (action === 'unblock') {
      if (!room.unblock(req.body.playerId)) {
        return res.status(404).json({ error: 'That person is not blocked.' });
      }
    } else if (action === 'set-role') {
      const error = room.setRole(req.body.playerId, req.body.role);
      if (error) {
        return res.status(409).json({ error });
      }
    } else if (action === 'wager-player') {
      if (!room.chooseWagerPlayer(req.body.playerId)) {
        return res.status(409).json({ error: 'Choose a player who is still in the game.' });
      }
    } else if (action === 'wager') {
      const error = room.setWager(req.body.wager);
      if (error) {
        return res.status(400).json({ error });
      }
    } else if (action === 'wager-show') {
      if (!room.showDailyDoubleClue()) {
        return res.status(409).json({ error: 'Choose a player and a wager first.' });
      }
    } else if (action === 'wager-skip') {
      room.skipDailyDouble();
    } else if (action === 'select') {
      room.selectClue(req.body.clueId);
    } else if (action === 'reveal') {
      room.revealAnswer(req.body.revealed);
    } else if (action === 'finish-clue') {
      room.finishClue();
    } else if (action === 'score') {
      const error = room.awardPoints(req.body.playerId, req.body.delta);
      if (error) {
        return res.status(400).json({ error });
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

    return res.json(room.toPublicState('host', ['sync', 'start', 'next-board'].includes(action)));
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