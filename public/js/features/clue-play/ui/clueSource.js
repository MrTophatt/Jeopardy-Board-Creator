// The Markdown of a clue. Older boards keep their picture, sound or video beside the text.
function clueSource(clue, field) {
  const text = clue[field] || '';
  if (!clue.mediaUrl || !clue.mediaType || clue.mediaType === 'none') {
    return text;
  }

  const extra = clue.mediaType === 'image'
    ? `![Clue image](${clue.mediaUrl})`
    : `{{${clue.mediaType}:${clue.mediaUrl}}}`;
  return `${text}\n\n${extra}`;
}

export { clueSource };