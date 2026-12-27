// The host's token or the player's key proves who is asking. They go in headers so no address contains them.
function identity({ hostToken, playerKey }) {
  if (hostToken) return { 'x-host-token': hostToken };
  return playerKey ? { 'x-player-key': playerKey } : {};
}

const BROWSER_KEY = 'jeopardy.gameBrowser';

// A random number for this browser in one game, so the host can keep out someone they block.
// Every game gets a new one, so it cannot be used to follow anyone between games.
function browserIdFor(pin) {
  try {
    const saved = JSON.parse(window.localStorage.getItem(BROWSER_KEY) || 'null');
    if (saved?.pin === pin) return saved.id;
    const id = Array.from(window.crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
    window.localStorage.setItem(BROWSER_KEY, JSON.stringify({ pin, id }));
    return id;
  } catch (error) {
    return null;
  }
}

class GameService {
  constructor(apiClient) {
    this.api = apiClient;
  }

  host(boards, settings) {
    return this.api.post('/api/host', { boards, settings });
  }

  join(pin, name) {
    return this.api.post('/api/join', { pin, name, browserId: browserIdFor(pin) });
  }

  getState(pin, { hostToken = null, playerKey = null, known = null } = {}) {
    const query = new URLSearchParams({ pin });
    if (known?.boardVersion) {
      query.set('since', known.updatedAt);
      query.set('boardVersion', known.boardVersion);
    }
    return this.api.request(`/api/state?${query}`, { headers: identity({ hostToken, playerKey }) });
  }

  act(pin, body, { playerKey = null, signal } = {}) {
    return this.api.post(`/api/game/${encodeURIComponent(pin)}`, body, { headers: identity({ playerKey }), signal });
  }

  openStream(pin, { hostToken = null, playerKey = null, signal }) {
    return fetch(`/api/game/${encodeURIComponent(pin)}/events`, {
      headers: identity({ hostToken, playerKey }),
      cache: 'no-store',
      signal
    });
  }

  clock(pin, playerKey, roundTrip, signal) {
    return this.api.post(`/api/game/${encodeURIComponent(pin)}/clock`, { roundTrip }, { headers: identity({ playerKey }), signal });
  }

  leave(pin, playerKey) {
    return this.api.post(`/api/game/${encodeURIComponent(pin)}/leave`, {}, { headers: identity({ playerKey }) });
  }

  end(pin, token) {
    return this.api.remove(`/api/game/${encodeURIComponent(pin)}`, { token });
  }
}

export { GameService };