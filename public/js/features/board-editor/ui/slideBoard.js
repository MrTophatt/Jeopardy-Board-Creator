import { accessibility } from '../../../shared/ui/Accessibility.js';

let finishCurrent = null;

// Run change(), then slide the old board out while the new one comes in.
// direction is 1 when the new board is later in the folder, or -1 when it is earlier.
function slideBoard(frame, direction, change) {
  finishCurrent?.();
  if (accessibility.reducesMotion) {
    change();
    return;
  }

  const workspace = frame.parentElement;
  const viewport = frame.querySelector('.board-viewport');
  const old = frame.cloneNode(true);
  // Copies of inputs lose what was typed.
  const typed = frame.querySelectorAll('input, textarea');
  old.querySelectorAll('input, textarea').forEach((input, index) => { input.value = typed[index].value; });
  old.querySelectorAll('[id]').forEach(element => element.removeAttribute('id'));
  old.inert = true;
  old.setAttribute('aria-hidden', 'true');
  const area = workspace.getBoundingClientRect();
  const place = frame.getBoundingClientRect();
  Object.assign(old.style, {
    position: 'absolute',
    left: `${place.left - area.left}px`,
    top: `${place.top - area.top}px`,
    width: `${place.width}px`,
    height: `${place.height}px`
  });
  const { scrollLeft, scrollTop } = viewport;

  workspace.classList.add('is-sliding');
  workspace.append(old);
  old.querySelector('.board-viewport').scrollTo({ left: scrollLeft, top: scrollTop, behavior: 'instant' });
  change();

  const distance = workspace.clientWidth * direction;
  const timing = { duration: 380, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'both' };
  const animations = [
    old.animate([{ transform: 'none' }, { transform: `translateX(${-distance}px)` }], timing),
    frame.animate([{ transform: `translateX(${distance}px)` }, { transform: 'none' }], timing)
  ];
  const finish = () => {
    if (finishCurrent !== finish) return;
    finishCurrent = null;
    animations.forEach(animation => animation.cancel());
    old.remove();
    workspace.classList.remove('is-sliding');
  };
  finishCurrent = finish;
  animations[1].onfinish = finish;
}

export { slideBoard };