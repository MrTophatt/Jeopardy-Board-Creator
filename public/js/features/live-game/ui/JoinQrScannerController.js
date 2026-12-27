let decoderScript;

function loadQrReader() {
  if (window.ZXingBrowser?.BrowserQRCodeReader) {
    return Promise.resolve(window.ZXingBrowser.BrowserQRCodeReader);
  }
  if (!decoderScript) {
    decoderScript = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = '/vendor/zxing-browser/zxing-browser.min.js';
      script.onload = () => {
        const Reader = window.ZXingBrowser?.BrowserQRCodeReader;
        if (Reader) resolve(Reader);
        else reject(new Error('QR decoder unavailable'));
      };
      script.onerror = () => reject(new Error('QR decoder unavailable'));
      document.head.append(script);
    }).catch(error => {
      decoderScript = null;
      throw error;
    });
  }
  return decoderScript;
}

class JoinQrScannerController {
  constructor(modalElement = document.querySelector('#join-modal')) {
    this.modal = modalElement;
    this.button = this.modal.querySelector('#join-scan-button');
    this.panel = this.modal.querySelector('#join-scan-panel');
    this.video = this.modal.querySelector('#join-scan-video');
    this.status = this.modal.querySelector('#join-scan-status');
    this.stopButton = this.modal.querySelector('#join-scan-stop');
    this.pinInput = this.modal.querySelector('#join-pin');
    this.nameInput = this.modal.querySelector('#join-name');
    this.session = 0;
    this.stream = null;
    this.controls = null;
    this.frame = null;
    this.active = false;
    this.supported = false;
    this.nativeSupported = false;
    this.lastDetection = 0;
    this.button.hidden = true;
    this.panel.hidden = true;
    this.video.muted = true;
    this.video.playsInline = true;

    this.button.addEventListener('click', () => this.start());
    this.stopButton.addEventListener('click', () => {
      this.stop();
      this.status.textContent = 'Camera stopped. You can enter the game PIN instead.';
      this.button.focus();
    });
    this.modal.addEventListener('show.bs.modal', () => { this.status.textContent = ''; });
    this.modal.addEventListener('shown.bs.modal', () => this.checkSupport());
    this.modal.addEventListener('hide.bs.modal', () => this.stop());
    this.modal.querySelector('#join-form').addEventListener('submit', () => this.stop());
    window.addEventListener('pagehide', () => this.stop());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.active) {
        this.stop();
        this.status.textContent = 'Camera paused. Tap Scan QR code to try again.';
      }
    });
    navigator.mediaDevices?.addEventListener?.('devicechange', () => this.checkSupport());
    this.checkSupport();
  }

  static pinFromQr(value, origin = window.location.origin) {
    if (typeof value !== 'string' || value.length > 2048) return null;
    const text = value.trim();
    if (/^[A-Z0-9]{6}$/i.test(text)) return text.toUpperCase();
    try {
      const url = new URL(text);
      if (!['https:', 'http:'].includes(url.protocol) || url.origin !== origin
        || url.username || url.password || url.search || url.hash) return null;
      const match = /^\/([A-Z0-9]{6})\/?$/i.exec(url.pathname);
      const pin = match?.[1].toUpperCase();
      return pin && pin !== 'BOARDS' ? pin : null;
    } catch {
      return null;
    }
  }

  async checkSupport() {
    const touchDevice = window.matchMedia('(any-pointer: coarse)').matches
      || (navigator.maxTouchPoints > 0 && window.matchMedia('(hover: none)').matches);
    if (!window.isSecureContext || !touchDevice
      || !navigator.mediaDevices?.getUserMedia || !navigator.mediaDevices?.enumerateDevices) {
      this.supported = false;
      this.button.hidden = true;
      return;
    }
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      this.supported = devices.some(device => device.kind === 'videoinput');
      this.button.hidden = !this.supported;
      this.nativeSupported = false;
      if (window.BarcodeDetector?.getSupportedFormats) {
        try {
          const formats = await window.BarcodeDetector.getSupportedFormats();
          this.nativeSupported = formats.includes('qr_code');
        } catch {
          // The local decoder supports cameras even without native QR detection.
        }
      }
    } catch {
      this.supported = false;
      this.button.hidden = true;
    }
  }

  async requestCamera() {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
    } catch (error) {
      if (!['OverconstrainedError', 'NotFoundError'].includes(error.name)) throw error;
      return navigator.mediaDevices.getUserMedia({ audio: false, video: true });
    }
  }

  async start() {
    if (!this.supported || this.active) return;
    const session = ++this.session;
    // A cancelled decoder may finish initialization later. Give each attempt its
    // own preview so its cleanup cannot clear a subsequent camera session.
    const video = this.video.cloneNode(false);
    this.video.replaceWith(video);
    this.video = video;
    video.muted = true;
    video.playsInline = true;
    this.active = true;
    this.button.disabled = true;
    this.button.setAttribute('aria-expanded', 'true');
    this.panel.hidden = false;
    this.status.textContent = 'Opening camera. Point it at the host’s game QR code.';
    this.stopButton.focus();
    try {
      const Reader = this.nativeSupported ? null : await loadQrReader();
      if (session !== this.session) return;
      const stream = await this.requestCamera();
      if (session !== this.session) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      this.stream = stream;
      this.status.textContent = 'Point your camera at the host’s game QR code.';
      if (Reader) {
        const controls = await new Reader().decodeFromStream(stream, video, (result, error, scanControls) => {
          if (session !== this.session) {
            scanControls?.stop();
            return;
          }
          if (result && this.accept(result.getText())) {
            scanControls?.stop();
            return;
          }
          const errorKind = error?.getKind?.() || error?.name;
          if (error && !['NotFoundException', 'ChecksumException', 'FormatException'].includes(errorKind)) {
            this.stop();
            scanControls?.stop();
            this.status.textContent = 'The camera could not scan this code. Try again or enter the game PIN.';
            this.button.focus();
          }
        });
        if (session !== this.session) controls.stop();
        else this.controls = controls;
      } else {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        video.srcObject = stream;
        await video.play();
        if (session !== this.session) return;
        this.lastDetection = 0;
        this.detect(detector, session, video);
      }
    } catch (error) {
      if (session !== this.session) return;
      this.stop();
      this.status.textContent = this.errorMessage(error);
      this.button.focus();
    }
  }

  detect(detector, session, video) {
    this.frame = window.requestAnimationFrame(async time => {
      this.frame = null;
      if (session !== this.session) return;
      if (video.readyState >= 2 && time - this.lastDetection >= 150) {
        this.lastDetection = time;
        try {
          const results = await detector.detect(video);
          if (session !== this.session) return;
          for (const result of results) {
            if (this.accept(result.rawValue)) return;
          }
        } catch (error) {
          if (session !== this.session) return;
          if (error.name !== 'InvalidStateError') {
            this.stop();
            this.status.textContent = 'The camera could not scan this code. Try again or enter the game PIN.';
            this.button.focus();
            return;
          }
        }
      }
      if (session === this.session) this.detect(detector, session, video);
    });
  }

  accept(value) {
    const pin = JoinQrScannerController.pinFromQr(value);
    if (!pin) {
      const message = 'That is not a game QR code for this site. Scan the host’s code or enter the PIN.';
      if (this.status.textContent !== message) this.status.textContent = message;
      return false;
    }
    this.stop();
    this.pinInput.value = pin;
    this.pinInput.dispatchEvent(new Event('input', { bubbles: true }));
    this.modal.querySelector('#join-error').textContent = '';
    this.status.textContent = `Game PIN ${pin} scanned. Enter a nickname to join.`;
    this.nameInput.focus();
    return true;
  }

  stop() {
    ++this.session;
    this.active = false;
    window.cancelAnimationFrame(this.frame);
    this.frame = null;
    this.controls?.stop();
    this.controls = null;
    this.stream?.getTracks().forEach(track => track.stop());
    this.stream = null;
    this.video.pause();
    this.video.srcObject = null;
    this.panel.hidden = true;
    this.button.disabled = false;
    this.button.setAttribute('aria-expanded', 'false');
  }

  errorMessage(error) {
    if (['NotAllowedError', 'PermissionDeniedError', 'SecurityError'].includes(error.name)) {
      return 'Camera access was not allowed. You can enter the game PIN instead.';
    }
    if (['NotFoundError', 'DevicesNotFoundError'].includes(error.name)) {
      return 'No camera is available. You can enter the game PIN instead.';
    }
    if (['NotReadableError', 'TrackStartError'].includes(error.name)) {
      return 'The camera is busy or unavailable. Close other camera apps, try again, or enter the game PIN.';
    }
    return 'Could not start QR scanning. Try again or enter the game PIN.';
  }
}

export { JoinQrScannerController };