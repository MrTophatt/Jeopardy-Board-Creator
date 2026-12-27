const { randomInt } = require('crypto');

function shuffle(items) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const other = randomInt(index + 1);
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

// Spread random Daily Doubles over the categories, and skip empty tiles when there are enough others.
function randomTiles(board, count) {
  const columns = shuffle(board.categories).map(category => {
    const tiles = category.clues.map((clue, row) => ({
      id: `${category.id}:${row}`,
      filled: Boolean(clue.clue || clue.answer || clue.mediaUrl)
    }));
    return shuffle(tiles).sort((left, right) => Number(right.filled) - Number(left.filled));
  });

  const order = [];
  const depth = Math.max(0, ...columns.map(column => column.length));
  for (let round = 0; round < depth; round += 1) {
    columns.forEach(column => { if (column[round]) order.push(column[round]); });
  }
  order.sort((left, right) => Number(right.filled) - Number(left.filled));
  return order.slice(0, count).map(tile => tile.id);
}

function placedTiles(board) {
  return board.categories.flatMap(category => category.clues
    .map((clue, row) => clue.dailyDouble ? `${category.id}:${row}` : null)
    .filter(Boolean));
}

function chooseDailyDoubles(board, settings) {
  if (settings.dailyDoubles === 'none') return new Set();
  return new Set(settings.dailyDoubles === 'random'
    ? randomTiles(board, settings.dailyDoubleCount)
    : placedTiles(board));
}

module.exports = { chooseDailyDoubles };