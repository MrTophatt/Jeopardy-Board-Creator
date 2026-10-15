class BoardFileService {
  download(board) {
    const blob = new Blob([JSON.stringify(board, null, 2)], {
      type: 'application/json'
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${this.createFileName(board.title)}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  read(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.addEventListener('load', () => {
        try {
          const board = JSON.parse(reader.result);
          if (!Array.isArray(board.categories) || !Array.isArray(board.points)) {
            throw new Error('That file does not contain a board.');
          }
          resolve(board);
        } catch (error) {
          reject(error);
        }
      });
      reader.addEventListener('error', () => reject(new Error('Could not read that file.')));
      reader.readAsText(file);
    });
  }

  createFileName(title = '') {
    return String(title || 'jeopardy-board')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'jeopardy-board';
  }
}

export { BoardFileService };