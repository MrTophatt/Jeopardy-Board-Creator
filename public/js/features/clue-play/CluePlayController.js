import { categoryIdFrom, rowIndexFrom } from '../../shared/clueIds.js';
// Handle clue editing, play, and scoring.
class CluePlayController {
  constructor(app) {
    this.app = app;
  }

  async openClue(categoryId, rowIndex) {
    const app = this.app;
    if (app.playerGame) {
      const clueId = app.board.clueId(categoryId, rowIndex);
      if (app.playerGame.state.selected !== clueId) {
        app.showToast('Wait for the host to open a clue.');
        return;
      }
      app.openPlayerClue(categoryId, rowIndex);
      return;
    }

    if (app.previewing && !app.hostGame) {
      app.openPlayClue(categoryId, rowIndex, 'preview');
      return;
    }

    if (app.hostGame) {
      const clueId = app.board.clueId(categoryId, rowIndex);
      await app.hostAction('select', { clueId });
      app.openPlayClue(categoryId, rowIndex, 'host');
      return;
    }

    const category = app.board.getCategory(categoryId);
    app.clueEditor.open(category, rowIndex, app.board.points[rowIndex]);
  }


  openPlayerClue(categoryId, rowIndex) {
    const app = this.app;
    app.activePlayerClueId = app.board.clueId(categoryId, rowIndex);
    app.openPlayClue(categoryId, rowIndex, 'player');
  }


  async openPlayClue(categoryId, rowIndex, mode) {
    const app = this.app;
    const category = app.board.getCategory(categoryId);
    const clue = category.clues[rowIndex];
    const points = app.board.points[rowIndex];
    const clueId = app.board.clueId(categoryId, rowIndex);
    const [question, answer] = await Promise.all([
      app.markdown.render(app.clueWithExtraMedia(clue, 'clue')),
      app.markdown.render(clue.answer || '')
    ]);
    if (mode === 'host') {
      app.hostAnswerHidden = false;
    }

    const isRevealed = mode === 'host'
      ? true
      : mode === 'preview'
        ? false
        : Boolean(app.playerGame?.state.revealed);
    app.currentPlayClue = { mode, categoryId, rowIndex, clueId, points };

    const playModalElement = document.querySelector('#play-modal');
    playModalElement.classList.toggle('player-play-modal', mode === 'player');
    playModalElement.classList.toggle('host-play-modal', mode === 'host');

    document.querySelector('#play-title').textContent = `${points} points`;
    const questionMarkup = `
      <div class="play-question">${question || '<span class="text-white-50">No question added yet.</span>'}</div>
    `;
    const answerMarkup = `
      <div class="play-answer ${isRevealed ? '' : 'd-none'}" id="play-answer">
        <div class="play-answer-label">CORRECT RESPONSE</div>${answer}
      </div>
    `;

    if (mode === 'host') {
      document.querySelector('#play-content').innerHTML = `
        <div class="host-play-layout row g-3">
          <section class="host-clue-content col-md-7" aria-label="Question and response">
            ${questionMarkup}
            ${answerMarkup}
          </section>
          <aside class="host-clue-sidebar col-md-5" aria-label="Host clue controls">
            ${app.cluePlayerPanelMarkup(app.hostGame?.state || {}, points)}
          </aside>
        </div>
      `;
    } else {
      document.querySelector('#play-content').innerHTML = `${questionMarkup}${answerMarkup}`;
    }

    app.renderPlayActions(mode, categoryId, rowIndex, clueId, points);
    if (mode === 'player') {
      app.updatePlayerBuzzControls(app.playerGame?.state || {});
    }
    app.playModal.show();
  }


  clueWithExtraMedia(clue, field) {
    const app = this.app;
    const text = clue[field] || '';
    if (!clue.mediaUrl || !clue.mediaType || clue.mediaType === 'none') {
      return text;
    }

    let extra = '';
    if (clue.mediaType === 'image') {
      extra = `![Clue image](${clue.mediaUrl})`;
    } else {
      extra = `{{${clue.mediaType}:${clue.mediaUrl}}}`;
    }

    return `${text}\n\n${extra}`;
  }


  cluePlayerPanelMarkup(state, points) {
    const app = this.app;
    const players = state.players || [];
    const buzzOrder = state.buzzOrder || [];
    const playersById = new Map(players.map(player => [player.id, player]));
    const buzzedPlayers = buzzOrder
      .map(playerId => playersById.get(playerId))
      .filter(Boolean);
    const playerRows = buzzedPlayers.length
      ? buzzedPlayers.map((player, index) => {
        return `
          <li class="clue-player-row list-group-item d-flex align-items-center justify-content-between gap-2">
            <div class="clue-player-identity d-flex align-items-center gap-2">
              <span class="buzz-order-position" aria-label="Buzzed ${index + 1}">${index + 1}</span>
              <span class="clue-player-name">${app.escapeHtml(player.name)}</span>
              <small class="clue-player-score">${player.score} pts</small>
            </div>
            <div class="clue-player-actions btn-group btn-group-sm" role="group" aria-label="Adjust ${app.escapeHtml(player.name)}'s points">
              <button class="btn btn-outline-secondary" data-score-player="${player.id}" data-score-delta="-${points}" aria-label="Subtract ${points} points from ${app.escapeHtml(player.name)}">-${points}</button>
              <button class="btn btn-outline-primary" data-score-player="${player.id}" data-score-delta="${points}" aria-label="Add ${points} points to ${app.escapeHtml(player.name)}">+${points}</button>
            </div>
          </li>
        `;
      }).join('')
      : '<li class="clue-player-empty list-group-item list-group-item-light">No players have buzzed in yet.</li>';

    return `
      <section class="card bg-light rounded-3 p-3 clue-player-panel" id="clue-player-panel" aria-label="Players and buzz order">
        <div class="buzz-panel-heading d-flex align-items-center justify-content-between gap-2">
          <strong>Buzz order</strong>
          <span id="buzzers-status">${state.buzzersEnabled === false ? 'Buzzers paused' : 'Buzzers active'}</span>
        </div>
        <div class="small text-secondary clue-player-help">Award or deduct ${points} points</div>
        <ol class="clue-player-list list-group" id="clue-player-list" aria-live="polite">${playerRows}</ol>
        <div class="buzz-host-actions d-flex flex-wrap gap-2">
          <button class="btn btn-outline-secondary btn-sm" id="toggle-buzzers" type="button">
            ${state.buzzersEnabled === false ? 'Activate buzzers' : 'Disable buzzers'}
          </button>
          <button class="btn btn-outline-secondary btn-sm" id="reset-buzzers" type="button">Reset buzz order</button>
        </div>
      </section>
    `;
  }


  async awardCluePoints(button) {
    const app = this.app;
    if (!app.hostGame || !app.currentPlayClue || button.disabled) {
      return;
    }

    button.disabled = true;
    const state = await app.hostAction('score', {
      playerId: button.dataset.scorePlayer,
      delta: Number(button.dataset.scoreDelta)
    });

    if (state) {
      app.updateHostPlayState(state);
    } else if (button.isConnected) {
      button.disabled = false;
    }
  }


  async toggleBuzzers() {
    const app = this.app;
    if (!app.hostGame) {
      return;
    }

    const enabled = app.hostGame.state.buzzersEnabled === false;
    const state = await app.hostAction('set-buzzers', { enabled });
    if (state) {
      app.updateHostPlayState(state);
    }
  }


  async resetBuzzers() {
    const app = this.app;
    const state = await app.hostAction('reset-buzz');
    if (state) {
      app.updateHostPlayState(state);
    }
  }


  async resetBoard() {
    const app = this.app;
    if (!app.hostGame || !window.confirm('Reset the board and mark every tile as unplayed?')) {
      return;
    }

    const state = await app.hostAction('reset-board');
    if (state) {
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

    const state = await app.hostAction('reset-points');
    if (state) {
      app.showToast('Player points reset.');
    }
  }


  updateHostPlayState(state) {
    const app = this.app;
    if (app.currentPlayClue?.mode !== 'host') {
      return;
    }

    app.setPlayAnswerVisible(
      !app.hostAnswerHidden,
      app.currentPlayClue.categoryId,
      app.currentPlayClue.rowIndex
    );

    const responseButton = document.querySelector('#toggle-response-button');
    if (responseButton) {
      responseButton.textContent = state.revealed ? 'Hide from players' : 'Reveal to players';
    }

    const playerPanel = document.querySelector('#clue-player-panel');
    if (!playerPanel) {
      return;
    }

    playerPanel.outerHTML = app.cluePlayerPanelMarkup(state, app.currentPlayClue.points);

    const status = document.querySelector('#buzzers-status');
    if (status) {
      if (state.revealed) {
        status.textContent = 'Buzzing paused while response is shown';
      } else {
        status.textContent = state.buzzersEnabled ? 'Buzzers active' : 'Buzzers paused';
      }
    }

    const toggleButton = document.querySelector('#toggle-buzzers');
    if (toggleButton) {
      toggleButton.disabled = Boolean(state.revealed);
      toggleButton.textContent = state.revealed
        ? 'Hide response to enable buzzing'
        : state.buzzersEnabled ? 'Disable buzzers' : 'Activate buzzers';
    }
  }


  setPlayAnswerVisible(isVisible, categoryId, rowIndex) {
    const app = this.app;
    const answerElement = document.querySelector('#play-answer');
    if (!answerElement) {
      return;
    }

    if (isVisible) {
      app.refreshPlayAnswer(categoryId, rowIndex);
    } else {
      answerElement.classList.add('d-none');
    }
  }


  updatePlayerBuzzControls(state) {
    const app = this.app;
    const button = document.querySelector('#buzz-in-button');
    if (!button || !app.playerGame) {
      return;
    }

    const order = state.buzzOrder || [];
    const position = order.indexOf(app.playerGame.playerId);
    const isEnabled = state.buzzersEnabled === true && !state.revealed;
    button.classList.toggle('d-none', Boolean(state.revealed));
    button.disabled = !isEnabled || position !== -1;

    if (!isEnabled) {
      button.innerHTML = '<i class="bi bi-pause-circle me-1" aria-hidden="true"></i> Buzzers paused';
    } else if (position !== -1) {
      button.innerHTML = `<i class="bi bi-check-circle me-1" aria-hidden="true"></i> Buzzed #${position + 1}`;
    } else {
      button.innerHTML = '<i class="bi bi-bell-fill me-1" aria-hidden="true"></i> Buzz in';
    }
  }


  renderPlayActions(mode, categoryId, rowIndex, clueId, points) {
    const app = this.app;
    const actions = document.querySelector('#play-actions');
    actions.replaceChildren();

    if (mode === 'player') {
      const buzzButton = document.createElement('button');
      buzzButton.className = 'btn btn-primary player-buzz-button';
      buzzButton.id = 'buzz-in-button';
      buzzButton.type = 'button';
      buzzButton.innerHTML = '<i class="bi bi-bell-fill me-1" aria-hidden="true"></i> Buzz in';
      buzzButton.addEventListener('click', () => app.buzzIn());
      document.querySelector('#play-content').append(buzzButton);
      return;
    }

    const revealButton = document.createElement('button');
    revealButton.className = 'btn btn-outline-secondary';
    revealButton.id = 'toggle-response-button';
    revealButton.type = 'button';
    revealButton.textContent = mode === 'host'
      ? app.hostGame?.state.revealed ? 'Hide from players' : 'Reveal to players'
      : 'Reveal response';
    revealButton.addEventListener('click', async () => {
      const isVisible = app.hostGame
        ? Boolean(app.hostGame.state.revealed)
        : !document.querySelector('#play-answer')?.classList.contains('d-none');
      const nextVisible = !isVisible;

      if (mode === 'host') {
        await app.hostAction('reveal', { revealed: nextVisible });
      } else {
        app.setPlayAnswerVisible(nextVisible, categoryId, rowIndex);
        revealButton.textContent = nextVisible ? 'Hide response' : 'Reveal response';
      }
    });

    if (mode === 'host') {
      const hostVisibilityButton = document.createElement('button');
      hostVisibilityButton.className = 'btn btn-outline-secondary';
      hostVisibilityButton.id = 'toggle-host-answer-button';
      hostVisibilityButton.type = 'button';
      hostVisibilityButton.textContent = app.hostAnswerHidden ? 'Show response' : 'Hide response';
      hostVisibilityButton.addEventListener('click', () => {
        app.hostAnswerHidden = !app.hostAnswerHidden;
        app.setPlayAnswerVisible(!app.hostAnswerHidden, categoryId, rowIndex);
        hostVisibilityButton.textContent = app.hostAnswerHidden ? 'Show response' : 'Hide response';
      });
      actions.append(hostVisibilityButton);
    }

    actions.append(revealButton);

    const doneButton = document.createElement('button');
    doneButton.className = 'btn btn-primary';
    doneButton.type = 'button';
    doneButton.textContent = mode === 'host' ? 'Mark played' : 'Done';
    doneButton.addEventListener('click', async () => {
      if (mode === 'host') {
        await app.hostAction('finish-clue');
      } else {
        app.localUsed.add(clueId);
      }
      app.playModal.hide();
      app.renderBoard();
    });
    actions.append(doneButton);

  }


}

export { CluePlayController };