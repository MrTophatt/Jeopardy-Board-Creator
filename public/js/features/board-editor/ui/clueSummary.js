const MEDIA = [
  ['bi-image', /!\[[^\]]*\]\(|<img\b/i],
  ['bi-play-btn', /\{\{(?:video|youtube):|<video\b|^\s*https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\/\S+\s*$/im],
  ['bi-volume-up', /\{\{audio:|<audio\b/i]
];

const MEDIA_NAMES = { 'bi-image': 'Picture', 'bi-play-btn': 'Video', 'bi-volume-up': 'Sound' };

// The words of a clue without Markdown signs, media or HTML.
function plainText(source = '') {
  const template = document.createElement('template');
  template.innerHTML = source
    .replace(/\{\{(?:youtube|video|audio):[\s\S]*?\}\}/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<(?=[^a-z/!])/gi, '&lt;');
  return template.content.textContent
    .replace(/^\s*https?:\/\/\S+\s*$/gm, ' ')
    .replace(/^\s*(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/(^|\W)[*_](\S(?:.*?\S)?)[*_](?=\W|$)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

// What the board shows about a clue: how far it is, its question, and which media it has.
function clueSummary(clue) {
  const hasQuestion = Boolean(clue.clue?.trim() || clue.mediaUrl);
  const hasAnswer = Boolean(clue.answer?.trim());
  const [state, label] = hasQuestion && hasAnswer
    ? ['is-complete', 'Ready']
    : hasQuestion || hasAnswer
      ? ['is-partial', hasQuestion ? 'No answer' : 'No question']
      : ['is-empty', 'Empty'];
  const media = MEDIA.filter(([, pattern]) => pattern.test(clue.clue || '')).map(([icon]) => icon);
  if (clue.mediaUrl && !media.length) media.push(clue.mediaType === 'audio' ? 'bi-volume-up' : 'bi-play-btn');
  // A clue of only a picture, video or sound says so.
  const text = plainText(clue.clue) || media.map((icon) => MEDIA_NAMES[icon]).join(', ');
  return { state, label, media, text };
}

export { clueSummary };