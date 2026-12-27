const HEARTBEAT = 15000;

// Send room changes the moment they happen. The board is only included when it changed.
function streamRoom(room, req, res, { isHost, playerId }) {
  const isMember = [...room.players, ...room.spectators].some(person => person.id === playerId);
  let sentVersion = null;
  let waitingForDrain = false;
  let missedUpdate = false;

  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    'X-Accel-Buffering': 'no'
  });
  res.flushHeaders();
  req.socket.setNoDelay(true);

  const send = payload => {
    waitingForDrain = !res.write(`data: ${JSON.stringify(payload)}\n\n`);
  };
  const sendState = () => {
    if (room.ended) {
      stop();
      res.end(`data: ${JSON.stringify({ type: 'ended' })}\n\n`);
      return;
    }

    // On a slow connection skip stale updates; the newest one goes out after the drain.
    if (waitingForDrain) {
      missedUpdate = true;
      return;
    }
    missedUpdate = false;
    const viewer = isHost ? 'host' : room.viewerFor(playerId);
    const version = room.boardVersion(viewer);
    send({ type: 'state', state: room.toPublicState(viewer, version !== sentVersion) });
    sentVersion = version;
  };

  const unsubscribe = room.subscribe(sendState, isMember ? playerId : null);
  const hostLeft = isHost ? room.hostConnected() : null;
  let stopped = false;
  const heartbeat = setInterval(() => {
    if (!waitingForDrain) send({ type: 'ping' });
  }, HEARTBEAT);
  const stop = () => {
    if (stopped) return;
    stopped = true;
    hostLeft?.();
    clearInterval(heartbeat);
    unsubscribe();
  };

  res.on('drain', () => {
    waitingForDrain = false;
    if (missedUpdate) sendState();
  });
  res.on('error', stop);
  res.on('close', stop);
  sendState();
}

module.exports = { streamRoom };