import { GamePin } from '../services/GamePin.js';
import { LiveUpdates } from '../services/LiveUpdates.js';
import { ServerClock } from '../services/ServerClock.js';

const BUZZ_ATTEMPTS = 4;
const BUZZ_TIMEOUT = 4000;

class GameSessionController {
  constructor(gameService, callbacks = {}) {
    this.games = gameService;
    this.hostGame = null;
    this.playerGame = null;
    this.updates = null;
    this.clock = null;
    this.liveRound = null;
    this.restoreTimer = null;
    this.hostSessionKey = 'jeopardy.hostSession';
    this.playerSessionKey = 'jeopardy.playerSession';
    this.onHostState = callbacks.onHostState || (() => {});
    this.onPlayerState = callbacks.onPlayerState || (() => {});
    this.onUnavailable = callbacks.onUnavailable || (() => {});
    this.onConnection = callbacks.onConnection || (() => {});
  }

  async hostBoards(boards, settings) {
    if (this.hostGame || this.playerGame) {
      throw new Error('End or leave the current game before hosting another.');
    }

    const result = await this.games.host(boards, settings);
    this.cancelSessionRestore();
    this.hostGame = {
      pin: result.pin,
      token: result.token,
      state: result.state,
      boardUpdatedAt: result.state.updatedAt
    };
    this.clearPlayerSession();
    this.saveHostSession();
    this.startUpdates();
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
      playerKey: result.playerKey,
      name,
      state: result.state,
      boardUpdatedAt: result.state.updatedAt
    };
    this.clearHostSession();
    this.savePlayerSession();
    this.startUpdates();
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
    if (savedPlayer?.pin && savedPlayer?.playerId && savedPlayer?.playerKey) {
      if (routePin && GamePin.normalize(savedPlayer.pin) !== routePin) {
        await this.games.leave(savedPlayer.pin, savedPlayer.playerKey).catch(() => null);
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
      const state = await this.games.getState(pin, { hostToken: savedSession.token });
      this.hostGame = {
        pin,
        token: savedSession.token,
        state,
        boardUpdatedAt: state.updatedAt
      };
      this.clearPlayerSession();
      this.saveHostSession();
      this.startUpdates();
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
      const state = await this.games.getState(pin, { playerKey: savedSession.playerKey });
      const player = this.findPerson(state, savedSession.playerId);
      if (!player) {
        this.clearPlayerSession();
        return null;
      }

      this.playerGame = {
        pin,
        playerId: player.id,
        playerKey: savedSession.playerKey,
        name: player.name,
        state,
        boardUpdatedAt: state.updatedAt
      };
      this.clearHostSession();
      this.savePlayerSession();
      this.startUpdates();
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
    if (!this.hostGame) {
      return null;
    }
    this.mergeState(this.hostGame, state);
    this.onHostState(this.hostGame.state, action);
    return this.hostGame.state;
  }

  // Milliseconds until the scheduled opening, so every device lights its button together.
  untilBuzzersOpen(state) {
    if (!this.clock?.isReady || !Number.isFinite(state.buzzersOpenAt)) {
      return 0;
    }
    return Math.min(3000, Math.max(0, this.clock.toLocal(state.buzzersOpenAt) - performance.now()));
  }

  // Remember when this device lit its button. Reaction time is measured from here.
  markBuzzerLive(round) {
    if (this.liveRound?.round !== round) {
      this.liveRound = { round, at: performance.now() };
      return true;
    }
    return false;
  }

  async buzz(pressedAt = performance.now()) {
    const game = this.playerGame;
    if (!game) {
      return null;
    }

    const press = { action: 'buzz' };
    if (this.liveRound) {
      press.round = this.liveRound.round;
      press.reaction = Math.max(0, pressedAt - this.liveRound.at);
    }

    // Retrying is safe: the server counts one buzz per player and the reaction time stays the same.
    for (let attempt = 1; ; attempt += 1) {
      const timeout = new AbortController();
      const timer = window.setTimeout(() => timeout.abort(), BUZZ_TIMEOUT);
      try {
        const state = await this.games.act(game.pin, press, { playerKey: game.playerKey, signal: timeout.signal });
        this.mergeState(game, state);
        return game.state;
      } catch (error) {
        if (error.status || attempt === BUZZ_ATTEMPTS || this.playerGame !== game) {
          throw error;
        }
        await new Promise(resolve => window.setTimeout(resolve, 150 * attempt));
      } finally {
        window.clearTimeout(timer);
      }
    }
  }

  async wager(amount) {
    const game = this.playerGame;
    this.mergeState(game, await this.games.act(game.pin, {
      action: 'wager',
      wager: amount
    }, { playerKey: game.playerKey }));
    return game.state;
  }

  findPerson(state, personId) {
    return [...(state.players || []), ...(state.spectators || [])].find(person => person.id === personId);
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
      this.stopUpdates();
    }
  }

  leavePlayerGame() {
    const playerGame = this.playerGame;
    this.cancelSessionRestore();
    this.playerGame = null;
    this.stopUpdates();
    this.clearPlayerSession();

    if (playerGame) {
      return this.games.leave(playerGame.pin, playerGame.playerKey).catch(() => null);
    }

    return Promise.resolve(null);
  }

  savePlayerSession() {
    if (!this.playerGame) {
      return;
    }

    const playerSession = {
      pin: this.playerGame.pin,
      playerId: this.playerGame.playerId,
      playerKey: this.playerGame.playerKey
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

  startUpdates() {
    this.stopUpdates();
    const { hostGame, playerGame } = this;
    const game = hostGame || playerGame;
    if (playerGame) {
      this.clock = new ServerClock((roundTrip, signal) => {
        return this.games.clock(game.pin, game.playerKey, roundTrip, signal);
      });
      this.clock.start();
    }

    this.updates = new LiveUpdates({
      openStream: signal => this.games.openStream(game.pin, {
        hostToken: hostGame?.token,
        playerKey: playerGame?.playerKey,
        signal
      }),
      fetchState: () => this.games.getState(game.pin, {
        hostToken: hostGame?.token,
        playerKey: playerGame?.playerKey,
        known: game.state
      }),
      onState: state => this.receiveState(game, state),
      onEnded: error => this.handleEnded(game, error),
      onConnection: isOnline => this.onConnection(isOnline),
      onWake: () => this.clock?.restart()
    });
    this.updates.start();
  }

  stopUpdates() {
    this.updates?.stop();
    this.clock?.stop();
    this.updates = null;
    this.clock = null;
    this.liveRound = null;
  }

  receiveState(game, state) {
    if (game !== this.hostGame && game !== this.playerGame) {
      return;
    }
    if (!this.mergeState(game, state)) {
      return;
    }

    if (game === this.hostGame) {
      this.onHostState(game.state, 'update');
    } else if (!this.findPerson(game.state, game.playerId)) {
      this.handleEnded(game, new Error('Removed'), 'removed');
    } else {
      this.onPlayerState(game.state);
    }
  }

  // Updates can arrive out of order. Keep the newest state and the newest board.
  mergeState(game, state) {
    const isNewer = state.updatedAt > game.state.updatedAt;
    const hasNewBoard = Boolean(state.board) && state.updatedAt > game.boardUpdatedAt;
    if (!isNewer && !hasNewBoard) {
      return false;
    }

    const board = hasNewBoard ? state.board : game.state.board;
    const boardVersion = hasNewBoard ? state.boardVersion : game.state.boardVersion;
    game.state = { ...(isNewer ? state : game.state), board, boardVersion };
    if (hasNewBoard) {
      game.boardUpdatedAt = state.updatedAt;
    }
    return true;
  }

  handleEnded(game, error, reason = 'player') {
    if (game === this.hostGame) {
      this.hostGame = null;
      this.clearHostSession();
      this.stopUpdates();
      this.onUnavailable(error, 'host');
    } else if (game === this.playerGame) {
      this.leavePlayerGame();
      this.onUnavailable(error, reason);
    }
  }
}

export { GameSessionController };