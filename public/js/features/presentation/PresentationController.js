import { ApiClient } from '../live-game/services/ApiClient.js';
import { GameService } from '../live-game/services/GameService.js';
import { LiveUpdates } from '../live-game/services/LiveUpdates.js';
import { MarkdownRenderer } from '../clue-play/ui/MarkdownRenderer.js';
import { clueSource } from '../clue-play/ui/clueSource.js';
import { categoryIdFrom, rowIndexFrom } from '../../shared/clueIds.js';
import { fitText } from '../../shared/ui/fitText.js';
import { ScreenWakeLock } from '../../shared/ui/ScreenWakeLock.js';

const POINTER_REST = 2000;
const LARGEST_NAME = 64;
const SMALLEST_NAME = 5;

function element(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// A second screen for the audience. It follows the game without the host's key, so the server never
// sends it an answer before the host reveals it.
class PresentationController {
  constructor() {
    this.pin = window.location.pathname.split('/')[1];
    this.main = document.querySelector('#present-main');
    this.board = document.querySelector('#present-board');
    this.scene = document.querySelector('#present-scene');
    this.footer = document.querySelector('#present-footer');
    this.games = new GameService(new ApiClient());
    this.markdown = new MarkdownRenderer({ getObjectUrl: async () => '' });
    this.state = null;
    this.sceneKey = null;

    new ResizeObserver(() => this.fit()).observe(this.main);
    this.scene.addEventListener('load', () => this.fit(), true);
    window.addEventListener('accessibilitychange', () => this.fit());
    this.hideRestingPointer();
    document.addEventListener('dblclick', () => this.toggleFullScreen());
    new ScreenWakeLock().enable();

    new LiveUpdates({
      openStream: signal => this.games.openStream(this.pin, { signal }),
      fetchState: () => this.games.getState(this.pin, { known: this.state }),
      onState: state => this.receive(state),
      onEnded: () => this.showEnded(),
      // The last picture stays up while the connection is restored.
      onConnection: () => {},
      onWake: () => {}
    }).start();
  }

  // Updates leave the board out when it did not change.
  receive(state) {
    if (this.state && state.updatedAt < this.state.updatedAt) return;
    this.state = { ...state, board: state.board || this.state?.board };
    this.renderFooter();
    this.renderMain();
  }

  renderMain() {
    const { state } = this;
    if (state.phase === 'lobby') {
      this.showScene('lobby', () => [element('p', 'show-kicker', 'PIN'), element('h1', 'present-big-pin', this.pin)]);
    } else if (state.phase === 'intro') {
      this.renderIntro();
    } else if (state.phase === 'finished') {
      this.renderFinalScores();
    } else if (state.selected && state.dailyDouble && !state.dailyDouble.ready) {
      this.renderDailyDouble();
    } else if (state.selected) {
      this.renderClue();
    } else {
      this.renderBoard();
    }
  }

  // Draws a scene once. Later updates of the same scene leave it alone, so videos keep playing.
  showScene(key, build) {
    if (key === this.sceneKey) return false;
    this.sceneKey = key;
    this.board.hidden = true;
    this.scene.hidden = false;
    this.scene.replaceChildren(...build());
    return true;
  }

  renderIntro() {
    const { step, title, category } = this.state.intro;
    this.showScene(`intro:${this.state.boardNumber}:${step}`, () => {
      if (!step) return [element('h1', 'show-title present-enter', title)];
      const card = element('div', 'category-card present-enter');
      card.append(element('h1', '', category));
      return [card];
    });
  }

  renderDailyDouble() {
    const { selected, dailyDouble, players } = this.state;
    this.showScene(`wager:${selected}`, () => [
      element('div', 'daily-double-title is-entering', 'Daily Double'),
      element('p', 'daily-double-status')
    ]);
    const player = players.find(item => item.id === dailyDouble.playerId);
    this.scene.querySelector('.daily-double-status').textContent = player
      ? [player.name, dailyDouble.wager].filter(value => value !== null).join(' · ')
      : '';
  }

  async renderClue() {
    const { selected, revealed, board } = this.state;
    const clue = board.categories.find(category => category.id === categoryIdFrom(selected))?.clues[rowIndexFrom(selected)];
    if (!clue) return;

    const question = clueSource(clue, 'clue');
    const answer = revealed ? clue.answer || '' : null;
    const key = JSON.stringify([selected, question, answer]);
    if (this.clueKey === key && this.sceneKey?.startsWith('clue:')) return;
    this.clueKey = key;
    const [questionMarkup, answerMarkup] = await Promise.all([
      this.markdown.render(question),
      answer === null ? null : this.markdown.render(answer)
    ]);
    // The host may have moved on while this was being prepared.
    if (this.clueKey !== key || this.state.selected !== selected || this.state.phase !== 'board') return;

    this.showScene(`clue:${selected}:${question}`, () => [this.cluePanel('play-question', questionMarkup)]);
    const questionPanel = this.scene.querySelector('.play-question');
    this.scene.querySelector('.play-answer')?.remove();
    questionPanel.classList.toggle('is-covered', answerMarkup !== null);
    if (answerMarkup !== null) {
      questionPanel.querySelectorAll('video, audio').forEach(media => media.pause());
      this.scene.append(this.cluePanel('play-answer', answerMarkup));
    }
    this.fit();
  }

  cluePanel(className, markup) {
    const panel = element('section', `clue-panel ${className}`);
    const content = element('div', 'clue-fit');
    content.innerHTML = markup;
    panel.append(content);
    return panel;
  }

  renderFinalScores() {
    const ranked = [...this.state.players].sort((left, right) => right.score - left.score);
    const key = `finished:${JSON.stringify(ranked.map(player => [player.id, player.score]))}`;
    this.showScene(key, () => {
      const list = element('ol', 'final-scores present-enter');
      list.classList.toggle('is-long', ranked.length > 8);
      ranked.forEach(player => {
        const place = ranked.findIndex(other => other.score === player.score) + 1;
        const row = element('li', place === 1 ? 'is-winner' : '');
        row.append(element('span', 'final-place', place), element('span', 'final-name', player.name), element('strong', '', player.score));
        list.append(row);
      });
      return [list];
    });
  }

  renderBoard() {
    this.sceneKey = null;
    this.clueKey = null;
    // Also stops a video that was playing in the clue.
    this.scene.replaceChildren();
    this.scene.hidden = true;
    this.board.hidden = false;

    const { board, used } = this.state;
    const key = JSON.stringify([board, used]);
    if (key === this.boardKey) return;
    this.boardKey = key;
    this.board.style.setProperty('--category-count', board.categories.length);
    this.board.style.setProperty('--row-count', board.points.length);
    this.board.style.setProperty('--digits', Math.max(3, ...board.points.map(value => String(value).length)));
    this.board.replaceChildren(
      ...board.categories.map((category, index) => {
        const header = element('div', 'category-header');
        header.append(element('span', 'category-name', category.name || `Category ${index + 1}`));
        return header;
      }),
      ...board.points.flatMap((value, row) => board.categories.map(category => {
        const tile = element('div', 'clue-tile');
        tile.classList.toggle('is-used', used.includes(`${category.id}:${row}`));
        tile.append(element('span', 'clue-points', value));
        return tile;
      }))
    );
    this.fit();
  }

  renderFooter() {
    const { phase, players } = this.state;
    this.footer.hidden = phase === 'finished';
    document.querySelector('#present-pin').hidden = phase === 'lobby';
    document.querySelector('#present-pin strong').textContent = this.pin;

    const key = JSON.stringify(players.map(player => [player.id, player.name, player.score]));
    if (key === this.playersKey) return;
    this.playersKey = key;
    const rows = Math.max(1, Math.ceil(players.length / 10));
    const list = document.querySelector('#present-players');
    list.style.setProperty('--columns', Math.max(1, Math.ceil(players.length / rows)));
    list.classList.toggle('is-crowded', players.length > 6);
    list.replaceChildren(...players.map(player => {
      const item = element('li', '');
      item.append(element('span', 'present-name', player.name), element('strong', '', player.score));
      return item;
    }));
  }

  fit() {
    this.scene.querySelectorAll('.clue-fit').forEach(content => fitText(content, content.parentElement));
    if (!this.board.hidden) this.fitNames();
  }

  // All category names share the largest size at which every one of them fits.
  fitNames() {
    const names = [...this.board.querySelectorAll('.category-name')];
    if (!names.length) return;
    const fits = size => {
      this.board.style.setProperty('--name-size', `${size}px`);
      return names.every(name => name.scrollWidth <= name.clientWidth && name.offsetHeight <= name.parentElement.clientHeight - 6);
    };
    // One very long word is broken up, rather than making every name tiny.
    const readable = Math.max(SMALLEST_NAME, names[0].clientWidth / 8.5);
    this.board.classList.remove('breaks-words');
    this.board.classList.toggle('breaks-words', !fits(readable));
    let low = SMALLEST_NAME;
    let high = LARGEST_NAME;
    while (high - low > 0.5) {
      const middle = (low + high) / 2;
      if (fits(middle)) low = middle;
      else high = middle;
    }
    fits(low);
  }

  showEnded() {
    this.footer.hidden = true;
    this.showScene('ended', () => [element('h1', 'show-title present-ended', 'This game has ended')]);
  }

  hideRestingPointer() {
    let timer;
    const rest = () => document.body.classList.add('is-pointer-resting');
    document.addEventListener('pointermove', () => {
      document.body.classList.remove('is-pointer-resting');
      window.clearTimeout(timer);
      timer = window.setTimeout(rest, POINTER_REST);
    });
    timer = window.setTimeout(rest, POINTER_REST);
  }

  toggleFullScreen() {
    const change = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.();
    change?.catch(() => {});
  }
}

export { PresentationController };