import { accessibility } from '../../../shared/ui/Accessibility.js';

// Full-screen moments around the board: the waiting room, introductions and final scores.
class ShowStageController {
  constructor(app) {
    this.app = app;
    this.element = document.querySelector('#show-stage');
    this.body = document.querySelector('#show-stage-body');
    this.actions = document.querySelector('#show-stage-actions');
    this.progress = document.querySelector('#show-stage-progress');
    this.pin = document.querySelector('#show-stage-pin');
    this.sceneKey = null;
    this.markup = null;
    this.pin.addEventListener('click', () => app.openHostControls());
    document.addEventListener('keydown', event => this.handleKey(event));
  }

  update(state) {
    const app = this.app;
    const isHost = Boolean(app.hostGame);
    const isVisible = (isHost || Boolean(app.playerGame)) && ['lobby', 'intro', 'finished'].includes(state.phase);
    this.element.classList.toggle('d-none', !isVisible);
    // Keep keyboards and screen readers out of the board behind this screen.
    document.querySelector('#board-workspace').inert = isVisible;
    if (!isVisible) {
      this.sceneKey = null;
      this.markup = null;
      return;
    }

    this.pin.classList.toggle('d-none', !isHost);
    this.pin.textContent = isHost ? `PIN ${app.hostGame.pin}` : '';
    const scene = { lobby: () => this.lobby(state), intro: () => this.intro(state), finished: () => this.finished(state) }[state.phase]();
    this.progress.textContent = scene.progress || '';
    if (scene.markup !== this.markup) {
      this.markup = scene.markup;
      this.body.innerHTML = scene.markup;
    }

    // Only a new scene plays its entrance. People joining must not restart it.
    const sceneKey = `${state.phase}:${state.boardNumber}:${state.intro?.step}:${isHost}`;
    if (sceneKey === this.sceneKey) return;
    this.sceneKey = sceneKey;
    this.body.classList.remove('is-entering');
    void this.body.offsetWidth;
    this.body.classList.add('is-entering');
    this.actions.replaceChildren(...(isHost ? scene.actions : []));
    this.actions.querySelector('.btn-primary')?.focus({ preventScroll: true });
    if (accessibility.readsAloud && scene.speech) accessibility.speak(scene.speech);
  }

  lobby(state) {
    const app = this.app;
    const name = app.escapeHtml(app.playerGame?.name || '');
    const people = state.players.map(player => `<li>${app.escapeHtml(player.name)}</li>`).join('');
    const count = state.players.length;
    return {
      actions: [],
      markup: `
        <p class="show-kicker">${app.isSpectator ? 'You’re watching as' : 'You’re in!'}</p>
        <h1 class="show-title">${name}</h1>
        <p class="show-text">Waiting for the host to start the game</p>
        <h2 class="show-count">${count} ${count === 1 ? 'player' : 'players'}</h2>
        <ul class="show-people">${people}</ul>`
    };
  }

  intro(state) {
    const app = this.app;
    const { step, total, title, category } = state.intro;
    const go = next => app.hostAction('intro-step', { step: next });
    const back = app.cluePlay.button('Back', 'btn-secondary', () => go(step - 1));
    back.disabled = step === 0;
    const isLast = step === total;
    const board = state.boardCount > 1 ? `Board ${state.boardNumber} of ${state.boardCount}` : 'Tonight’s board';
    return {
      progress: step ? `Category ${step} of ${total}` : '',
      speech: step ? category : title,
      actions: [
        back,
        app.cluePlay.button(isLast ? 'Show the board' : step ? 'Next category' : 'Show categories', 'btn-primary', () => go(step + 1)),
        ...(isLast ? [] : [app.cluePlay.button('Skip intro', 'btn-secondary', () => go(total + 1))])
      ],
      markup: step
        ? `<div class="category-card"><h1>${app.escapeHtml(category)}</h1></div>`
        : `<p class="show-kicker">${board}</p><h1 class="show-title">${app.escapeHtml(title)}</h1>`
    };
  }

  finished(state) {
    const app = this.app;
    const ranked = [...state.players].sort((left, right) => right.score - left.score);
    const place = player => ranked.findIndex(other => other.score === player.score) + 1;
    const winners = ranked.filter(player => place(player) === 1).map(player => player.name);
    const rows = ranked.map(player => `
      <li class="${place(player) === 1 ? 'is-winner' : ''} ${player.id === app.playerGame?.playerId ? 'is-me' : ''}">
        <span class="final-place">${place(player) === 1 ? '<i class="bi bi-trophy-fill" aria-hidden="true"></i><span class="visually-hidden">1</span>' : place(player)}</span>
        <span class="final-name">${app.escapeHtml(player.name)}</span><strong>${player.score}</strong>
      </li>`).join('');
    const heading = winners.length ? `${winners.join(' and ')} ${winners.length > 1 ? 'win' : 'wins'}!` : 'Thanks for playing';
    return {
      speech: heading,
      actions: [
        app.cluePlay.button('Back to board', 'btn-secondary', () => app.hostAction('finish-game', { finished: false })),
        app.cluePlay.button('Close game', 'btn-primary', () => app.endGame())
      ],
      markup: `<p class="show-kicker">Final scores</p><h1 class="show-title">${app.escapeHtml(heading)}</h1><ol class="final-scores">${rows}</ol>`
    };
  }

  // Presenters and clickers send arrow or page keys.
  handleKey(event) {
    const state = this.app.hostGame?.state;
    if (state?.phase !== 'intro' || event.repeat || document.querySelector('.modal.show, dialog[open]')) return;
    const change = { ArrowRight: 1, PageDown: 1, ArrowLeft: -1, PageUp: -1 }[event.key];
    if (!change || state.intro.step + change < 0) return;
    event.preventDefault();
    this.app.hostAction('intro-step', { step: state.intro.step + change });
  }
}

export { ShowStageController };