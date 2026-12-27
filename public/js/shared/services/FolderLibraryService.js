// Ordered groups of saved boards. A board is in one folder at most, like a file.
class FolderLibraryService {
  constructor(library, key = 'jeopardy-board-folders', orderKey = 'jeopardy-board-order') {
    this.library = library;
    this.key = key;
    this.orderKey = orderKey;
  }

  list() {
    let folders = [];
    try {
      folders = JSON.parse(window.localStorage.getItem(this.key) || '[]');
    } catch (error) {
      console.warn('Could not read the board folders.', error);
    }
    const boardIds = new Set(this.library.list().map(record => record.id));
    return (Array.isArray(folders) ? folders : [])
      .filter(folder => folder?.id && Array.isArray(folder.boardIds))
      .map(folder => ({ ...folder, boardIds: folder.boardIds.filter(id => boardIds.has(id)) }));
  }

  get(folderId) {
    return this.list().find(folder => folder.id === folderId) || null;
  }

  folderOf(boardId) {
    return this.list().find(folder => folder.boardIds.includes(boardId)) || null;
  }

  boards(folderId) {
    return (this.get(folderId)?.boardIds || []).map(id => this.library.get(id)).filter(Boolean);
  }

  create(name) {
    const folder = { id: this.library.createId(), name: name.trim() || 'New folder', boardIds: [] };
    this.write([...this.list(), folder]);
    return folder.id;
  }

  rename(folderId, name) {
    this.change(folderId, folder => { folder.name = name.trim() || folder.name; });
  }

  setCollapsed(folderId, isCollapsed) {
    this.change(folderId, folder => { folder.isCollapsed = isCollapsed; });
  }

  // Deleting a folder keeps its boards.
  delete(folderId) {
    this.write(this.list().filter(folder => folder.id !== folderId));
  }

  // Boards outside folders, in the order they were arranged. New boards come first.
  looseBoards() {
    const filed = new Set(this.list().flatMap(folder => folder.boardIds));
    let order = [];
    try {
      order = JSON.parse(window.localStorage.getItem(this.orderKey) || '[]');
    } catch (error) {
      console.warn('Could not read the board order.', error);
    }
    const place = id => (Array.isArray(order) ? order.indexOf(id) : -1);
    return this.library.list()
      .filter(record => !filed.has(record.id))
      .sort((left, right) => place(left.id) - place(right.id));
  }

  // Put a board in a folder, or outside every folder when folderId is null.
  // It goes in front of the board beforeId, or last without one.
  moveBoard(boardId, folderId, beforeId = null) {
    const insert = ids => {
      const next = ids.filter(id => id !== boardId);
      const index = next.indexOf(beforeId);
      next.splice(index === -1 ? next.length : index, 0, boardId);
      return next;
    };
    const loose = folderId ? null : insert(this.looseBoards().map(record => record.id));
    const folders = this.list().map(folder => ({
      ...folder,
      boardIds: folder.id === folderId ? insert(folder.boardIds) : folder.boardIds.filter(id => id !== boardId)
    }));
    this.write(folders);
    if (loose) window.localStorage.setItem(this.orderKey, JSON.stringify(loose));
  }

  // Two boards dropped on each other become a folder.
  combine(targetId, boardId, name) {
    const folderId = this.create(name);
    this.moveBoard(targetId, folderId);
    this.moveBoard(boardId, folderId);
    return folderId;
  }

  moveFolder(folderId, beforeId = null) {
    const folders = this.list();
    const folder = folders.find(item => item.id === folderId);
    if (!folder) return;
    const next = folders.filter(item => item !== folder);
    const index = next.findIndex(item => item.id === beforeId);
    next.splice(index === -1 ? next.length : index, 0, folder);
    this.write(next);
  }

  change(folderId, update) {
    const folders = this.list();
    const folder = folders.find(item => item.id === folderId);
    if (!folder) return;
    update(folder);
    this.write(folders);
  }

  write(folders) {
    window.localStorage.setItem(this.key, JSON.stringify(folders));
  }
}

export { FolderLibraryService };