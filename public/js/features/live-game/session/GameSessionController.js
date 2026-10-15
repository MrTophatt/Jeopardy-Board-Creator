import { GamePin } from '../services/GamePin.js';

class GameSessionController {
  constructor(gameService, callbacks = {}) {
    this.games = gameService;
    this.hostGame = null;
    this.playerGame = null;
    this.pollTimer = null;
    this.restoreTimer = null;
    this.hostSessionKey = 'jeopardy.hostSession';
    this.playerSessionKey = 'jeopardy.playerSession';
    this.onHostState = callbacks.onHostState || (() => {});
    this.onPlayerState = callbacks.onPlayerState || (() => {});
    this.onUnavailable = callbacks.onUnavailable || (() => {});
  }

  async hostBoard(board) {
    if (this.hostGame || this.playerGame) {
      throw new Error('End or leave the current game before hosting another.');
    }

    const result = await this.games.host(board);
    this.cancelSessionRestore();
    this.hostGame = {
      pin: result.pin,
      token: result.token,
      state: result.state
    };
    this.clearPlayerSession();
    this.saveHostSession();
    this.startPolling();
    return result;
  }

  async joinGame(pin, name) {
    if (this.hostGame || this.playerGame) {
      throw new Error('End or leave the current game before joining another.');
    }

    const result = await this.games.join(pin, name);
    this.cancelSessionRestore();
    this.playerGame = {
      pin,
      playerId: result.playerId,
      name,
      state: result.state,
      lastUpdate: result.state.updatedAt
    };
    this.clearHostSession();
    this.savePlayerSession();
    this.startPolling();
    return result;
  }

  async restoreSavedSession(preferredPin = null) {
    if (this.hostGame || this.playerGame) {
      return this.hostGame?.state || this.playerGame?.state || null;
    }

    const routePin = GamePin.normalize(preferredPin);
    const savedHost = this.readSession(this.hostSessionKey);
    if (savedHost?.pin && savedHost?.token) {
      if (!routePin || GamePin.normalize(savedHost.pin) === routePin) {
        const state = await this.restoreHostGame(savedHost);
        if (state || this.restoreTimer) {
          return state;
        }
      } else {
        await this.games.end(savedHost.pin, savedHost.token).catch(() => null);
        this.clearHostSession();
      }
    } else if (savedHost) {
      this.clearHostSession();
    }

    const savedPlayer = this.readSession(this.playerSessionKey);
    if (savedPlayer?.pin && savedPlayer?.playerId) {
      if (routePin && GamePin.normalize(savedPlayer.pin) !== routePin) {
        await this.games.leave(savedPlayer.pin, savedPlayer.playerId).catch(() => null);
        this.clearPlayerSession();
        return null;
      }

      return this.restorePlayerGame(savedPlayer);
    }

    if (savedPlayer) {
      this.clearPlayerSession();
    }

    return null;
  }

  async restoreHostGame(savedSession) {
    const pin = GamePin.normalize(savedSession.pin);
    try {
      const state = await this.games.getState(pin, savedSession.token);
      this.hostGame = {
        pin,
        token: savedSession.token,
        state
      };
      this.clearPlayerSession();
      this.saveHostSession();
      this.startPolling();
      this.onHostState(state, 'restore');
      return state;
    } catch (error) {
      if (error.status === 404) {
        this.clearHostSession();
      } else {
        this.scheduleSessionRestore();
      }
      return null;
    }
  }

  async restorePlayerGame(savedSession) {
    const pin = GamePin.normalize(savedSession.pin);
    try {
      const state = await this.games.getState(pin);
      const player = state.players?.find(item => item.id === savedSession.playerId);
      if (!player) {
        this.clearPlayerSession();
        return null;
      }

      this.playerGame = {
        pin,
        playerId: player.id,
        name: player.name,
        state,
        lastUpdate: state.updatedAt
      };
      this.clearHostSession();
      this.savePlayerSession();
      this.startPolling();
      this.onPlayerState(state);
      return state;
    } catch (error) {
      if (error.status === 404) {
        this.clearPlayerSession();
      } else {
        this.scheduleSessionRestore();
      }
      return null;
    }
  }

  scheduleSessionRestore() {
    if (this.restoreTimer) {
      return;
    }

    this.restoreTimer = window.setTimeout(() => {
      this.restoreTimer = null;
      this.restoreSavedSession();
    }, 2500);
  }

  cancelSessionRestore() {
    window.clearTimeout(this.restoreTimer);
    this.restoreTimer = null;
  }

  readSession(key) {
    let savedSession;
    try {
      savedSession = JSON.parse(window.sessionStorage.getItem(key) || 'null');
    } catch (error) {
      this.removeSession(key);
      return null;
    }

    if (!savedSession || typeof savedSession !== 'object') {
      return null;
    }

    return savedSession;
  }

  async action(action, details = {}) {
    if (!this.hostGame) {
      return null;
    }

    const state = await this.games.act(this.hostGame.pin, {
      token: this.hostGame.token,
      action,
      ...details
    });
    this.hostGame.state = state;
    this.onHostState(state, action);
    return state;
  }

  async buzz() {
    if (!this.playerGame) {
      return null;
    }

    const state = await this.games.act(this.playerGame.pin, {
      action: 'buzz',
      playerId: this.playerGame.playerId
    });
    this.playerGame.state = state;
    this.playerGame.lastUpdate = state.updatedAt;
    return state;
  }

  async endHostGame() {
    if (!this.hostGame) {
      return;
    }

    this.cancelSessionRestore();
    try {
      await this.games.end(this.hostGame.pin, this.hostGame.token);
    } catch (error) {
      if (error.status !== 404) {
        throw error;
      }
    }

    if (this.hostGame) {
      this.hostGame = null;
      this.clearHostSession();
      this.stopPolling();
    }
  }

  leavePlayerGame() {
    const playerGame = this.playerGame;
    this.cancelSessionRestore();
    this.playerGame = null;
    this.stopPolling();
    this.clearPlayerSession();

    if (playerGame) {
      return this.games.leave(playerGame.pin, playerGame.playerId).catch(() => null);
    }

    return Promise.resolve(null);
  }

  savePlayerSession() {
    if (!this.playerGame) {
      return;
    }

    const playerSession = {
      pin: this.playerGame.pin,
      playerId: this.playerGame.playerId
    };
    try {
      window.sessionStorage.setItem(this.playerSessionKey, JSON.stringify(playerSession));
    } catch (error) {
      return;
    }
  }

  clearPlayerSession() {
    this.removeSession(this.playerSessionKey);
  }

  saveHostSession() {
    if (!this.hostGame) {
      return;
    }

    const hostSession = {
      pin: this.hostGame.pin,
      token: this.hostGame.token
    };
    try {
      window.sessionStorage.setItem(this.hostSessionKey, JSON.stringify(hostSession));
    } catch (error) {
      return;
    }
  }

  clearHostSession() {
    this.removeSession(this.hostSessionKey);
  }

  removeSession(key) {
    try {
      window.sessionStorage.removeItem(key);
    } catch (error) {
      return;
    }
  }

  startPolling() {
    this.stopPolling();
    this.pollTimer = window.setInterval(() => this.poll(), 1200);
  }

  stopPolling() {
    window.clearInterval(this.pollTimer);
    this.pollTimer = null;
  }

  async poll() {
    const pin = this.hostGame?.pin || this.playerGame?.pin;
    if (!pin) {
      return;
    }

    try {
      const state = await this.games.getState(pin, this.hostGame?.token);
      if (this.hostGame && state.updatedAt !== this.hostGame.state.updatedAt) {
        this.hostGame.state = state;
        this.onHostState(state, 'poll');
        return;
      }

      if (this.playerGame && state.updatedAt !== this.playerGame.lastUpdate) {
        this.playerGame.state = state;
        this.playerGame.lastUpdate = state.updatedAt;
        this.onPlayerState(state);
      }
    } catch (error) {
      if (this.playerGame && error.status === 404) {
        this.leavePlayerGame();
        this.onUnavailable(error);
      }
    }
  }
}

export { GameSessionController };