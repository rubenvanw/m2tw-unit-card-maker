// Runs the real app and controls it over the Chrome debugging protocol, with real mouse and key input.

import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const freePort = () => new Promise((resolve, reject) => {
  const server = createServer().once('error', reject);
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    server.close(() => resolve(port));
  });
});

async function until(check, what, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check().catch(() => null);
    if (value) return value;
    if (Date.now() > end) throw new Error(`Waited too long for ${what}`);
    await sleep(60);
  }
}

export async function launch({ command, args = [], env = {}, profile, shots }) {
  const port = await freePort();
  const child = spawn(command, [
    ...args,
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    // Windows of other parts can cover this one; keep drawing anyway.
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--disable-features=CalculateNativeWinOcclusion',
  ], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, ...env },
  });
  // A built .exe starts more programs of its own, so end everything that came from this child.
  const stop = () => {
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F']);
    else child.kill();
  };
  let log = '';
  child.stdout.on('data', (d) => { log += d; });
  child.stderr.on('data', (d) => { log += d; });

  const target = await until(async () => {
    const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    return list.find((t) => t.type === 'page' && t.url.endsWith('index.html'));
  }, 'the window', 60000).catch((err) => {
    stop();
    throw new Error(`${err.message}\n${log}`);
  });

  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  const pending = new Map();
  const problems = [];
  let next = 1;
  socket.onmessage = ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.id) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      problems.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      problems.push(msg.params.args.map((a) => a.description ?? a.value).join(' '));
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    pending.set(next, { resolve, reject });
    socket.send(JSON.stringify({ id: next++, method, params }));
  });
  await send('Runtime.enable');
  await send('Page.enable');

  const app = {
    problems,
    log: () => log,
    send,
    async run(expression) {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    },
    until: (expression, what = expression) => until(() => app.run(expression), what),
    /** Wait for two screen refreshes, so that changes are drawn. */
    settle: () => app.run('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(true))))'),
    async centre(selector) {
      return app.run(`(() => { const e = document.querySelector(${JSON.stringify(selector)});
        e.scrollIntoView({ block: 'nearest' }); const b = e.getBoundingClientRect();
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`);
    },
    mouse: (type, p, more = {}) => send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, ...more }),
    async click(target) {
      const p = typeof target === 'string' ? await app.centre(target) : target;
      await app.mouse('mouseMoved', p);
      await app.mouse('mousePressed', p, { button: 'left', buttons: 1, clickCount: 1 });
      await app.mouse('mouseReleased', p, { button: 'left', clickCount: 1 });
      await app.settle();
    },
    async drag(from, to, button = 'left') {
      const buttons = { left: 1, right: 2 }[button];
      await app.mouse('mouseMoved', from);
      await app.mouse('mousePressed', from, { button, buttons, clickCount: 1 });
      for (let i = 1; i <= 8; i++) {
        await app.mouse('mouseMoved', { x: from.x + ((to.x - from.x) * i) / 8, y: from.y + ((to.y - from.y) * i) / 8 }, { button, buttons });
      }
      await app.mouse('mouseReleased', to, { button, clickCount: 1 });
      await app.settle();
    },
    async wheel(p, deltaY) {
      await app.mouse('mouseWheel', p, { deltaX: 0, deltaY });
      await sleep(450); // the zoom becomes one undo step shortly after the last turn
      await app.settle();
    },
    async key(key, modifiers = 0) {
      const code = key.length === 1 ? key.toUpperCase().charCodeAt(0) : { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Escape: 27, Enter: 13 }[key];
      const event = { key, modifiers, windowsVirtualKeyCode: code };
      await send('Input.dispatchKeyEvent', { type: 'keyDown', ...event });
      await send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
      await app.settle();
    },
    async drop(file, { opens = true } = {}) {
      const p = await app.centre('#work');
      const data = { items: [], files: [path.resolve(file)], dragOperationsMask: 1 };
      for (const type of ['dragEnter', 'dragOver', 'drop']) {
        await send('Input.dispatchDragEvent', { type, ...p, data });
      }
      if (!opens) { await app.settle(); return; }
      const name = path.basename(file);
      await app.until(`document.querySelector('#picture-name').textContent.startsWith(${JSON.stringify(name)})`, `${name} to open`);
      await app.settle();
    },
    /** Set a slider, field or list the way a person would: with input and change events. */
    async set(selector, value) {
      await app.run(`(() => { const e = document.querySelector(${JSON.stringify(selector)});
        e.value = ${JSON.stringify(value)};
        e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await app.settle();
    },
    /** One pixel of a canvas as [r, g, b, a]. */
    pixel: (selector, x, y) => app.run(`[...document.querySelector(${JSON.stringify(selector)}).getContext('2d').getImageData(${x}, ${y}, 1, 1).data]`),
    /**
     * A number that changes when a canvas changes. Colours of half-transparent pixels are left out:
     * Chromium can return those one step different each time they are read.
     */
    print: (selector) => app.run(`(() => { const c = document.querySelector(${JSON.stringify(selector)});
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 7;
      for (let i = 0; i < d.length; i++) { const a = d[i | 3]; h = (h * 31 + (a === 255 ? d[i] : a)) | 0; }
      return h; })()`),
    async shot(name) {
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await mkdir(shots, { recursive: true });
      await writeFile(path.join(shots, `${name}.png`), Buffer.from(data, 'base64'));
    },
    async close() {
      const gone = new Promise((resolve) => child.once('exit', resolve));
      send('Browser.close').catch(() => {}); // the connection ends before an answer comes
      const ended = await Promise.race([gone.then(() => true), sleep(5000).then(() => false)]);
      if (!ended) stop();
    },
  };
  await app.until('document.body.classList.contains("ready")', 'the page');
  return app;
}
