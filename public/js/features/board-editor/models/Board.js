function createId() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') {
    return window.crypto.randomUUID();
  }

  return `category-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function emptyClue() {
  return {
    clue: '',
    answer: '',
    mediaType: 'none',
    mediaUrl: ''
  };
}

// Larger boards from before keep what they have.
const MAX_CATEGORIES = 11;
const MAX_ROWS = 10;

class Board {
  constructor(data = {}) {
    const points = Array.isArray(data.points) && data.points.length
      ? data.points.map(Number)
      : [100, 200, 300, 400, 500];

    const categories = Array.isArray(data.categories) && data.categories.length
      ? data.categories
      : Array.from({ length: 5 }, () => ({}));

    this.title = data.title || '';
    this.points = points;
    this.rowIds = Array.isArray(data.rowIds) && data.rowIds.length === points.length
      ? [...data.rowIds]
      : points.map(() => createId());
    this.categories = categories.map(category => this.normalizeCategory(category));
    this.sortRowsByPoints();
  }

  normalizeCategory(category) {
    const clues = Array.isArray(category.clues) ? category.clues : [];

    return {
      id: category.id || createId(),
      name: category.name || '',
      clues: this.points.map((_, index) => ({
        ...emptyClue(),
        ...(clues[index] || {})
      }))
    };
  }

  static createDefault() {
    return new Board({});
  }

  static fromJSON(data) {
    return new Board(data);
  }

  get canAddCategory() {
    return this.categories.length < MAX_CATEGORIES;
  }

  get canAddRow() {
    return this.points.length < MAX_ROWS;
  }

  addCategory() {
    if (!this.canAddCategory) return;
    this.categories.push(this.normalizeCategory({}));
  }

  insertCategory(index) {
    if (!this.canAddCategory) return;
    this.addCategory();
    this.moveCategory(this.categories.length - 1, index);
  }

  // The points stay in order, so the rows below a new row move on to the next value.
  insertRow(index) {
    if (!this.canAddRow) return;
    this.addRow();
    this.moveRowContents(this.points.length - 1, index);
  }

  // Continue in the same steps: 200, 400 is followed by 600.
  addRow() {
    if (!this.canAddRow) return;
    const lastValue = this.points[this.points.length - 1] || 0;
    const step = lastValue - (this.points[this.points.length - 2] ?? NaN);
    this.points.push(lastValue + (step > 0 ? step : 100));
    this.rowIds.push(createId());
    this.categories.forEach(category => category.clues.push(emptyClue()));
  }

  removeRow(rowIndex) {
    if (this.points.length <= 1) {
      return;
    }

    this.points.splice(rowIndex, 1);
    this.rowIds.splice(rowIndex, 1);
    this.categories.forEach(category => category.clues.splice(rowIndex, 1));
  }

  removeCategory(categoryId) {
    if (this.categories.length <= 1) {
      return;
    }

    this.categories = this.categories.filter(category => category.id !== categoryId);
  }

  setCategoryName(categoryId, name) {
    const category = this.getCategory(categoryId);
    category.name = name;
  }

  setPointValue(rowIndex, value) {
    this.points[rowIndex] = Number(value) || 0;
    this.sortRowsByPoints();
  }

  setClue(categoryId, rowIndex, clue) {
    const category = this.getCategory(categoryId);
    category.clues[rowIndex] = {
      ...emptyClue(),
      ...clue
    };
  }

  getCategory(categoryId) {
    const category = this.categories.find(item => item.id === categoryId);
    if (!category) {
      throw new Error('This category is no longer on the board.');
    }

    return category;
  }

  moveCategory(fromIndex, toIndex) {
    if (!this.isIndexValid(fromIndex, this.categories.length)) {
      return;
    }
    if (!this.isIndexValid(toIndex, this.categories.length)) {
      return;
    }

    const [category] = this.categories.splice(fromIndex, 1);
    this.categories.splice(toIndex, 0, category);
  }

  moveRow(fromIndex, toIndex) {
    this.moveRowContents(fromIndex, toIndex);
  }

  moveRowContents(fromIndex, toIndex) {
    if (!this.isIndexValid(fromIndex, this.rowIds.length)) {
      return;
    }
    if (!this.isIndexValid(toIndex, this.rowIds.length)) {
      return;
    }

    const [rowId] = this.rowIds.splice(fromIndex, 1);
    this.rowIds.splice(toIndex, 0, rowId);
    this.categories.forEach(category => {
      const [clue] = category.clues.splice(fromIndex, 1);
      category.clues.splice(toIndex, 0, clue);
    });
  }

  sortRowsByPoints() {
    const order = this.points.map((_, index) => index).sort((leftIndex, rightIndex) => {
      return this.points[leftIndex] - this.points[rightIndex];
    });

    const alreadySorted = order.every((index, sortedIndex) => index === sortedIndex);
    if (alreadySorted) {
      return;
    }

    this.points = order.map(index => this.points[index]);
    this.rowIds = order.map(index => this.rowIds[index]);
    this.categories.forEach(category => {
      category.clues = order.map(index => category.clues[index]);
    });
  }

  clueId(categoryId, rowIndex) {
    return `${categoryId}:${rowIndex}`;
  }

  toJSON() {
    return JSON.parse(JSON.stringify({
      title: this.title,
      points: this.points,
      rowIds: this.rowIds,
      categories: this.categories
    }));
  }

  isIndexValid(index, length) {
    return Number.isInteger(index) && index >= 0 && index < length;
  }
}

export { Board, MAX_CATEGORIES, MAX_ROWS };