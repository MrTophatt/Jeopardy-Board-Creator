// A small dialog that asks for one line of text. Resolves to null when it is closed.
function askForText({ title, label, value = '', action = 'Save' }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'site-dialog';
  dialog.innerHTML = `
    <form method="dialog">
      <header class="site-dialog-header"><h2></h2><button class="btn-close" type="submit" formnovalidate aria-label="Close"></button></header>
      <label class="form-label" for="ask-text"></label>
      <input class="form-control" id="ask-text" maxlength="60" required>
      <footer class="site-dialog-footer"><button class="btn btn-primary" type="submit" value="ok"></button></footer>
    </form>`;
  dialog.querySelector('h2').textContent = title;
  dialog.querySelector('label').textContent = label;
  dialog.setAttribute('aria-label', title);
  const input = dialog.querySelector('input');
  input.value = value;
  dialog.querySelector('[value="ok"]').textContent = action;
  // Enter would press the first button in the form, which is Close.
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      dialog.querySelector('[value="ok"]').click();
    }
  });
  document.body.append(dialog);
  dialog.showModal();
  input.select();
  return new Promise(resolve => {
    dialog.addEventListener('close', () => {
      const text = input.value.trim();
      dialog.remove();
      resolve(dialog.returnValue === 'ok' && text ? text : null);
    });
  });
}

export { askForText };