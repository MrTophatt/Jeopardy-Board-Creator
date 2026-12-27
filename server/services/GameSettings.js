// As many score cards as fit on one screen beside the board.
const MAX_PLAYERS = 30;

const DEFAULT_SETTINGS = {
  showIntro: true,
  playerLimit: MAX_PLAYERS,
  allowSpectators: true,
  lateJoin: 'play',
  dailyDoubles: 'board',
  dailyDoubleCount: 2
};

const pick = (value, choices, fallback) => choices.includes(value) ? value : fallback;
const flag = (value, fallback) => typeof value === 'boolean' ? value : fallback;

function whole(value, low, high, fallback) {
  const number = Number(value);
  return Number.isInteger(number) && number >= low && number <= high ? number : fallback;
}

// Apply only known options with valid values, keeping the current value for anything else.
function mergeSettings(current, changes) {
  const next = { ...DEFAULT_SETTINGS, ...current };
  const input = changes && typeof changes === 'object' ? changes : {};
  return {
    showIntro: flag(input.showIntro, next.showIntro),
    playerLimit: whole(input.playerLimit, 1, MAX_PLAYERS, next.playerLimit),
    allowSpectators: flag(input.allowSpectators, next.allowSpectators),
    lateJoin: pick(input.lateJoin, ['play', 'watch'], next.lateJoin),
    dailyDoubles: pick(input.dailyDoubles, ['board', 'random', 'none'], next.dailyDoubles),
    dailyDoubleCount: whole(input.dailyDoubleCount, 1, 500, next.dailyDoubleCount)
  };
}

module.exports = { mergeSettings };