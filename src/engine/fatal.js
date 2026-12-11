export function showFatal(message) {
  const el = document.getElementById('fatal');
  if (!el) { document.body.textContent = message; return; }
  el.textContent = message;
  el.classList.add('show');
}
