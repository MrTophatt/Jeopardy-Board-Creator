const POLL_DELAY = 1200;
const SILENCE_LIMIT = 40000;
const RETRY_DELAYS = [300, 1000, 2000, 4000];
const POLL_TIMEOUT = 8000;
const STALE_AFTER = 16000;
const MISSING_STREAM_DELAY = 30000;

const pause = delay => new Promise(resolve => window.setTimeout(resolve, delay));

// Receive changes over one open connection, and poll whenever that connection is down.
class LiveUpdates {
  constructor({ openStream, fetchState, onState, onEnded, onConnection, onWake }) {
    Object.assign(this, { openStream, fetchState, onState, onEnded, onConnection, onWake });
    this.active = false;
    this.streaming = false;
    this.polling = false;
    this.failedPolls = 0;
    this.request = null;
    this.lastMessage = 0;
    this.wake = () => {
      if (document.visibilityState === 'hidden') return;
      this.onWake();
      if (Date.now() - this.lastMessage > STALE_AFTER) this.request?.abort();
      this.poll();
    };
  }

  start() {
    this.active = true;
    this.pollTimer = window.setInterval(() => this.checkConnection(), POLL_DELAY);
    document.addEventListener('visibilitychange', this.wake);
    window.addEventListener('online', this.wake);
    this.run();
  }

  stop() {
    this.active = false;
    this.streaming = false;
    window.clearInterval(this.pollTimer);
    document.removeEventListener('visibilitychange', this.wake);
    window.removeEventListener('online', this.wake);
    this.request?.abort();
  }

  async run() {
    let failures = 0;
    while (this.active) {
      let delay = 0;
      this.request = new AbortController();
      try {
        const response = await this.openStream(this.request.signal);
        if (response.ok) {
          await this.read(response.body.getReader());
        } else if (response.status === 404) {
          // Polling decides whether the game is really gone.
          delay = MISSING_STREAM_DELAY;
          this.poll();
        }
      } catch (error) {
        // Reconnect below.
      }

      if (this.streaming) failures = 0;
      this.streaming = false;
      if (!this.active) return;
      await pause(delay || RETRY_DELAYS[Math.min(failures, RETRY_DELAYS.length - 1)]);
      failures += 1;
    }
  }

  async read(reader) {
    const decoder = new TextDecoder();
    let buffer = '';
    this.lastMessage = Date.now();
    while (this.active) {
      const { done, value } = await reader.read();
      if (done || !this.active) return;
      buffer += decoder.decode(value, { stream: true });
      const messages = buffer.split('\n\n');
      buffer = messages.pop();
      for (const message of messages) {
        this.receive(JSON.parse(message.replace(/^data: /, '')));
        if (!this.active) return;
      }
    }
  }

  receive(message) {
    this.streaming = true;
    this.lastMessage = Date.now();
    this.setOnline();
    if (message.type === 'state') {
      this.deliver(message.state);
    } else if (message.type === 'ended') {
      this.end(new Error('This game has ended.'));
    }
  }

  // A drawing problem must not be mistaken for a lost connection.
  deliver(state) {
    try {
      this.onState(state);
    } catch (error) {
      console.error('Could not show the latest game update.', error);
    }
  }

  checkConnection() {
    if (!this.streaming) {
      this.poll();
    } else if (Date.now() - this.lastMessage > SILENCE_LIMIT) {
      this.streaming = false;
      this.request?.abort();
    }
  }

  async poll() {
    if (this.polling || !this.active) return;
    this.polling = true;
    try {
      const state = await Promise.race([
        this.fetchState(),
        pause(POLL_TIMEOUT).then(() => { throw new Error('The game server is not responding.'); })
      ]);
      if (!this.active) return;
      this.setOnline();
      if (!state.unchanged) this.deliver(state);
    } catch (error) {
      if (!this.active) return;
      if (error.status === 404) {
        this.end(error);
      } else {
        this.failedPolls += 1;
        if (this.failedPolls === 2) this.onConnection(false);
      }
    } finally {
      this.polling = false;
    }
  }

  setOnline() {
    if (this.failedPolls >= 2) this.onConnection(true);
    this.failedPolls = 0;
  }

  end(error) {
    this.stop();
    this.onEnded(error);
  }
}

export { LiveUpdates };