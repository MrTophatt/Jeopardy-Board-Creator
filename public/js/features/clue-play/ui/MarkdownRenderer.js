import { marked } from '/vendor/marked/marked.esm.js';
import DOMPurify from '/vendor/dompurify/purify.es.mjs';
import { applyImageLayout, updateImageAspect } from './ImageLayout.js';

document.addEventListener('load', event => {
  if (event.target instanceof HTMLImageElement && event.target.classList.contains('clue-image')) updateImageAspect(event.target);
}, true);

const YOUTUBE_ADDRESS = /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\/[^\s<]+$/i;
const safeMediaUrls = new Set();
const dataUrlObjects = new Map();

// Keep generated local media links when sanitizing Markdown output.
DOMPurify.addHook('uponSanitizeAttribute', (element, attribute) => {
  const mediaElement = ['IMG', 'VIDEO', 'AUDIO'].includes(element.nodeName);
  if (mediaElement && attribute.attrName === 'src' && safeMediaUrls.has(attribute.attrValue)) {
    attribute.forceKeepAttr = true;
  }
});

function escapeAttribute(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function youtubeId(value) {
  try {
    const url = new URL(value.trim());
    let id = '';

    if (url.hostname === 'youtu.be' || url.hostname.endsWith('.youtu.be')) {
      id = url.pathname.split('/').filter(Boolean)[0] || '';
    } else if (url.hostname.includes('youtube.com')) {
      id = url.searchParams.get('v') || url.pathname.split('/').filter(Boolean).pop() || '';
    }

    return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : '';
  } catch (error) {
    return '';
  }
}

class MarkdownRenderer {
  constructor(mediaAssets) {
    this.mediaAssets = mediaAssets;
  }

  async render(source = '') {
    let markdown = String(source);
    markdown = await this.resolveLocalMedia(markdown);
    markdown = this.embedYoutubeLinks(markdown);
    markdown = markdown.replace(/\{\{(youtube|video|audio):([\s\S]*?)\}\}/g, (_match, type, value) => {
      if (type === 'youtube') {
        const id = youtubeId(value);
        if (!id) {
          return '';
        }

        return `<div class="media-embed"><iframe src="https://www.youtube-nocookie.com/embed/${id}" title="YouTube video" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe></div>`;
      }

      const url = this.validMediaUrl(value, type);
      if (!url) {
        return '';
      }

      const safeUrl = escapeAttribute(url);
      const element = type === 'audio' ? 'audio' : 'video';
      return `<div class="media-embed"><${element} controls src="${safeUrl}"></${element}></div>`;
    });

    const html = marked.parse(markdown, { gfm: true, breaks: true });
    const sanitized = DOMPurify.sanitize(html, {
      ADD_TAGS: ['iframe', 'video', 'audio'],
      ADD_ATTR: ['allow', 'allowfullscreen', 'controls']
    });
    if (!sanitized.trim()) return '';
    const template = document.createElement('template');
    template.innerHTML = sanitized;
    template.content.querySelectorAll('img').forEach(image => applyImageLayout(image));
    const wrapper = document.createElement('div');
    wrapper.className = 'clue-rich-text';
    if (template.content.querySelector('.clue-image-wrap')) wrapper.classList.add('has-wrapped-images');
    wrapper.append(template.content);
    return wrapper.outerHTML;
  }

  async resolveLocalMedia(markdown) {
    const localMedia = [...markdown.matchAll(/jeopardy-media:\/\/([a-zA-Z0-9_-]+)/g)];
    for (const match of localMedia) {
      let objectUrl = '';
      try {
        objectUrl = await this.mediaAssets.getObjectUrl(match[1]);
      } catch (error) {
        objectUrl = '';
      }
      if (objectUrl) {
        safeMediaUrls.add(objectUrl);
        markdown = markdown.replaceAll(match[0], objectUrl);
      } else {
        markdown = markdown.replaceAll(match[0], '');
      }
    }

    const embeddedFiles = [...markdown.matchAll(/data:(?:image|video|audio)\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g)];
    for (const match of embeddedFiles) {
      let objectUrl = '';
      try {
        objectUrl = await this.objectUrlForData(match[0]);
      } catch (error) {
        objectUrl = '';
      }
      markdown = markdown.replaceAll(match[0], objectUrl);
    }

    return markdown;
  }

  async objectUrlForData(dataUrl) {
    if (dataUrlObjects.has(dataUrl)) {
      return dataUrlObjects.get(dataUrl);
    }

    const response = await fetch(dataUrl);
    const objectUrl = URL.createObjectURL(await response.blob());
    dataUrlObjects.set(dataUrl, objectUrl);
    safeMediaUrls.add(objectUrl);
    return objectUrl;
  }

  validMediaUrl(value, type) {
    try {
      const url = new URL(value.trim(), window.location.origin);
      const isWebUrl = ['http:', 'https:'].includes(url.protocol);
      const isLocalFile = url.protocol === 'blob:' && safeMediaUrls.has(url.href);
      return isWebUrl || isLocalFile ? url.href : '';
    } catch (error) {
      return '';
    }
  }

  embedYoutubeLinks(markdown) {
    let fenceCharacter = '';
    return markdown.split('\n').map(line => {
      const fence = /^\s*(```+|~~~+)/.exec(line);
      if (fence) {
        const nextCharacter = fence[1][0];
        if (!fenceCharacter) {
          fenceCharacter = nextCharacter;
        } else if (fenceCharacter === nextCharacter) {
          fenceCharacter = '';
        }
        return line;
      }

      if (fenceCharacter) {
        return line;
      }

      return YOUTUBE_ADDRESS.test(line.trim()) ? `{{youtube:${line.trim()}}}` : line;
    }).join('\n');
  }
}

export { MarkdownRenderer, YOUTUBE_ADDRESS, youtubeId };