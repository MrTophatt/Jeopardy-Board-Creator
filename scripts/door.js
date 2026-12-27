// Passes web traffic to the site, which has no network of its own. It never looks at the content.
const net = require('net');

const server = net.createServer(visitor => {
  const site = net.connect(process.env.SITE_SOCKET);
  visitor.setNoDelay(true);
  visitor.on('error', () => site.destroy());
  visitor.on('close', () => site.destroy());
  site.on('error', () => visitor.destroy());
  // end() rather than destroy(), so a slow visitor still gets the last part of a download.
  site.on('close', () => visitor.end());
  visitor.pipe(site).pipe(visitor);
});

server.listen(3001, '0.0.0.0', () => console.log('The door is open on port 3001.'));
['SIGTERM', 'SIGINT'].forEach(signal => process.on(signal, () => process.exit(0)));