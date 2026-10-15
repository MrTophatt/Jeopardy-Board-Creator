class GameService {
  constructor(apiClient) {
    this.api = apiClient;
  }

  host(board) {
    return this.api.post('/api/host', { board });
  }

  join(pin, name) {
    return this.api.post('/api/join', { pin, name });
  }

  getState(pin, hostToken = null) {
    const options = hostToken
      ? { headers: { 'x-host-token': hostToken } }
      : {};
    return this.api.request(`/api/state?pin=${encodeURIComponent(pin)}`, options);
  }

  act(pin, body) {
    return this.api.post(`/api/game/${encodeURIComponent(pin)}`, body);
  }

  leave(pin, playerId) {
    return this.api.post(`/api/game/${encodeURIComponent(pin)}/leave`, { playerId });
  }

  end(pin, token) {
    return this.api.remove(`/api/game/${encodeURIComponent(pin)}`, { token });
  }
}

export { GameService };