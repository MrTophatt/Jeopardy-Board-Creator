import { categoryIdFrom, rowIndexFrom } from '../../shared/clueIds.js';
import { accessibility } from '../../shared/ui/Accessibility.js';
import { fitText } from '../../shared/ui/fitText.js';
import { clueSource } from './ui/clueSource.js';

const HIDE_ANSWER_KEY = 'jeopardy.hideHostAnswer';

// Full-screen clues: the question fills the screen and the answer covers it.
class CluePlayController {
  constructor(app) {
    this.app = app;
    this.playRequestId = 0;
    this.panelMarkup = null;
    this.wagerKey = null;
    this.splashClueId = null;

    document.querySelector('#play-content').addEventListener('click', event => this.handleClick(event));
    document.querySelector('#play-content').addEventListener('submit', event => this.submitWager(event));
    document.querySelector('#read-clue').hidden = !accessibility.canSpeak;
    document.querySelector('#read-clue').addEventListener('click', () => accessibility.speak(this.visibleText()));

    const refit = () => this.fit();
    window.addEventListener('resize', refit);
    window.addEventListener('accessibilitychange', refit);
    document.querySelector('#play-content').addEventListener('load', refit, true);
    document.querySelector('#play-modal').addEventListener('shown.bs.modal', refit);
    document.querySelector('#play-modal').addEventListener('hidden.bs.modal', () => {
      this.splashClueId = null;
      accessibility.stopSpeaking();
      document.querySelectorAll('#play-content video, #play-content audio').forEach(media => media.pause());
    });
  }

  async openClue(categoryId, rowIndex) {
    const app = this.app;
    const clueId = app.board.clueId(categoryId, rowIndex);
    if (app.playerGame) {
      const state = app.playerGame.state;
      if (state.selected) {
        app.syncPlayerClue(state);
      } else if (app.isSpectator && state.used.includes(clueId)) {
        this.openPlayClue(categoryId, rowIndex, 'review');
      } else {
        app.showToast(app.isSpectator ? 'You can look back at tiles that have been played.' : 'Wait for the host to open a clue.');
      }
      return;
    }

    if (app.hostGame) {
      const state = await app.hostAction('select', { clueId });
      if (state) this.openPlayClue(categoryId, rowIndex, 'host');
      return;
    }

    if (app.previewing) {
      this.openPlayClue(categoryId, rowIndex, 'preview');
      return;
    }

    app.clueEditor.open(app.board.getCategory(categoryId), rowIndex, app.board.points[rowIndex]);
  }

  get liveState() {
    return this.app.hostGame?.state || this.app.playerGame?.state || {};
  }

  // A Daily Double shows its wager first. The question follows when the host continues.
  stageOf(state) {
    return state.dailyDouble && !state.dailyDouble.ready ? 'wager' : 'question';
  }

  async openPlayClue(categoryId, rowIndex, mode) {
    const app = this.app;
    const category = app.board.getCategory(categoryId);
    const clue = category.clues[rowIndex];
    const points = app.board.points[rowIndex];
    const clueId = app.board.clueId(categoryId, rowIndex);
    const isLive = mode === 'host' || mode === 'player';
    const stage = isLive ? this.stageOf(this.liveState) : 'question';
    const requestId = ++this.playRequestId;
    app.mobileLive.pan.cancel();

    const [question, answer] = await Promise.all([
      stage === 'question' ? app.markdown.render(clueSource(clue, 'clue')) : '',
      app.markdown.render(clue.answer || ''),
      app.mobileLive.closeScores()
    ]);
    if (requestId !== this.playRequestId) return;
    if (isLive && (this.liveState.selected !== clueId || this.stageOf(this.liveState) !== stage)) return;

    const state = isLive ? this.liveState : {};
    const isRevealed = Boolean(state.revealed);
    app.currentPlayClue = { mode, categoryId, rowIndex, clueId, points, stage };
    this.panelMarkup = null;
    this.wagerKey = null;

    const modal = document.querySelector('#play-modal');
    modal.dataset.mode = mode;
    modal.dataset.stage = stage;
    this.updateTitle(category, points, state);

    const main = stage === 'wager'
      ? '<div class="clue-panel wager-panel" id="wager-panel"></div>'
      : `<div class="clue-panel play-question" id="play-question"><div class="clue-fit">${question || '<span class="clue-missing">No question added yet.</span>'}</div></div>
         <div class="clue-panel play-answer ${isRevealed ? '' : 'd-none'}" id="play-answer"></div>`;
    document.querySelector('#play-content').innerHTML = `
      <div class="clue-layout">
        <section class="clue-stage ${isRevealed ? 'is-answered' : ''}" id="clue-stage" aria-label="Clue">${main}</section>
        ${mode === 'host' ? `
          <aside class="host-clue-sidebar" aria-label="Host controls">
            <section class="host-answer" aria-label="Correct answer, only you can see this">
              <div class="host-answer-heading"><strong>Correct answer<small>Only you can see this</small></strong><button class="btn btn-secondary" id="toggle-host-answer" type="button"></button></div>
              <div id="host-answer-text">${answer || '<span class="text-secondary">No answer added yet.</span>'}</div>
            </section>
            <div id="host-turn-panel"></div>
          </aside>` : ''}
      </div>`;

    const answerElement = document.querySelector('#play-answer');
    if (answerElement && (mode !== 'player' || isRevealed)) this.fillAnswer(answerElement, clue.answer || '', answer);

    this.renderPlayActions(mode);
    if (mode === 'host') {
      this.updateHostAnswer();
      this.updateHostPlayState(state);
    } else if (mode === 'player') {
      this.updateWager(state);
      this.updatePlayerBuzzControls(state);
    }
    app.playModal.show();
    this.fit();
    this.present();
  }

  updateTitle(category, points, state) {
    const app = this.app;
    const turn = state.dailyDouble;
    const player = turn?.ready && state.players.find(item => item.id === turn.playerId);
    const place = `${category.name || 'Category'} · ${points}`;
    document.querySelector('#play-title').textContent = turn
      ? `Daily Double${player ? ` · ${player.name} wagers ${turn.wager}` : ''} · ${category.name || 'Category'}`
      : place;
    if (app.currentPlayClue.mode === 'preview' && category.clues[app.currentPlayClue.rowIndex].dailyDouble) {
      document.querySelector('#play-title').textContent = `Daily Double · ${place}`;
    }
  }

  // Read out what just appeared, by screen reader or by voice.
  present() {
    const text = this.visibleText();
    accessibility.announce(text);
    if (accessibility.readsAloud) accessibility.speak(text);
  }

  visibleText() {
    const panel = document.querySelector('#clue-stage.is-answered #play-answer')
      || document.querySelector('#play-question, #wager-panel');
    return panel?.innerText || '';
  }

  fit() {
    if (!document.querySelector('#play-modal').classList.contains('show')) return;
    document.querySelectorAll('#clue-stage .clue-fit').forEach(element => fitText(element, element.parentElement));
  }

  fillAnswer(element, source, markup) {
    element.answerSource = source;
    element.innerHTML = `<div class="play-answer-label">Correct answer</div><div class="clue-fit">${markup || 'No answer added yet.'}</div>`;
  }

  async setPlayAnswerVisible(isVisible, categoryId, rowIndex) {
    const app = this.app;
    const element = document.querySelector('#play-answer');
    const stage = document.querySelector('#clue-stage');
    const clue = app.board.categories.find(item => item.id === categoryId)?.clues[rowIndex];
    if (!element || !clue) {
      return;
    }

    // Redrawing an unchanged response would restart its audio or video.
    element.wantsVisible = isVisible;
    const source = clue.answer || '';
    if (isVisible && element.answerSource !== source) {
      const markup = await app.markdown.render(source);
      if (!element.isConnected) return;
      this.fillAnswer(element, source, markup);
    }

    const show = element.wantsVisible;
    if (stage.classList.contains('is-answered') === show) return;
    element.classList.toggle('d-none', !show);
    stage.classList.toggle('is-answered', show);
    const covered = show ? document.querySelector('#play-question') : element;
    covered?.querySelectorAll('video, audio').forEach(media => media.pause());
    this.fit();
    this.present();
  }

  /* Host */

  updateHostAnswer() {
    const app = this.app;
    const button = document.querySelector('#toggle-host-answer');
    if (!button) return;
    button.textContent = app.hostAnswerHidden ? 'Show' : 'Hide';
    button.setAttribute('aria-label', app.hostAnswerHidden ? 'Show the answer on my screen' : 'Hide the answer from my screen');
    document.querySelector('#host-answer-text').classList.toggle('d-none', app.hostAnswerHidden);
  }

  updateHostPlayState(state) {
    const app = this.app;
    const current = app.currentPlayClue;
    if (current?.mode !== 'host' || state.selected !== current.clueId || !document.querySelector('#host-turn-panel')) {
      return;
    }
    if (this.stageOf(state) !== current.stage) {
      this.openPlayClue(current.categoryId, current.rowIndex, 'host');
      return;
    }

    this.updateWager(state);
    this.setPlayAnswerVisible(Boolean(state.revealed), current.categoryId, current.rowIndex);
    this.updateHostActions(state);

    // Replacing an unchanged panel would swallow a tap that is still in progress.
    const markup = this.hostPanelMarkup(state, current);
    if (markup === this.panelMarkup) return;
    const panel = document.querySelector('#host-turn-panel');
    const focusId = panel.contains(document.activeElement) ? document.activeElement.id : '';
    this.panelMarkup = markup;
    panel.innerHTML = markup;
    if (focusId) {
      const target = document.getElementById(focusId);
      (target?.disabled ? target.parentElement.querySelector('button:not(:disabled)') : target)?.focus();
    }
  }

  hostPanelMarkup(state, { points, stage }) {
    if (stage === 'wager') return this.wagerSetupMarkup(state);
    if (state.dailyDouble) {
      const player = state.players.find(item => item.id === state.dailyDouble.playerId);
      return `
        <section class="turn-panel" aria-label="Daily Double">
          <div class="turn-panel-heading"><strong>Daily Double</strong><span>Wager ${state.dailyDouble.wager}</span></div>
          <ol class="turn-list">${player ? this.turnRow(player, 0, state.dailyDouble.wager, state) : '<li class="turn-empty">This player left the game.</li>'}</ol>
        </section>`;
    }

    const playersById = new Map(state.players.map(player => [player.id, player]));
    const buzzed = state.buzzOrder.map(id => playersById.get(id)).filter(Boolean);
    const rows = buzzed.map((player, index) => this.turnRow(player, index, points, state)).join('')
      || `<li class="turn-empty">${state.buzzPending?.length ? 'Checking who buzzed in first…' : 'No players have buzzed in yet.'}</li>`;
    const status = state.revealed ? 'Closed while the answer is shown' : state.buzzersEnabled ? 'Buzzers active' : 'Buzzers paused';
    return `
      <section class="turn-panel" aria-label="Buzz order">
        <div class="turn-panel-heading"><strong>Buzz order</strong><span class="turn-status ${state.buzzersEnabled ? 'is-active' : ''}" id="buzzers-status">${status}</span></div>
        <div class="turn-actions">
          <button class="btn ${state.buzzersEnabled ? 'btn-secondary' : 'btn-primary'}" id="toggle-buzzers" type="button" ${state.revealed ? 'disabled' : ''}><i class="bi ${state.buzzersEnabled ? 'bi-pause-fill' : 'bi-bell-fill'}" aria-hidden="true"></i> ${state.buzzersEnabled ? 'Pause buzzers' : 'Open buzzers'}</button>
          <button class="btn btn-secondary" id="reset-buzzers" type="button">Clear buzzes</button>
        </div>
        <ol class="turn-list" id="clue-player-list" aria-live="polite">${rows}</ol>
      </section>`;
  }

  // Each player can win or lose the clue once, so the button for what already happened is off.
  turnRow(player, index, points, state) {
    const name = this.app.escapeHtml(player.name);
    const award = state.awards?.[player.id] || 0;
    const value = Math.abs(points);
    const result = award ? `<span class="turn-result ${award > 0 ? 'is-right' : 'is-wrong'}">${award > 0 ? `+${value}` : `−${value}`}</span>` : '';
    return `
      <li class="turn-row ${index === 0 ? 'is-first' : ''}">
        <span class="buzz-order-position" aria-label="Position ${index + 1}">${index + 1}</span>
        <span class="turn-player"><strong class="clue-player-name">${name}</strong><small>${player.score} pts ${result}</small></span>
        <span class="turn-score" role="group" aria-label="Score ${name}">
          <button class="btn btn-danger" type="button" id="score-wrong-${player.id}" data-score-player="${player.id}" data-score-delta="${-value}" ${award <= -value ? 'disabled' : ''} aria-label="Wrong, take ${value} points from ${name}"><i class="bi bi-x-lg" aria-hidden="true"></i> Wrong</button>
          <button class="btn btn-success" type="button" id="score-right-${player.id}" data-score-player="${player.id}" data-score-delta="${value}" ${award >= value ? 'disabled' : ''} aria-label="Right, give ${value} points to ${name}"><i class="bi bi-check-lg" aria-hidden="true"></i> Right</button>
        </span>
      </li>`;
  }

  wagerSetupMarkup(state) {
    const turn = state.dailyDouble;
    const players = state.players.map(player => `
      <button class="btn ${player.id === turn.playerId ? 'btn-primary' : 'btn-secondary'}" type="button" id="wager-player-${player.id}" data-wager-player="${player.id}" aria-pressed="${player.id === turn.playerId}">
        ${this.app.escapeHtml(player.name)} <small>${player.score}</small>
      </button>`).join('');
    return `
      <section class="turn-panel" aria-label="Daily Double">
        <div class="turn-panel-heading"><strong>Who picked this tile?</strong></div>
        <div class="wager-players">${players || '<span class="turn-empty">No players have joined yet.</span>'}</div>
        ${turn.playerId ? `
          ${this.wagerFormMarkup(turn)}
          <p class="wager-hint">${turn.wager === null ? 'They can also enter it on their own device.' : `Wager set: <strong>${turn.wager}</strong>`}</p>` : ''}
        <div class="turn-actions">
          <button class="btn btn-primary" id="wager-show" type="button" ${turn.wager === null ? 'disabled' : ''}>Show question to everyone</button>
          <button class="btn btn-secondary" id="wager-skip" type="button">Play without a wager</button>
        </div>
      </section>`;
  }

  wagerFormMarkup(turn) {
    return `
      <form class="wager-form" data-wager-form>
        <label for="wager-amount">Wager, up to ${turn.limit}</label>
        <div class="d-flex gap-2">
          <input class="form-control" id="wager-amount" type="number" inputmode="numeric" min="1" max="${turn.limit}" step="1" value="${turn.wager ?? ''}" required>
          <button class="btn btn-primary" type="submit">Set wager</button>
        </div>
      </form>`;
  }

  async handleClick(event) {
    const app = this.app;
    const target = selector => event.target.closest(selector);
    const scoreButton = target('[data-score-player]');
    const wagerPlayer = target('[data-wager-player]');
    if (scoreButton) {
      this.awardCluePoints(scoreButton);
    } else if (wagerPlayer) {
      await app.hostAction('wager-player', { playerId: wagerPlayer.dataset.wagerPlayer });
      document.querySelector('#wager-amount')?.focus();
    } else if (target('#wager-show')) {
      app.hostAction('wager-show');
    } else if (target('#wager-skip')) {
      app.hostAction('wager-skip');
    } else if (target('#toggle-buzzers')) {
      app.hostAction('set-buzzers', { enabled: !app.hostGame.state.buzzersEnabled });
    } else if (target('#reset-buzzers')) {
      app.hostAction('reset-buzz');
    } else if (target('#toggle-host-answer')) {
      app.hostAnswerHidden = !app.hostAnswerHidden;
      try {
        window.localStorage.setItem(HIDE_ANSWER_KEY, app.hostAnswerHidden ? '1' : '');
      } catch (error) {
        // The choice still applies to this page.
      }
      this.updateHostAnswer();
    }
  }

  static readHostAnswerHidden() {
    try {
      return window.localStorage.getItem(HIDE_ANSWER_KEY) === '1';
    } catch (error) {
      return false;
    }
  }

  async submitWager(event) {
    if (!event.target.matches('[data-wager-form]')) return;
    event.preventDefault();
    const app = this.app;
    const wager = Number(event.target.querySelector('input').value);
    if (app.hostGame) {
      await app.hostAction('wager', { wager });
      return;
    }
    try {
      app.receivePlayerState(await app.sessions.wager(wager));
    } catch (error) {
      app.showToast(error.message);
    }
  }

  async awardCluePoints(button) {
    const app = this.app;
    if (!app.hostGame || button.disabled) {
      return;
    }

    button.disabled = true;
    await app.hostAction('score', {
      playerId: button.dataset.scorePlayer,
      delta: Number(button.dataset.scoreDelta)
    });
    // An accepted score redraws the row, so this only applies when it was refused.
    if (button.isConnected) {
      button.disabled = false;
    }
  }

  async resetBoard() {
    const app = this.app;
    if (!app.hostGame || !window.confirm('Reset the board and mark every tile as unplayed?')) {
      return;
    }

    if (await app.hostAction('reset-board')) {
      app.localUsed.clear();
      app.renderBoard();
      app.showToast('Board tiles reset.');
    }
  }

  async resetPoints() {
    const app = this.app;
    if (!app.hostGame || !window.confirm("Set every player's points to 0?")) {
      return;
    }

    if (await app.hostAction('reset-points')) {
      app.showToast('Player points reset.');
    }
  }

  // Leaving a clue nobody has played yet puts its tile back instead of using it up.
  async leaveHostClue() {
    const app = this.app;
    const state = app.hostGame?.state;
    if (!state?.selected) {
      return;
    }

    const isUntouched = state.clueStarted === false && !state.used.includes(state.selected);
    const next = await (isUntouched ? app.hostAction('select', { clueId: null }) : app.hostAction('finish-clue'));
    if (!next) return;
    app.playModal.hide();
    app.renderBoard();
    if (isUntouched) app.showToast('The buzzers and answer were not opened, so this tile can still be played.');
  }

  /* Players */

  // The big Daily Double card that everyone sees while the wager is decided.
  updateWager(state) {
    const app = this.app;
    const panel = document.querySelector('#wager-panel');
    const turn = state.dailyDouble;
    if (!panel || !turn) return;

    const player = state.players.find(item => item.id === turn.playerId);
    const isMe = Boolean(player) && player.id === app.playerGame?.playerId;
    let status = 'The host is choosing who plays it.';
    if (player && turn.wager === null) status = isMe ? 'It’s your turn. How much will you wager?' : `${app.escapeHtml(player.name)} is choosing a wager.`;
    if (player && turn.wager !== null) status = `${isMe ? 'You wager' : `${app.escapeHtml(player.name)} wagers`} <strong>${turn.wager}</strong>`;
    const key = JSON.stringify([status, isMe, turn.limit]);
    if (key === this.wagerKey) return;
    const isFirst = this.wagerKey === null;
    this.wagerKey = key;

    // The title stays in place, so its entrance only plays when the tile is chosen.
    if (isFirst) {
      const isNew = this.splashClueId !== app.currentPlayClue.clueId;
      this.splashClueId = app.currentPlayClue.clueId;
      panel.innerHTML = `
        <div class="daily-double-title ${isNew ? 'is-entering' : ''}">Daily Double</div>
        <p class="daily-double-status"></p>
        <div class="wager-slot"></div>`;
    }
    panel.querySelector('.daily-double-status').innerHTML = status;
    const slot = panel.querySelector('.wager-slot');
    const isTyping = slot.contains(document.activeElement);
    slot.innerHTML = isMe ? this.wagerFormMarkup(turn) : '';
    if (isTyping) slot.querySelector('input')?.focus();
    if (!isFirst) accessibility.announce(panel.querySelector('.daily-double-status').textContent);
  }

  updatePlayerBuzzControls(state) {
    const app = this.app;
    const button = document.querySelector('#buzz-in-button');
    if (!button || !app.playerGame) {
      return;
    }

    const playerId = app.playerGame.playerId;
    const position = (state.buzzOrder || []).indexOf(playerId);
    const isEnabled = state.buzzersEnabled === true && !state.revealed;
    const isChecking = Boolean(app.playerControls.buzzPress) || Boolean(state.buzzPending?.includes(playerId));
    const wait = isEnabled ? app.sessions.untilBuzzersOpen(state) : 0;
    const isLive = isEnabled && wait <= 0;

    window.clearTimeout(this.buzzerTimer);
    if (wait > 0) {
      this.buzzerTimer = window.setTimeout(() => {
        if (app.playerGame) this.updatePlayerBuzzControls(app.playerGame.state);
      }, wait);
    }

    const icon = name => `<i class="bi ${name} me-1" aria-hidden="true"></i>`;
    let content = `${icon('bi-pause-circle')} Buzzers paused`;
    if (position !== -1) content = `${icon('bi-check-circle')} Buzzed #${position + 1}`;
    else if (isChecking) content = `${icon('bi-check-circle')} Buzzed`;
    else if (isLive) content = `${icon('bi-bell-fill')} Buzz in`;

    button.classList.toggle('d-none', Boolean(state.revealed));
    button.disabled = !isLive || position !== -1 || isChecking;
    if (button.dataset.content !== content) {
      button.dataset.content = content;
      button.innerHTML = content;
    }

    if (isLive && app.sessions.markBuzzerLive(state.buzzRound) && position === -1) {
      accessibility.signalBuzzers();
      accessibility.announce('Buzzers open');
    }
    app.playerControls.announceBuzzPosition(position);
  }

  // The browser stamps input when it happens, even if the page was busy at that moment.
  pressTime(event) {
    const now = performance.now();
    return event.timeStamp > 0 && event.timeStamp <= now ? event.timeStamp : now;
  }

  button(label, className, onClick) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `btn ${className}`;
    button.textContent = label;
    button.addEventListener('click', () => onClick(button));
    return button;
  }

  renderPlayActions(mode) {
    const app = this.app;
    const actions = document.querySelector('#play-actions');
    const { categoryId, rowIndex, clueId, stage } = app.currentPlayClue;
    actions.replaceChildren();

    if (mode === 'player') {
      this.renderPlayerActions(actions);
      return;
    }

    if (mode !== 'host') {
      const toggle = this.button('Show answer', 'btn-secondary', () => {
        const next = !document.querySelector('#clue-stage').classList.contains('is-answered');
        this.setPlayAnswerVisible(next, categoryId, rowIndex);
        toggle.textContent = next ? 'Show question again' : 'Show answer';
      });
      toggle.id = 'toggle-response-button';
      actions.append(toggle, this.button('Back to board', 'btn-primary', () => {
        if (mode === 'preview') app.localUsed.add(clueId);
        app.playModal.hide();
        app.renderBoard();
      }));
      return;
    }

    // One way back for the host. It marks the tile as played by itself.
    const back = this.button('Back to board', 'btn-secondary', async () => {
      back.disabled = true;
      await this.leaveHostClue();
      back.disabled = false;
    });
    back.id = 'back-to-board';
    actions.append(back);
    if (stage === 'question') {
      const reveal = this.button('', 'btn-primary', () => {
        app.hostAction('reveal', { revealed: !app.hostGame.state.revealed });
      });
      reveal.id = 'toggle-response-button';
      actions.append(reveal);
    }
    this.updateHostActions(app.hostGame.state);
  }

  // The highlighted button is always the next step.
  updateHostActions(state) {
    const back = document.querySelector('#back-to-board');
    const reveal = document.querySelector('#toggle-response-button');
    if (!back || !reveal) return;
    const isRevealed = Boolean(state.revealed);
    reveal.textContent = isRevealed ? 'Show question again' : 'Show answer to everyone';
    reveal.classList.toggle('btn-primary', !isRevealed);
    reveal.classList.toggle('btn-secondary', isRevealed);
    back.classList.toggle('btn-primary', isRevealed);
    back.classList.toggle('btn-secondary', !isRevealed);
  }

  renderPlayerActions(actions) {
    const app = this.app;
    const state = app.playerGame?.state || {};
    if (app.isSpectator || state.dailyDouble) {
      const player = state.dailyDouble?.ready && state.players.find(item => item.id === state.dailyDouble.playerId);
      const note = document.createElement('p');
      note.className = 'clue-note';
      note.textContent = app.isSpectator
        ? 'You are watching this game.'
        : player ? (player.id === app.playerGame.playerId ? 'Your Daily Double. Say your answer!' : `${player.name} is answering.`) : '';
      actions.append(note);
      return;
    }

    const buzzButton = document.createElement('button');
    buzzButton.className = 'btn btn-primary player-buzz-button';
    buzzButton.id = 'buzz-in-button';
    buzzButton.type = 'button';
    // Count the moment of touch, not the release, so every kind of device is timed alike.
    buzzButton.addEventListener('pointerdown', event => {
      if (event.button === 0) app.buzzIn(this.pressTime(event));
    });
    buzzButton.addEventListener('click', event => app.buzzIn(this.pressTime(event)));
    actions.append(buzzButton);
  }

  // Follow the host: open, change or close the clue on this player's screen.
  syncPlayerClue(state) {
    const app = this.app;
    if (!state.selected) {
      if (app.activePlayerClueId) {
        app.activePlayerClueId = null;
        this.playerClueKey = null;
        this.playRequestId += 1;
        app.playModal.hide();
      }
      return;
    }

    const categoryId = categoryIdFrom(state.selected);
    const rowIndex = rowIndexFrom(state.selected);
    const clue = app.board.categories.find(category => category.id === categoryId)?.clues[rowIndex];
    if (!clue) return;

    const key = JSON.stringify([state.selected, this.stageOf(state), app.isSpectator, clue.clue, clue.mediaUrl]);
    if (app.activePlayerClueId !== state.selected || this.playerClueKey !== key) {
      app.activePlayerClueId = state.selected;
      this.playerClueKey = key;
      this.openPlayClue(categoryId, rowIndex, 'player');
      return;
    }

    this.updateWager(state);
    this.setPlayAnswerVisible(Boolean(state.revealed), categoryId, rowIndex);
  }
}

export { CluePlayController };