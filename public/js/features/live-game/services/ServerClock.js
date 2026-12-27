const QUICK_SAMPLES = 6;
const QUICK_DELAY = 200;
const STEADY_DELAY = 8000;
const KEPT_SAMPLES = 12;

// Estimate the server clock from short round trips, using the fastest one as the most accurate.
class ServerClock {
  constructor(ping) {
    this.ping = ping;
    this.samples = [];
    this.timer = null;
    this.request = null;
    this.taken = 0;
  }

  get isReady() {
    return this.samples.length > 0;
  }

  start() {
    this.taken = 0;
    this.sample();
  }

  stop() {
    window.clearTimeout(this.timer);
    this.request?.abort();
    this.request = null;
  }

  // Some devices pause their clock while asleep, so measure again from scratch.
  restart() {
    this.stop();
    this.samples = [];
    this.start();
  }

  async sample() {
    const request = new AbortController();
    this.request = request;
    const timeout = window.setTimeout(() => request.abort(), 5000);
    const sentAt = performance.now();
    try {
      const { now } = await this.ping(this.typicalRoundTrip(), request.signal);
      const receivedAt = performance.now();
      if (this.request === request && Number.isFinite(now)) {
        this.samples.push({
          roundTrip: receivedAt - sentAt,
          offset: now - (sentAt + receivedAt) / 2
        });
        this.samples = this.samples.slice(-KEPT_SAMPLES);
      }
    } catch (error) {
      // The next sample tries again.
    } finally {
      window.clearTimeout(timeout);
    }

    if (this.request !== request) return;
    this.taken += 1;
    this.timer = window.setTimeout(() => this.sample(), this.taken < QUICK_SAMPLES ? QUICK_DELAY : STEADY_DELAY);
  }

  typicalRoundTrip() {
    if (!this.samples.length) return null;
    const times = this.samples.map(sample => sample.roundTrip).sort((left, right) => left - right);
    return times[Math.floor(times.length / 2)];
  }

  toLocal(serverTime) {
    const best = this.samples.reduce((left, right) => right.roundTrip < left.roundTrip ? right : left);
    return serverTime - best.offset;
  }
}

export { ServerClock };