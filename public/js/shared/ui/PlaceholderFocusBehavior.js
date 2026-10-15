// Hide a prompt while its field is being edited.
function clearPlaceholderOnFocus(input) {
  const placeholder = input.getAttribute('placeholder');
  if (!placeholder) {
    return;
  }

  input.addEventListener('focus', () => {
    if (input.disabled || input.readOnly) {
      return;
    }

    input.removeAttribute('placeholder');
  });

  input.addEventListener('blur', () => {
    if (!input.value.trim()) {
      input.setAttribute('placeholder', placeholder);
    }
  });
}

export { clearPlaceholderOnFocus };