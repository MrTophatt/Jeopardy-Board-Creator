class ApiClient {
  async request(path, options = {}) {
    const response = await this.send(path, {
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {})
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || 'The server could not complete that request.');
      error.status = response.status;
      throw error;
    }

    return data;
  }

  async send(path, options) {
    try {
      return await fetch(path, options);
    } catch (error) {
      throw new Error('Could not reach the game server. Check your connection and try again.');
    }
  }

  post(path, body, options = {}) {
    return this.request(path, { ...options, method: 'POST', body });
  }

  remove(path, body) {
    return this.request(path, { method: 'DELETE', body });
  }
}

export { ApiClient };