// Main process: the window, file dialogs and all disk access.

import { app, BrowserWindow, dialog, ipcMain, Menu } from 'electron';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const PICTURES = ['jpg', 'jpeg', 'png', 'tga', 'bmp', 'webp'];

let win = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 980,
    minHeight: 640,
    backgroundColor: '#171310',
    title: 'Unit Card Maker',
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  // The page never leaves the app: no links, new windows or dropped files opened as pages.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.on('closed', () => { win = null; });
  win.loadFile(path.join(here, 'ui', 'index.html'));
}

async function readPicture(file) {
  return { name: path.basename(file), path: file, bytes: await readFile(file) };
}

/** Handle a request from the page. Errors come back as { error } so the page can show the message. */
function handle(channel, action) {
  ipcMain.handle(channel, async (_event, ...args) => {
    try {
      return await action(...args);
    } catch (err) {
      console.error(channel, err);
      return { error: err.message };
    }
  });
}

handle('frame', () => readFile(path.join(here, '..', 'assets', 'frame.tga')));

handle('open-picture', async () => {
  const picked = await dialog.showOpenDialog(win, {
    title: 'Open a screenshot',
    properties: ['openFile'],
    filters: [{ name: 'Pictures', extensions: PICTURES }],
  });
  return picked.canceled ? null : readPicture(picked.filePaths[0]);
});

handle('pick-card', async () => {
  const picked = await dialog.showOpenDialog(win, {
    title: 'Choose a card to compare with',
    properties: ['openFile'],
    filters: [{ name: 'Cards', extensions: ['tga', 'png'] }],
  });
  return picked.canceled ? null : readPicture(picked.filePaths[0]);
});

app.whenReady().then(() => {
  // Own shortcuts are handled in the page; without this, the default menu would catch Ctrl+Z.
  Menu.setApplicationMenu(null);
  createWindow();
});
app.on('window-all-closed', () => app.quit());
