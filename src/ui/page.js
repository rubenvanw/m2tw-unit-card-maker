// Small helpers for the page: elements and messages.

export const $ = (id) => document.getElementById(id);

/** Ask a yes or no question. Resolves to true only when the person agrees. */
export function ask(title, text, yes) {
  const box = $('ask');
  $('ask-title').textContent = title;
  $('ask-text').textContent = text;
  $('ask-yes').textContent = yes;
  box.returnValue = '';
  box.showModal();
  return new Promise((resolve) => {
    box.addEventListener('close', () => resolve(box.returnValue === 'yes'), { once: true });
  });
}

let timer;

export function say(text, kind = 'info') {
  const box = $('message');
  box.textContent = text;
  box.dataset.kind = kind;
  box.classList.add('visible');
  clearTimeout(timer);
  timer = setTimeout(() => box.classList.remove('visible'), kind === 'error' ? 9000 : 4000);
}

export function fail(error) {
  console.error(error);
  say(typeof error === 'string' ? error : error.message, 'error');
}

/** Wrap an async action so that a problem is shown instead of lost. */
export const attempt = (action) => async (...args) => {
  try {
    return await action(...args);
  } catch (error) {
    fail(error);
    return undefined;
  }
};
