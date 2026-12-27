// npm run games              list the games on this server
// npm run games -- end PIN   end one game for everyone in it
const http = require('http');
const { SOCKET_PATH } = require('../server/services/OperatorSocket');

function ask(method, path) {
  return new Promise((resolve, reject) => {
    http.request({ socketPath: SOCKET_PATH, method, path }, res => {
      let text = '';
      res.on('data', part => { text += part; });
      res.on('end', () => resolve(JSON.parse(text)));
    }).on('error', reject).end();
  });
}

async function main() {
  const [command, value = ''] = process.argv.slice(2);
  if (command === 'end') {
    const pin = value.toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(pin)) throw new Error('Add the PIN of the game, for example: npm run games -- end ABC123');
    const { ended } = await ask('DELETE', `/${pin}`);
    console.log(ended ? `Game ${pin} has ended.` : `There is no game with the PIN ${pin}.`);
  } else {
    const games = await ask('GET', '/');
    if (games.length) console.table(games);
    else console.log('No games are running.');
  }
}

main().catch(error => {
  console.error(['ENOENT', 'ECONNREFUSED'].includes(error.code) ? 'The site is not running.' : error.message);
  process.exitCode = 1;
});