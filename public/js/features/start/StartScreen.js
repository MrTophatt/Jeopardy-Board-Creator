import { BoardLibraryService } from '../../shared/services/BoardLibraryService.js';

// The home page, with a way back to the last board.
class StartScreen {
  constructor() {
    const library = new BoardLibraryService();
    const record = library.get(library.getActiveBoardId()) || library.list()[0];
    const title = record?.board.title?.trim();
    if (!title) return;
    const link = document.querySelector('#start-continue');
    link.href = `/?${new URLSearchParams({ board: record.id })}`;
    link.textContent = `Continue editing “${title}”`;
    link.insertAdjacentHTML('beforeend', ' <i class="bi bi-arrow-right" aria-hidden="true"></i>');
    link.classList.remove('d-none');
  }
}

export { StartScreen };