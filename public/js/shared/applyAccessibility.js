// Apply saved accessibility options before the page is drawn. Loaded in the head as an ordinary script.
try {
  const saved = JSON.parse(localStorage.getItem('jeopardy.accessibility') || '{}');
  for (const [name, value] of Object.entries(saved)) document.documentElement.dataset[name] = value;
  if (saved.contrast === 'on') document.documentElement.dataset.bsTheme = 'dark';
} catch {}