class ApiClient {
  async request(path, options = {}) {
    const response = await fetch(path, {
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {})
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body)
    });

    const data = await response.json();
    if (!response.ok) {
      const error = new Error(data.error || 'The server could not complete that request.');
      error.status = response.status;
      throw error;
    }

    return data;
  }

  post(path, body) {
    return this.request(path, { method: 'POST', body });
  }

  remove(path, body) {
    return this.request(path, { method: 'DELETE', body });
  }
}

export { ApiClient };