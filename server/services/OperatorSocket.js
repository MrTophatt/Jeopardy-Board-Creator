const fs = require('fs');
const http = require('http');
const path = require('path');

const SOCKET_PATH = process.env.OPERATOR_SOCKET || path.resolve(__dirname, '..', '..', '.operator.sock');

// Lets the person who runs the server list and end games with `npm run games`.
// It is a private file on this computer, so it cannot be reached from the web.
function openOperatorSocket(rooms) {
  const server = http.createServer((req, res) => {
    const pin = req.url.slice(1);
    const body = req.method === 'DELETE'
      ? { ended: rooms.remove(pin) }
      : rooms.list();
    res.end(JSON.stringify(body));
  });
  server.on('error', error => console.error(`Operator commands are unavailable: ${error.code}`));

  fs.rmSync(SOCKET_PATH, { force: true });
  const mask = process.umask(0o177);
  server.listen(SOCKET_PATH);
  process.umask(mask);
}

module.exports = { openOperatorSocket, SOCKET_PATH };