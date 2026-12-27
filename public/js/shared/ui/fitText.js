const SMALLEST = 18;
const SMALLEST_IMAGE = 90;

function limitImages(element, height) {
  element.querySelectorAll('.clue-rich-text').forEach(content => {
    if (height) content.style.setProperty('--image-max-height', `${height}px`);
    else content.style.removeProperty('--image-max-height');
  });
}

// Use the largest text that fits the box, then shrink images if they still do not fit. Longer content scrolls instead of becoming unreadable.
function fitText(element, box) {
  if (!box.clientHeight || !box.clientWidth) return;
  const scale = Number(document.documentElement.dataset.text || 100) / 100;
  const style = getComputedStyle(box);
  const width = box.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const siblings = [...box.children].filter(child => child !== element)
    .reduce((total, child) => total + child.offsetHeight, 0);
  const height = box.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom) - siblings;
  const smallest = SMALLEST * scale;
  let low = smallest;
  let high = Math.max(smallest, Math.min(84, box.clientWidth / 11) * scale);

  const isInside = () => element.scrollHeight <= height && element.scrollWidth <= Math.ceil(width);
  const fits = size => {
    element.style.fontSize = `${size}px`;
    return isInside();
  };
  limitImages(element, null);
  if (fits(high)) return;
  while (high - low > 1) {
    const middle = (low + high) / 2;
    if (fits(middle)) low = middle;
    else high = middle;
  }
  element.style.fontSize = `${low}px`;
  if (isInside()) return;

  const tallest = Math.max(0, ...[...element.querySelectorAll('img')].map(image => image.offsetHeight));
  if (tallest <= SMALLEST_IMAGE) return;
  let small = SMALLEST_IMAGE;
  let large = tallest;
  while (large - small > 2) {
    const middle = (small + large) / 2;
    limitImages(element, middle);
    if (isInside()) small = middle;
    else large = middle;
  }
  limitImages(element, small);
}

export { fitText };