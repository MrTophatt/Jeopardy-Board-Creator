class GamePin {
  static normalize(value) {
    return String(value || '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 6);
  }

  static fromPath(pathname) {
    const match = String(pathname || '').match(/^\/([A-Z0-9]{6})\/?$/i);
    return match ? this.normalize(match[1]) : null;
  }

  static toPath(value) {
    const pin = this.normalize(value);
    return pin ? `/${pin}` : '/';
  }
}

export { GamePin };