// IPv6 visitors usually control a whole /64, so count that as one address.
function addressKey(ip = '') {
  return ip.includes('.') ? ip : ip.split(':').slice(0, 4).join(':');
}

// Counts requests per address in memory only, and forgets every address when the period ends.
// A whole class can share one address, so the limits must leave room for that.
function rateLimit({ max, minutes }) {
  const counts = new Map();
  setInterval(() => counts.clear(), minutes * 60 * 1000).unref();

  return (req, res, next) => {
    const key = addressKey(req.ip);
    const count = (counts.get(key) || 0) + 1;
    counts.set(key, count);
    if (count > max) {
      res.set('Retry-After', String(minutes * 60));
      return res.status(429).json({ error: `Too many requests from your network. Try again in ${minutes === 1 ? 'a minute' : `${minutes} minutes`}.` });
    }
    return next();
  };
}

module.exports = { rateLimit };