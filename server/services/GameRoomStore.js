const crypto = require('crypto');
const { GameRoom } = require('./GameRoom');

class GameRoomStore {
  constructor() {
    this.rooms = new Map();
  }

  create(board) {
    const pin = this.createPin();
    const token = crypto.randomBytes(20).toString('hex');
    const room = new GameRoom(pin, token, board);
    this.rooms.set(pin, room);
    return room;
  }

  get(pin) {
    return this.rooms.get(String(pin).toUpperCase());
  }

  remove(pin) {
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