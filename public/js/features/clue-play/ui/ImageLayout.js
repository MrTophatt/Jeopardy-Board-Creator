import { marked } from '/vendor/marked/marked.esm.js';

function settingsFor(value = {}) {
  const width = Number(value.width);
  const align = ['left', 'center', 'right'].includes(value.align) ? value.align : 'center';
  return {
    width: value.width !== null && value.width !== '' && Number.isInteger(width) && width >= 10 && width <= 100 ? width : null,
    align,
    wrap: align !== 'center' && (value.wrap === true || value.wrap === 'true'),
  };
}

function escapeAttribute(value) {
  return String(value || '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

// Walk actual Markdown tokens so code samples and duplicate URLs stay distinct.
function findImages(source = '') {
  source = String(source);
  if (!/!\[|<img/i.test(source)) return [];
  const images = [];
  let cursor = 0;
  let suppressed = 0;
  function locate(raw) {
    if (!raw) return null;
    const exact = source.indexOf(raw, cursor);
    if (exact !== -1) return { start: exact, end: exact + raw.length };
    // Blockquotes and lists remove their line prefixes when tokenizing children.
    const lines = raw.split('\n');
    let position = cursor;
    let start = null;
    for (const line of lines) {
      if (!line) continue;
      const found = source.indexOf(line, position);
      if (found === -1) return null;
      if (start === null) start = found;
      position = found + line.length;
    }
    return start === null ? null : { start, end: position };
  }
  function htmlImages(raw, offset) {
    const tags = /<!--[\s\S]*?-->|<(pre|code|script|style)\b[^>]*>[\s\S]*?<\/\1\s*>|<\/?(?:pre|code|script|style)\b[^>]*>|<img\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
    for (const match of raw.matchAll(tags)) {
      if (/^<\/(?:pre|code|script|style)\b/i.test(match[0])) {
        suppressed = Math.max(0, suppressed - 1);
      } else if (/^<(?:pre|code|script|style)\b/i.test(match[0])) {
        if (!/<\/(?:pre|code|script|style)\s*>$/i.test(match[0])) suppressed += 1;
      } else if (/^<img\b/i.test(match[0]) && !suppressed) {
        const template = document.createElement('template');
        template.innerHTML = match[0];
        const img = template.content.querySelector('img');
        if (!img) continue;
        images.push({
          start: offset + match.index, end: offset + match.index + match[0].length,
          raw: match[0], src: img.getAttribute('src') || '', alt: img.getAttribute('alt') || '', title: img.getAttribute('title') || '',
          ...settingsFor({ width: img.getAttribute('data-image-width'), align: img.getAttribute('data-image-align'), wrap: img.getAttribute('data-image-wrap') }),
        });
      }
    }
  }
  function walk(tokens) {
    for (const token of tokens || []) {
      const range = locate(token.raw);
      if (token.type === 'image') {
        if (range && !suppressed) images.push({ ...range, raw: source.slice(range.start, range.end), src: token.href, alt: token.text, title: token.title || '', ...settingsFor() });
      } else if (token.type === 'html') {
        if (range) htmlImages(source.slice(range.start, range.end), range.start);
      } else if (!['code', 'codespan'].includes(token.type)) {
        if (token.type === 'table') {
          token.header.forEach(cell => walk(cell.tokens));
          token.rows.forEach(row => row.forEach(cell => walk(cell.tokens)));
        } else if (token.items) {
          walk(token.items);
        } else if (token.tokens) {
          walk(token.tokens);
        }
      }
      if (range) cursor = Math.max(cursor, range.end);
    }
  }
  walk(marked.lexer(source, { gfm: true }));
  return images.sort((left, right) => left.start - right.start);
}

function imageMarkup(image) {
  const layout = settingsFor(image);
  const attrs = [
    `src="${escapeAttribute(image.src)}"`, `alt="${escapeAttribute(image.alt)}"`,
    `data-image-align="${layout.align}"`, `data-image-wrap="${layout.wrap}"`,
  ];
  if (image.title) attrs.push(`title="${escapeAttribute(image.title)}"`);
  if (layout.width !== null) attrs.push(`data-image-width="${layout.width}"`);
  return `<img ${attrs.join(' ')}>`;
}

function updateImageAspect(image) {
  if (image.naturalWidth > 0 && image.naturalHeight > 0) {
    image.style.setProperty('--image-aspect', String(image.naturalWidth / image.naturalHeight));
  }
}

function applyImageLayout(image) {
  const layout = settingsFor({ width: image.getAttribute('data-image-width'), align: image.getAttribute('data-image-align'), wrap: image.getAttribute('data-image-wrap') });
  for (const attr of ['style', 'width', 'height', 'align', 'srcset', 'sizes']) image.removeAttribute(attr);
  image.className = `clue-image clue-image-align-${layout.align}`;
  image.dataset.imageAlign = layout.align;
  image.dataset.imageWrap = String(layout.wrap);
  if (layout.width === null) image.removeAttribute('data-image-width');
  else {
    image.dataset.imageWidth = String(layout.width);
    image.classList.add('clue-image-sized');
    image.style.setProperty('--image-width', `${layout.width}%`);
  }
  if (layout.wrap) image.classList.add('clue-image-wrap');
  updateImageAspect(image);
  return layout;
}

export { findImages, imageMarkup, applyImageLayout, updateImageAspect };