// Keep one-finger board movement free on both axes while leaving pinch zoom native.
class BoardPanController {
  constructor(viewport, { isEnabled = () => false, onIdle = () => {} } = {}) {
    this.viewport = viewport;
    this.isEnabled = isEnabled;
    this.onIdle = onIdle;
    this.drag = null;
    this.motion = null;
    this.frame = null;
    this.idleTimer = null;
    this.touchPointers = new Set();
    this.suppressClickUntil = 0;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    window.addEventListener('pointerdown', event => {
      if (event.pointerType !== 'touch') return;
      this.touchPointers.add(event.pointerId);
      if (this.touchPointers.size > 1 || (this.motion && !viewport.contains(event.target))) this.cancel();
    }, true);
    viewport.addEventListener('pointerdown', event => this.start(event));
    window.addEventListener('pointermove', event => this.move(event), { passive: false });
    window.addEventListener('pointerup', event => this.finish(event));
    window.addEventListener('pointercancel', event => {
      this.touchPointers.delete(event.pointerId);
      if (this.drag?.pointerId === event.pointerId) this.cancel();
    });
    viewport.addEventListener('lostpointercapture', event => {
      // A child's implicit capture is released when we capture on the viewport.
      if (event.target === viewport && this.drag?.pointerId === event.pointerId) this.cancel();
    });
    viewport.addEventListener('click', event => {
      if (event.detail !== 0 && performance.now() < this.suppressClickUntil) {
        event.preventDefault();
        event.stopImmediatePropagation();
        this.suppressClickUntil = 0;
      }
    }, true);
    viewport.addEventListener('wheel', () => this.cancel(), { passive: true });
    viewport.addEventListener('keydown', () => this.cancel());
    document.addEventListener('show.bs.modal', () => this.cancel());
    window.addEventListener('resize', () => this.cancel());
    window.addEventListener('orientationchange', () => this.cancel());
    this.reducedMotion.addEventListener('change', () => {
      if (this.reducedMotion.matches && this.motion) this.cancel();
    });
  }

  get isInteracting() {
    return Boolean(this.drag || this.motion);
  }

  update() {
    if (!this.isEnabled()) this.cancel();
  }

  start(event) {
    if (event.pointerType !== 'touch' || !event.isPrimary
      || this.touchPointers.size > 1 || !this.isEnabled()) return;

    // Interrupt momentum without flushing a pending render between gestures.
    window.clearTimeout(this.idleTimer);
    this.idleTimer = null;
    window.cancelAnimationFrame(this.frame);
    this.frame = null;
    this.motion = null;
    this.suppressClickUntil = 0;
    this.drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      x: event.clientX,
      y: event.clientY,
      left: this.viewport.scrollLeft,
      top: this.viewport.scrollTop,
      started: false,
      samples: [{ time: performance.now(), x: this.viewport.scrollLeft, y: this.viewport.scrollTop }],
      lastMove: performance.now(),
    };
  }

  move(event) {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    if (!this.isEnabled()) {
      this.cancel();
      return;
    }
    drag.x = event.clientX;
    drag.y = event.clientY;
    drag.lastMove = performance.now();
    if (!drag.started) {
      if (Math.hypot(drag.x - drag.startX, drag.y - drag.startY) < 6) return;
      drag.started = true;
      try {
        this.viewport.setPointerCapture(event.pointerId);
      } catch {
        // Window listeners continue tracking if the browser has ended capture.
      }
    }
    if (event.cancelable) event.preventDefault();
    if (this.frame === null) {
      this.frame = window.requestAnimationFrame(() => {
        this.frame = null;
        this.applyDrag();
      });
    }
  }

  applyDrag() {
    const drag = this.drag;
    if (!drag?.started) return;
    this.setScroll(drag.left + drag.startX - drag.x, drag.top + drag.startY - drag.y);
    const time = performance.now();
    drag.samples.push({ time, x: this.viewport.scrollLeft, y: this.viewport.scrollTop });
    while (drag.samples.length > 2 && drag.samples[1].time < time - 80) drag.samples.shift();
  }

  finish(event) {
    this.touchPointers.delete(event.pointerId);
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointerId) return;
    window.cancelAnimationFrame(this.frame);
    this.frame = null;
    this.applyDrag();
    this.drag = null;
    if (drag.started) this.suppressClickUntil = performance.now() + 450;
    this.releaseCapture(drag.pointerId);

    const first = drag.samples[0];
    const last = drag.samples[drag.samples.length - 1];
    const elapsed = last.time - first.time;
    if (drag.started && !this.reducedMotion.matches && this.isEnabled()
      && performance.now() - drag.lastMove < 100 && elapsed >= 8) {
      const clampVelocity = value => Math.max(-2.5, Math.min(2.5, value));
      const vx = clampVelocity((last.x - first.x) / elapsed);
      const vy = clampVelocity((last.y - first.y) / elapsed);
      if (Math.hypot(vx, vy) > 0.02) {
        this.motion = { vx, vy, time: performance.now() };
        this.frame = window.requestAnimationFrame(time => this.glide(time));
        return;
      }
    }
    this.notifyIdle();
  }

  setScroll(left, top) {
    const maxLeft = Math.max(0, this.viewport.scrollWidth - this.viewport.clientWidth);
    const maxTop = Math.max(0, this.viewport.scrollHeight - this.viewport.clientHeight);
    this.viewport.scrollLeft = Math.max(0, Math.min(maxLeft, left));
    this.viewport.scrollTop = Math.max(0, Math.min(maxTop, top));
  }

  glide(time) {
    this.frame = null;
    const motion = this.motion;
    if (!motion) return;
    if (!this.isEnabled()) {
      this.cancel();
      return;
    }
    const elapsed = Math.min(32, Math.max(0, time - motion.time));
    motion.time = time;
    const left = this.viewport.scrollLeft;
    const top = this.viewport.scrollTop;
    const decay = Math.exp(-0.008 * elapsed);
    this.setScroll(left + motion.vx * (1 - decay) / 0.008, top + motion.vy * (1 - decay) / 0.008);
    const atHorizontalEdge = this.viewport.scrollLeft <= 0
      || this.viewport.scrollLeft >= this.viewport.scrollWidth - this.viewport.clientWidth;
    const atVerticalEdge = this.viewport.scrollTop <= 0
      || this.viewport.scrollTop >= this.viewport.scrollHeight - this.viewport.clientHeight;
    motion.vx = atHorizontalEdge ? 0 : motion.vx * decay;
    motion.vy = atVerticalEdge ? 0 : motion.vy * decay;
    if (Math.hypot(motion.vx, motion.vy) <= 0.02) {
      this.motion = null;
      this.notifyIdle();
    } else {
      this.frame = window.requestAnimationFrame(nextTime => this.glide(nextTime));
    }
  }

  releaseCapture(pointerId) {
    if (this.viewport.hasPointerCapture(pointerId)) this.viewport.releasePointerCapture(pointerId);
  }

  cancel() {
    if (!this.isInteracting) return;
    const drag = this.drag;
    this.drag = null;
    this.motion = null;
    window.cancelAnimationFrame(this.frame);
    this.frame = null;
    if (drag) {
      if (drag.started) this.suppressClickUntil = performance.now() + 450;
      this.releaseCapture(drag.pointerId);
    }
    this.notifyIdle();
  }

  notifyIdle() {
    window.clearTimeout(this.idleTimer);
    // Let an ordinary pointerup finish its native click before a deferred render.
    this.idleTimer = window.setTimeout(() => {
      this.idleTimer = null;
      if (!this.isInteracting) this.onIdle();
    }, 0);
  }
}

export { BoardPanController };