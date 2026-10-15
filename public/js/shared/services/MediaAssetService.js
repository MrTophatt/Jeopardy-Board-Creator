const MEDIA_SCHEME = 'jeopardy-media://';
const DATABASE_NAME = 'jeopardy-local-media';
const STORE_NAME = 'assets';
const MEDIA_DATA_URL = /data:(?:image|video|audio)\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g;

// Keep uploaded files in IndexedDB so board text stays small.
class MediaAssetService {
  constructor() {
    this.databasePromise = null;
    this.objectUrls = new Map();
  }

  async saveFile(file) {
    this.validateFile(file);

    const id = this.createId();
    const asset = {
      id,
      name: file.name,
      type: file.type,
      blob: file
    };

    await this.writeAsset(asset);
    return `${MEDIA_SCHEME}${id}`;
  }

  async getObjectUrl(id) {
    const cachedUrl = this.objectUrls.get(id);
    if (cachedUrl) {
      return cachedUrl;
    }

    const asset = await this.readAsset(id);
    if (!asset) {
      return '';
    }

    const objectUrl = URL.createObjectURL(asset.blob);
    this.objectUrls.set(id, objectUrl);
    return objectUrl;
  }

  async inlineBoardMedia(board, options = {}) {
    const copy = JSON.parse(JSON.stringify(board));
    const dataUrls = new Map();
    let totalMediaBytes = 0;

    for (const category of copy.categories || []) {
      for (const clue of category.clues || []) {
        for (const field of ['clue', 'answer', 'mediaUrl']) {
          if (typeof clue[field] !== 'string') {
            continue;
          }

          const matches = [...clue[field].matchAll(/jeopardy-media:\/\/([a-zA-Z0-9_-]+)/g)];
          for (const match of matches) {
            const assetId = match[1];
            if (!dataUrls.has(assetId)) {
              const asset = await this.readAsset(assetId);
              if (!asset) {
                throw new Error('An uploaded media file is missing from this browser.');
              }
              totalMediaBytes += asset.blob.size;
              if (totalMediaBytes > (options.maxBytes || Number.POSITIVE_INFINITY)) {
                throw new Error('Use less than 32 MB of uploaded media to host this board.');
              }
              dataUrls.set(assetId, await this.blobToDataUrl(asset.blob));
            }

            clue[field] = clue[field].replaceAll(match[0], dataUrls.get(assetId));
          }
        }
      }
    }

    if (options.maxBytes && JSON.stringify(copy).length > 45 * 1024 * 1024) {
      throw new Error('The combined media is too large to host in a live game.');
    }

    return copy;
  }

  async storeEmbeddedMedia(board) {
    const copy = JSON.parse(JSON.stringify(board));
    const assetUrls = new Map();

    for (const category of copy.categories || []) {
      for (const clue of category.clues || []) {
        for (const field of ['clue', 'answer', 'mediaUrl']) {
          if (typeof clue[field] !== 'string') {
            continue;
          }

          const matches = [...clue[field].matchAll(MEDIA_DATA_URL)];
          for (const match of matches) {
            const dataUrl = match[0];
            if (!assetUrls.has(dataUrl)) {
              const response = await fetch(dataUrl);
              const blob = await response.blob();
              const fileName = `imported-media.${blob.type.split('/')[1] || 'bin'}`;
              assetUrls.set(dataUrl, await this.saveFile(new File([blob], fileName, { type: blob.type })));
            }

            clue[field] = clue[field].replaceAll(dataUrl, assetUrls.get(dataUrl));
          }
        }
      }
    }

    return copy;
  }

  validateFile(file) {
    const mediaType = String(file.type || '');
    const supportedType = mediaType.startsWith('image/')
      ? ['image/png', 'image/jpeg', 'image/gif', 'image/webp'].includes(mediaType)
      : mediaType.startsWith('video/') || mediaType.startsWith('audio/');

    if (!supportedType) {
      throw new Error('Choose a PNG, JPG, GIF, WebP, audio, or video file.');
    }

    if (!window.indexedDB) {
      throw new Error('This browser cannot save uploaded media locally.');
    }
  }

  openDatabase() {
    if (this.databasePromise) {
      return this.databasePromise;
    }

    this.databasePromise = new Promise((resolve, reject) => {
      const request = window.indexedDB.open(DATABASE_NAME, 1);
      request.addEventListener('upgradeneeded', () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          database.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      });
      request.addEventListener('success', () => resolve(request.result));
      request.addEventListener('error', () => reject(new Error('Could not open local media storage.')));
    });

    return this.databasePromise;
  }

  async readAsset(id) {
    const database = await this.openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readonly');
      const request = transaction.objectStore(STORE_NAME).get(id);
      request.addEventListener('success', () => resolve(request.result || null));
      request.addEventListener('error', () => reject(new Error('Could not read an uploaded media file.')));
    });
  }

  async writeAsset(asset) {
    const database = await this.openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction(STORE_NAME, 'readwrite');
      transaction.objectStore(STORE_NAME).put(asset);
      transaction.addEventListener('complete', resolve);
      transaction.addEventListener('error', () => reject(new Error('Could not save the uploaded file locally.')));
      transaction.addEventListener('abort', () => reject(new Error('Could not save the uploaded file locally.')));
    });
  }

  blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.addEventListener('load', () => resolve(reader.result));
      reader.addEventListener('error', () => reject(new Error('Could not prepare the media for sharing.')));
      reader.readAsDataURL(blob);
    });
  }

  createId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID();
    }

    return `asset-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }
}

export { MediaAssetService };