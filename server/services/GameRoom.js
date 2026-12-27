const { randomBytes, randomUUID } = require('crypto');
const { BuzzerRound } = require('./BuzzerRound');
const { chooseDailyDoubles } = require('./DailyDoubles');
const { mergeSettings } = require('./GameSettings');

const PRESENCE_TIMEOUT = 30000;
const MAX_SPECTATORS = 100;
const KEYS_PER_PERSON = 5;

// A clock that never jumps, shared with players through the clock endpoint.
const serverNow = () => performance.timeOrigin + performance.now();

class GameRoom {
  constructor(pin, token, boards, settings) {
    this.pin = pin;
    this.token = token;
    this.settings = mergeSettings(null, settings);
    this.players = [];
    this.spectators = [];
    // Secret key -> person id. Everyone can see the ids, so only a key proves who is asking.
    this.personIdsByKey = new Map();
    // The number each browser made up for this game -> person id, and the browsers the host blocked.
    this.personIdsByBrowser = new Map();
    this.blocked = [];
    // lobby -> intro -> board, then intro again for the next board, or finished.
    this.phase = 'lobby';
    this.introStep = 0;
    this.boardIndex = 0;
    this.dailyDoubleIds = new Set();
    this.dailyDouble = null;
    this.selected = null;
    this.used = [];
    this.revealed = false;
    this.clueStarted = false;
    // Points each player has gained or lost on the open clue.
    this.awards = {};
    this.buzzers = new BuzzerRound({
      now: serverNow,
      activePlayerIds: () => this.players.filter(player => this.isActive(player.id)).map(player => player.id),
      onDecided: () => this.touch()
    });
    this.listeners = new Set();
    this.presence = new Map();
    this.boardRevision = 0;
    this.createdAt = Date.now();
    this.updatedAt = this.createdAt;
    this.hostSeen = this.createdAt;
    this.hostStreams = 0;
    this.mediaById = new Map();
    this.mediaIdsByDataUrl = new Map();
    this.boards = boards.map(board => this.registerBoard(board));
    this.measure();
  }

  get board() {
    return this.boards[this.boardIndex];
  }

  // Returns { person, key } for a player or spectator, or { error } when nobody else can join.
  join(name, browserId = null) {
    if (browserId && this.blocked.some(entry => entry.browserIds.includes(browserId))) {
      return { error: 'The host has blocked you from this game.' };
    }

    const wanted = name.toLowerCase();
    const existing = [...this.players, ...this.spectators].find(person => person.name.toLowerCase() === wanted);
    if (existing) {
      // Rejoining after closing the page is fine; sharing a name with someone who is here is not.
      return this.isActive(existing.id)
        ? { error: 'Someone in this game is already using that name. Try a different one. If that was you, wait a few seconds and try again.' }
        : this.admit(existing, browserId);
    }

    const isLate = this.phase !== 'lobby';
    const mustWatch = this.isFull() || (isLate && this.settings.allowSpectators && this.settings.lateJoin === 'watch');
    if (mustWatch && !this.settings.allowSpectators) {
      return { error: 'This game is full.' };
    }
    if (mustWatch && this.spectators.length >= MAX_SPECTATORS) {
      return { error: 'This game is full.' };
    }

    const person = { id: randomUUID(), name: name.slice(0, 24), score: 0, joinedAt: Date.now() };
    (mustWatch ? this.spectators : this.players).push(person);
    this.touch();
    return this.admit(person, browserId);
  }

  admit(person, browserId) {
    if (browserId) this.personIdsByBrowser.set(browserId, person.id);
    return { person, key: this.createKey(person.id) };
  }

  browsersOf(personId) {
    return [...this.personIdsByBrowser].filter(([, id]) => id === personId).map(([browserId]) => browserId);
  }

  // Remove someone and keep their browser out until the host allows it again.
  block(personId) {
    const person = [...this.players, ...this.spectators].find(item => item.id === personId);
    if (!person) return false;
    this.blocked.push({ id: person.id, name: person.name, browserIds: this.browsersOf(personId) });
    return this.removePerson(personId);
  }

  unblock(personId) {
    const index = this.blocked.findIndex(entry => entry.id === personId);
    if (index === -1) return false;
    this.blocked.splice(index, 1);
    this.touch();
    return true;
  }

  // Someone who rejoins on another device gets a new key. The oldest ones stop working.
  createKey(personId) {
    const keys = [...this.personIdsByKey].filter(([, id]) => id === personId).map(([key]) => key);
    keys.slice(0, Math.max(0, keys.length + 1 - KEYS_PER_PERSON)).forEach(key => this.personIdsByKey.delete(key));

    const key = randomBytes(20).toString('hex');
    this.personIdsByKey.set(key, personId);
    return key;
  }

  personIdFor(key) {
    return this.personIdsByKey.get(key) || null;
  }

  isFull() {
    return this.players.length >= this.settings.playerLimit;
  }

  isSpectator(personId) {
    return this.spectators.some(person => person.id === personId);
  }

  // Used when someone leaves and when the host removes them.
  removePerson(personId) {
    const list = [this.players, this.spectators].find(people => people.some(person => person.id === personId));
    if (!list) {
      return false;
    }

    list.splice(list.findIndex(person => person.id === personId), 1);
    this.forgetTurn(personId);
    this.presence.delete(personId);
    this.browsersOf(personId).forEach(browserId => this.personIdsByBrowser.delete(browserId));
    for (const [key, id] of this.personIdsByKey) {
      if (id === personId) this.personIdsByKey.delete(key);
    }
    this.touch();
    return true;
  }

  forgetTurn(personId) {
    this.buzzers.removePlayer(personId);
    if (this.dailyDouble?.playerId === personId) {
      Object.assign(this.dailyDouble, { playerId: null, wager: null });
    }
  }

  // Returns an error message, or null when the person was moved.
  setRole(personId, role) {
    const toWatch = role === 'spectator';
    const from = toWatch ? this.players : this.spectators;
    const index = from.findIndex(person => person.id === personId);
    if (index === -1) return 'That person is no longer in this game.';
    if (!toWatch && this.isFull()) return 'The game is full. Raise the player limit or make someone a spectator first.';

    const [person] = from.splice(index, 1);
    (toWatch ? this.spectators : this.players).push(person);
    if (toWatch) this.forgetTurn(personId);
    this.touch();
    return null;
  }

  updateSettings(changes) {
    this.settings = mergeSettings(this.settings, changes);
    this.touch();
  }

  updateBoard(board) {
    this.boards[this.boardIndex] = this.registerBoard(board);
    this.measure();
    this.boardRevision += 1;
    this.touch();
  }

  start() {
    if (this.phase === 'lobby') this.openBoard(0);
  }

  nextBoard() {
    if (this.phase === 'lobby' || this.boardIndex >= this.boards.length - 1) return false;
    this.openBoard(this.boardIndex + 1);
    return true;
  }

  openBoard(index) {
    this.boardIndex = index;
    this.used = [];
    this.closeClue();
    this.dailyDoubleIds = chooseDailyDoubles(this.board, this.settings);
    this.introStep = 0;
    this.phase = this.settings.showIntro ? 'intro' : 'board';
    this.touch();
  }

  // Step 0 is the title, then one step per category, then the board itself.
  setIntroStep(step) {
    if (this.phase !== 'intro' || !Number.isInteger(step)) return;
    if (step > this.board.categories.length) {
      this.phase = 'board';
    } else {
      this.introStep = Math.max(0, step);
    }
    this.touch();
  }

  setFinished(isFinished) {
    if (this.phase !== 'board' && this.phase !== 'finished') return;
    this.closeClue();
    this.phase = isFinished ? 'finished' : 'board';
    this.touch();
  }

  closeClue() {
    this.selected = null;
    this.revealed = false;
    this.clueStarted = false;
    this.dailyDouble = null;
    this.awards = {};
    this.buzzers.clear();
  }

  // The highest wager is the player's score, or the top value on the board when that is more.
  wagerLimit(playerId) {
    const score = this.players.find(player => player.id === playerId)?.score || 0;
    const values = this.board.points.map(Number).filter(Number.isFinite).map(Math.floor);
    return Math.max(1, score, ...values);
  }

  chooseWagerPlayer(playerId) {
    if (!this.dailyDouble || this.dailyDouble.ready || !this.players.some(player => player.id === playerId)) return false;
    this.dailyDouble.playerId = playerId;
    this.dailyDouble.wager = null;
    this.clueStarted = true;
    this.touch();
    return true;
  }

  setWager(wager) {
    const turn = this.dailyDouble;
    if (!turn || turn.ready || !turn.playerId) return 'Choose a player first.';
    const limit = this.wagerLimit(turn.playerId);
    if (!Number.isSafeInteger(wager) || wager < 1 || wager > limit) {
      return `Enter a whole number from 1 to ${limit}.`;
    }
    turn.wager = wager;
    this.touch();
    return null;
  }

  showDailyDoubleClue() {
    if (!this.dailyDouble?.playerId || this.dailyDouble.wager === null) return false;
    this.dailyDouble.ready = true;
    this.touch();
    return true;
  }

  // Play the tile as an ordinary clue, for example when nobody can take the wager.
  skipDailyDouble() {
    this.dailyDouble = null;
    this.touch();
  }

  selectClue(clueId) {
    if (clueId && this.phase !== 'board') return;
    this.closeClue();
    this.selected = clueId || null;
    if (this.selected && this.dailyDoubleIds.has(this.selected)) {
      this.dailyDouble = { playerId: null, wager: null, ready: false };
    }
    this.touch();
  }

  // During the wager nobody but the host may receive the question.
  get isClueOpen() {
    return Boolean(this.selected) && (!this.dailyDouble || this.dailyDouble.ready);
  }

  revealAnswer(isRevealed) {
    if (!this.isClueOpen) return;
    this.revealed = Boolean(isRevealed);
    if (this.revealed) {
      this.clueStarted = true;
      this.buzzers.close();
      this.buzzers.decide();
    }
    this.touch();
  }

  buzz(playerId, press) {
    const player = this.players.find(item => item.id === playerId);
    if (!player) {
      return { error: 'Join this game before buzzing in.' };
    }

    if (!this.selected) {
      return { error: 'Wait for the host to open a clue.' };
    }

    if (this.revealed) {
      return { error: 'Buzzing is closed while the response is shown.' };
    }

    const alreadyBuzzed = this.buzzers.has(playerId);
    const error = this.buzzers.add(playerId, press);
    if (error) {
      return { error };
    }

    if (!alreadyBuzzed) {
      this.touch();
    }
    return { state: this.toPublicState('player', false) };
  }

  finishClue() {
    if (this.selected && !this.used.includes(this.selected)) {
      this.used.push(this.selected);
    }

    this.closeClue();
    this.touch();
  }

  get clueValue() {
    if (this.dailyDouble) return this.dailyDouble.wager;
    const row = Number(this.selected?.slice(this.selected.lastIndexOf(':') + 1));
    return Math.abs(Number(this.board.points[row]));
  }

  // A clue can be won or lost once per player. Adding after taking undoes the loss first.
  // Returns an error message, or null when the score changed.
  awardPoints(playerId, delta) {
    const player = this.players.find(item => item.id === playerId);
    const nextScore = player ? player.score + delta : NaN;

    if (!this.isClueOpen || !player || !Number.isSafeInteger(delta) || !Number.isSafeInteger(nextScore) || Math.abs(delta) !== this.clueValue) {
      return 'Choose an open clue and a valid whole-number score adjustment.';
    }

    const total = (this.awards[playerId] || 0) + delta;
    if (Math.abs(total) > this.clueValue) {
      return `${player.name} has already ${delta > 0 ? 'been given' : 'lost'} the points for this clue.`;
    }

    this.awards[playerId] = total;
    player.score = nextScore;
    this.clueStarted = true;
    this.touch();
    return null;
  }

  adjustPlayerScore(playerId, delta) {
    const player = this.players.find(item => item.id === playerId);
    const nextScore = player ? player.score + delta : NaN;

    if (!player || !Number.isSafeInteger(delta) || !Number.isSafeInteger(nextScore)) {
      return false;
    }

    player.score = nextScore;
    this.touch();
    return true;
  }

  resetBuzz() {
    this.buzzers.resetOrder();
    this.touch();
  }

  resetBoard() {
    this.used = [];
    this.touch();
  }

  resetPoints() {
    this.players.forEach(player => {
      player.score = 0;
    });
    this.awards = {};
    this.touch();
  }

  setBuzzersEnabled(enabled) {
    if (enabled && !this.revealed && this.selected && !this.dailyDouble) {
      this.clueStarted = true;
      this.buzzers.open();
    } else {
      this.buzzers.close();
    }
    this.touch();
  }

  // Drop files that no board uses any more, then add up what this game keeps in memory.
  measure() {
    const text = JSON.stringify(this.boards);
    this.size = text.length;
    for (const [mediaId, asset] of this.mediaById) {
      if (text.includes(mediaId)) this.size += asset.buffer.length;
      else this.mediaById.delete(mediaId);
    }
  }

  getMedia(mediaId) {
    return this.mediaById.get(mediaId) || null;
  }

  registerBoard(board) {
    const dataUrlPattern = /data:(image|video|audio)\/([a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)/g;

    for (const category of board.categories || []) {
      for (const clue of category.clues || []) {
        for (const field of ['clue', 'answer', 'mediaUrl']) {
          const source = clue[field];
          if (typeof source !== 'string') {
            continue;
          }

          for (const match of source.matchAll(dataUrlPattern)) {
            const dataUrl = match[0];
            if (this.mediaIdsByDataUrl.has(dataUrl)) {
              continue;
            }

            const contentType = `${match[1]}/${match[2]}`;
            const safeType = /^(?:image\/(?:png|jpeg|gif|webp)|video\/[a-zA-Z0-9.+-]+|audio\/[a-zA-Z0-9.+-]+)$/.test(contentType);
            if (!safeType) {
              continue;
            }

            const mediaId = randomUUID();
            this.mediaIdsByDataUrl.set(dataUrl, mediaId);
            this.mediaById.set(mediaId, {
              contentType,
              buffer: Buffer.from(match[3], 'base64')
            });
          }
        }
      }
    }

    const publicBoard = this.createPublicBoard(board);
    this.mediaIdsByDataUrl.clear();
    return publicBoard;
  }

  createPublicBoard(board) {
    return {
      ...board,
      categories: board.categories.map(category => ({
        ...category,
        clues: category.clues.map(clue => ({
          ...clue,
          clue: this.replaceInlineMedia(clue.clue),
          answer: this.replaceInlineMedia(clue.answer),
          mediaUrl: this.replaceInlineMedia(clue.mediaUrl)
        }))
      }))
    };
  }

  replaceInlineMedia(source) {
    if (typeof source !== 'string') {
      return source;
    }

    const dataUrlPattern = /data:(?:image|video|audio)\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g;
    return source.replace(dataUrlPattern, dataUrl => {
      const mediaId = this.mediaIdsByDataUrl.get(dataUrl);
      return mediaId ? `/api/game/${this.pin}/media/${mediaId}` : '';
    });
  }

  viewerFor(personId) {
    return this.isSpectator(personId) ? 'spectator' : 'player';
  }

  // Changes whenever the board content sent to this kind of viewer changes.
  boardVersion(viewer) {
    const base = `${viewer}:${this.boardRevision}:${this.boardIndex}`;
    if (viewer === 'host') return base;
    if (this.phase === 'lobby' || this.phase === 'intro') return `${base}:hidden`;
    const clue = `${this.isClueOpen ? this.selected : ''}:${this.revealed}`;
    return viewer === 'spectator' ? `${base}:${clue}:${this.used.join()}` : `${base}:${clue}`;
  }

  // Players only receive the clue that is open, so nothing can be looked up early.
  boardFor(viewer) {
    if (viewer === 'host') return this.board;
    if (this.phase === 'lobby' || this.phase === 'intro') {
      return { title: '', points: [], categories: [] };
    }

    return {
      ...this.board,
      categories: this.board.categories.map(category => ({
        ...category,
        clues: category.clues.map((clue, row) => {
          const id = `${category.id}:${row}`;
          const isCurrent = this.selected === id;
          const isPast = viewer === 'spectator' && !isCurrent && this.used.includes(id);
          const showClue = isPast || (isCurrent && this.isClueOpen);
          const showAnswer = isPast || (isCurrent && this.revealed);
          return {
            clue: showClue ? clue.clue : '',
            answer: showAnswer ? clue.answer : '',
            mediaType: showClue ? clue.mediaType : 'none',
            mediaUrl: showClue ? clue.mediaUrl : ''
          };
        })
      }))
    };
  }

  introFor() {
    if (this.phase !== 'intro') return null;
    const { title, categories } = this.board;
    return {
      step: this.introStep,
      total: categories.length,
      title: title || 'Jeopardy',
      category: this.introStep ? categories[this.introStep - 1]?.name || `Category ${this.introStep}` : null
    };
  }

  toPublicState(viewer = 'player', includeBoard = true) {
    return {
      ...(includeBoard ? { board: this.boardFor(viewer) } : {}),
      ...(viewer === 'host' ? { blocked: this.blocked.map(({ id, name }) => ({ id, name })) } : {}),
      boardVersion: this.boardVersion(viewer),
      phase: this.phase,
      intro: this.introFor(),
      boardNumber: this.boardIndex + 1,
      boardCount: this.boards.length,
      settings: this.settings,
      players: this.players,
      spectators: this.spectators.map(({ id, name }) => ({ id, name })),
      selected: this.selected,
      dailyDouble: this.dailyDouble && {
        ...this.dailyDouble,
        limit: this.dailyDouble.playerId ? this.wagerLimit(this.dailyDouble.playerId) : null
      },
      used: this.used,
      revealed: this.revealed,
      clueStarted: this.clueStarted,
      awards: this.awards,
      buzzedBy: this.buzzers.order[0] || null,
      buzzOrder: this.buzzers.order,
      buzzPending: this.buzzers.pending.map(entry => entry.playerId),
      buzzersEnabled: this.buzzers.enabled,
      buzzRound: this.buzzers.id,
      buzzersOpenAt: this.buzzers.opensAt,
      updatedAt: this.updatedAt
    };
  }

  touch() {
    this.updatedAt = Math.max(Date.now(), this.updatedAt + 1);
    this.listeners.forEach(listener => listener());
  }

  // Push every change to a connected host or player until the returned function is called.
  subscribe(listener, playerId = null) {
    this.listeners.add(listener);
    if (playerId) {
      const seen = this.presence.get(playerId) || { streams: 0 };
      this.presence.set(playerId, { streams: seen.streams + 1, lastSeen: Date.now() });
    }

    return () => {
      if (!this.listeners.delete(listener)) return;
      const seen = this.presence.get(playerId);
      if (seen) seen.streams -= 1;
    };
  }

  recordPing(playerId, roundTrip) {
    const seen = this.presence.get(playerId);
    if (seen) seen.lastSeen = Date.now();
    if (!this.players.some(player => player.id === playerId)) return;
    this.buzzers.setLatency(playerId, roundTrip);
  }

  hostConnected() {
    this.hostStreams += 1;
    return () => {
      this.hostStreams -= 1;
      this.hostSeen = Date.now();
    };
  }

  hostLastSeen() {
    return this.hostStreams > 0 ? Date.now() : this.hostSeen;
  }

  isActive(playerId) {
    const seen = this.presence.get(playerId);
    return Boolean(seen && seen.streams > 0 && Date.now() - seen.lastSeen < PRESENCE_TIMEOUT);
  }

  end() {
    this.ended = true;
    this.buzzers.clear();
    [...this.listeners].forEach(listener => listener());
  }
}

module.exports = { GameRoom, serverNow };