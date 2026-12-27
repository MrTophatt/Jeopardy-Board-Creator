// Rank buzzes by how quickly each player reacted, not by whose message arrived first.
//
// 1. Opening is scheduled slightly ahead, so every device can light its button at the same moment.
// 2. Each device reports its own reaction time (button lit -> button pressed).
// 3. The first buzz starts a short wait, so an earlier press on a slower connection can still arrive.
const MIN_LEAD = 300;
const MAX_LEAD = 1200;
const MIN_WAIT = 250;
const MAX_WAIT = 1500;
const DEFAULT_LATENCY = 300;
const MAX_LATENCY = 1500;
const JITTER = 200;
const MAX_CREDIT = 2000;

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

class BuzzerRound {
  constructor({ now, activePlayerIds, onDecided }) {
    this.now = now;
    this.activePlayerIds = activePlayerIds;
    this.onDecided = onDecided;
    this.latencies = new Map();
    this.id = 0;
    this.clear();
  }

  clear() {
    this.cancelWait();
    this.enabled = false;
    this.opensAt = null;
    this.closedAt = null;
    this.order = [];
    this.pending = [];
  }

  open() {
    if (this.enabled) return;
    this.enabled = true;
    this.startRound();
  }

  startRound() {
    this.id += 1;
    this.closedAt = null;
    this.opensAt = this.now() + clamp(this.slowestLatency() + JITTER, MIN_LEAD, MAX_LEAD);
  }

  close() {
    if (!this.enabled) return;
    this.enabled = false;
    this.closedAt = this.now();
  }

  resetOrder() {
    this.cancelWait();
    this.order = [];
    this.pending = [];
    this.opensAt = null;
    if (this.enabled) this.startRound();
  }

  setLatency(playerId, roundTrip) {
    if (Number.isFinite(roundTrip) && roundTrip >= 0) {
      this.latencies.set(playerId, Math.min(roundTrip, MAX_LATENCY));
    }
  }

  latencyOf(playerId) {
    return this.latencies.get(playerId) ?? DEFAULT_LATENCY;
  }

  slowestLatency(playerIds = this.activePlayerIds()) {
    return Math.max(0, ...playerIds.map(id => this.latencyOf(id)));
  }

  has(playerId) {
    return this.order.includes(playerId) || this.pending.some(entry => entry.playerId === playerId);
  }

  // Returns an error message, or null when the buzz counts.
  add(playerId, { round, reaction } = {}) {
    if (this.has(playerId)) return null;
    if (this.opensAt === null) return 'The host has paused the buzzers.';
    if (round !== undefined && round !== this.id) return 'The buzzers were reset. Try again.';

    const arrivedAt = this.now();
    const elapsed = Math.max(0, arrivedAt - this.opensAt);
    // Travel time is credited only up to what this player's connection can explain.
    const credit = Math.min(MAX_CREDIT, this.latencyOf(playerId) * 1.5 + JITTER);
    const time = Number.isFinite(reaction)
      ? clamp(reaction, Math.max(0, elapsed - credit), elapsed)
      : elapsed;

    // A press made just before the host paused still counts while it is in transit.
    if (!this.enabled && this.opensAt + time > this.closedAt) {
      return 'The host has paused the buzzers.';
    }

    this.pending.push({ playerId, time, arrivedAt });
    this.wait();
    return null;
  }

  wait() {
    const others = this.activePlayerIds().filter(id => !this.has(id));
    if (!others.length) {
      this.decide();
    } else if (!this.timer) {
      const delay = clamp(this.slowestLatency(others) + JITTER, MIN_WAIT, MAX_WAIT);
      this.timer = setTimeout(() => this.decide(), delay);
      this.timer.unref?.();
    }
  }

  decide() {
    this.cancelWait();
    if (!this.pending.length) return;
    this.pending.sort((left, right) => left.time - right.time || left.arrivedAt - right.arrivedAt);
    this.order.push(...this.pending.map(entry => entry.playerId));
    this.pending = [];
    this.onDecided();
  }

  removePlayer(playerId) {
    this.order = this.order.filter(id => id !== playerId);
    this.pending = this.pending.filter(entry => entry.playerId !== playerId);
    this.latencies.delete(playerId);
  }

  cancelWait() {
    clearTimeout(this.timer);
    this.timer = null;
  }
}

module.exports = { BuzzerRound };