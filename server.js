const fs = require('fs');
const { createApp } = require('./server/app');
const { openOperatorSocket } = require('./server/services/OperatorSocket');

const port = Number(process.env.PORT) || 3001;
const host = process.env.HOST || '0.0.0.0';
// In the container the site has no network and listens on this socket file instead of a port.
const socketPath = process.env.SITE_SOCKET;
const { app, rooms } = createApp();

function ready(error) {
  if (error) throw error;
  openOperatorSocket(rooms);
  console.log(`Jeopardy Maker is ready at ${socketPath || `http://localhost:${port}`}`);
}

if (socketPath) {
  fs.rmSync(socketPath, { force: true });
  app.listen(socketPath, ready);
} else {
  app.listen(port, host, ready);
}

// Without this a container ignores the request to stop and is killed after ten seconds.
['SIGTERM', 'SIGINT'].forEach(signal => process.on(signal, () => process.exit(0)));