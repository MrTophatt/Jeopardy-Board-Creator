// Tells the browser what a page may load. Only script files from this site run, so script that
// slips into a clue does nothing. Never add 'unsafe-inline' or another website to script-src.
const CONTENT_POLICY = Object.entries({
  'default-src': "'self'",
  'script-src': "'self'",
  'script-src-attr': "'none'",
  // Picture widths and Bootstrap use style attributes.
  'style-src': "'self' 'unsafe-inline'",
  // Boards can link pictures, sound and video from any website, or hold them as data.
  'img-src': "'self' data: blob: https: http:",
  'media-src': "'self' data: blob: https: http:",
  // Imported boards are unpacked with fetch('data:...').
  'connect-src': "'self' data:",
  'font-src': "'self' data:",
  'frame-src': 'https://www.youtube-nocookie.com https://www.youtube.com',
  'object-src': "'none'",
  'base-uri': "'none'",
  'form-action': "'self'",
  'frame-ancestors': "'self'"
}).map(([name, value]) => `${name} ${value}`).join('; ');

module.exports = { CONTENT_POLICY };