const { randomUUID } = require('crypto');

class GameRoom {
  constructor(pin, token, board) {
    this.pin = pin;
    this.token = token;
    this.board = board;
    this.players = [];
    this.selected = null;
    this.used = [];
    this.revealed = false;
    this.buzzOrder = [];
    this.buzzersEnabled = false;
    this.updatedAt = Date.now();
    this.mediaById = new Map();
    this.mediaIdsByDataUrl = new Map();
    this.registerBoardMedia(board);
  }

  addPlayer(name) {
    const existing = this.players.find(player => player.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      return existing;
    }

    const player = {
      id: randomUUID(),
      name: name.slice(0, 24),
      score: 0,
      joinedAt: Date.now()
    };

    this.players.push(player);
    this.touch();
    return player;
  }

  removePlayer(playerId) {
    const playerIndex = this.players.findIndex(player => player.id === playerId);
    if (playerIndex === -1) {
      return false;
    }

    this.players.splice(playerIndex, 1);
    this.buzzOrder = this.buzzOrder.filter(id => id !== playerId);
    this.touch();
    return true;
  }

  updateBoard(board) {
    this.board = board;
    this.mediaById.clear();
    this.mediaIdsByDataUrl.clear();
    this.registerBoardMedia(board);
    this.touch();
  }

  selectClue(clueId) {
    this.selected = clueId || null;
    this.revealed = false;
    this.buzzOrder = [];
    this.buzzersEnabled = false;
    this.touch();
  }

  revealAnswer(isRevealed) {
    this.revealed = Boolean(isRevealed);
    if (this.revealed) {
      this.buzzersEnabled = false;
    }
    this.touch();
  }

  buzz(playerId) {
    const player = this.players.find(item => item.id === playerId);
    if (!player) {
      return { error: 'Join this game before buzzing in.' };
    }

    if (!this.selected || this.used.includes(this.selected)) {
      return { error: 'Wait for the host to open a clue.' };
    }

    if (this.revealed) {
      return { error: 'Buzzing is closed while the response is shown.' };
    }

    if (!this.buzzersEnabled) {
      return { error: 'The host has paused the buzzers.' };
    }

    if (!this.buzzOrder.includes(playerId)) {
      this.buzzOrder.push(playerId);
      this.touch();
    }

    return { state: this.toPublicState() };
  }

  finishClue() {
    if (this.selected && !this.used.includes(this.selected)) {
      this.used.push(this.selected);
    }

    this.selected = null;
    this.revealed = false;
    this.buzzOrder = [];
    this.buzzersEnabled = false;
    this.touch();
  }

  awardPoints(playerId, delta) {
    const player = this.players.find(item => item.id === playerId);
    const nextScore = player ? player.score + delta : NaN;

    if (!this.selected || !player || !Number.isSafeInteger(delta) || !Number.isSafeInteger(nextScore)) {
      return false;
    }

    player.score = nextScore;
    this.touch();
    return true;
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
    this.buzzOrder = [];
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
    this.touch();
  }

  setBuzzersEnabled(enabled) {
    this.buzzersEnabled = Boolean(enabled) && !this.revealed;
    this.touch();
  }

  getMedia(mediaId) {
    return this.mediaById.get(mediaId) || null;
  }

  registerBoardMedia(board) {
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

    this.publicBoard = this.createPublicBoard(board);
    this.board = this.publicBoard;
    this.mediaIdsByDataUrl.clear();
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

  toPublicState(includeAnswers = false) {
    const publicBoard = this.publicBoard && {
      ...this.publicBoard,
      categories: this.publicBoard.categories.map(category => ({
        ...category,
        clues: category.clues.map((clue, rowIndex) => ({
          ...clue,
          answer: includeAnswers
            || (this.revealed && this.selected === `${category.id}:${rowIndex}`)
            ? clue.answer
            : ''
        }))
      }))
    };

    return {
      board: publicBoard,
      players: this.players,
      selected: this.selected,
      used: this.used,
      revealed: this.revealed,
      buzzedBy: this.buzzOrder[0] || null,
      buzzOrder: this.buzzOrder,
      buzzersEnabled: this.buzzersEnabled,
      updatedAt: this.updatedAt
    };
  }

  touch() {
    this.updatedAt = Math.max(Date.now(), this.updatedAt + 1);
  }
}

module.exports = { GameRoom };