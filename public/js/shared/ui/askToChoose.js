// A small dialog with a few clearly named choices. Resolves to the chosen value, or null when it is closed.
function askToChoose({ title, text, choices }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'site-dialog';
  dialog.setAttribute('aria-label', title);
  dialog.innerHTML = `
    <form method="dialog">
      <header class="site-dialog-header"><h2></h2><button class="btn-close" type="submit" aria-label="Close"></button></header>
      <p></p>
      <div class="d-grid gap-2"></div>
    </form>`;
  dialog.querySelector('h2').textContent = title;
  dialog.querySelector('p').textContent = text;
  dialog.querySelector('.d-grid').append(...choices.map(({ label, value, className, icon }) => {
    const button = document.createElement('button');
    button.type = 'submit';
    button.value = value;
    button.className = `btn ${className}`;
    if (icon) button.innerHTML = `<i class="bi ${icon}" aria-hidden="true"></i>`;
    button.append(label);
    return button;
  }));
  document.body.append(dialog);
  dialog.showModal();
  return new Promise(resolve => {
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(dialog.returnValue || null);
    });
  });
}

export { askToChoose };