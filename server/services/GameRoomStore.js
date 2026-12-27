const crypto = require('crypto');
const { GameRoom } = require('./GameRoom');

const HOUR = 60 * 60 * 1000;
// The privacy page states both times. Change them together.
const HOST_GONE_LIMIT = 2 * HOUR;
const IDLE_LIMIT = 12 * HOUR;
const MAX_ROOMS = 100;
const MAX_BYTES = 1024 * 1024 * 1024;

class GameRoomStore {
  constructor() {
    this.rooms = new Map();
    setInterval(() => this.removeAbandoned(), 60 * 1000).unref();
  }

  // Delete games that the host left behind, and games where nothing happens any more.
  removeAbandoned(now = Date.now()) {
    for (const [pin, room] of this.rooms) {
      if (now - room.hostLastSeen() > HOST_GONE_LIMIT || now - room.updatedAt > IDLE_LIMIT) this.remove(pin);
    }
  }

  hasSpaceFor(bytes) {
    const used = [...this.rooms.values()].reduce((total, room) => total + room.size, 0);
    return used + bytes <= MAX_BYTES;
  }

  isFull() {
    return this.rooms.size >= MAX_ROOMS;
  }

  // For the operator's `npm run games` command.
  list() {
    return [...this.rooms.values()].map(room => ({
      pin: room.pin,
      started: new Date(room.createdAt).toLocaleString('en-CA'),
      boards: room.boards.map(board => String(board.title || 'Untitled')).join(', ').slice(0, 60),
      people: room.players.length + room.spectators.length,
      megabytes: Math.ceil(room.size / 1024 / 1024)
    }));
  }

  create(boards, settings) {
    const pin = this.createPin();
    const token = crypto.randomBytes(20).toString('hex');
    const room = new GameRoom(pin, token, boards, settings);
    this.rooms.set(pin, room);
    return room;
  }

  get(pin) {
    return this.rooms.get(String(pin).toUpperCase());
  }

  remove(pin) {
    this.get(pin)?.end();
    return this.rooms.delete(String(pin).toUpperCase());
  }

  createPin() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let pin;

    do {
      pin = Array.from({ length: 6 }, () => {
        return alphabet[crypto.randomInt(alphabet.length)];
      }).join('');
    } while (this.rooms.has(pin));

    return pin;
  }
}

module.exports = { GameRoomStore };