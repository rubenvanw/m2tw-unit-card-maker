// Main process: the window, file dialogs and all disk access.

import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findDataFolder, readMod, readExisting, saveCard, writeSafely } from './mod-folder.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const PICTURES = ['jpg', 'jpeg', 'png', 'tga', 'bmp', 'webp'];

const PROJECT = { name: 'Unit card project', extensions: ['unitcard'] };

let win = null;

// --- Settings: the mod folders used before, the current one first ---
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const backupFolder = () => path.join(app.getPath('userData'), 'card-backups');
let folders = [];

async function loadSettings() {
  try {
    const saved = JSON.parse(await readFile(settingsFile(), 'utf8'));
    folders = saved.folders.filter((f) => typeof f === 'string');
  } catch {
    folders = []; // first start, or an unreadable file
  }
}

async function useFolder(folder) {
  folders = [folder, ...folders.filter((f) => f !== folder)].slice(0, 6);
  await mkdir(app.getPath('userData'), { recursive: true });
  await writeSafely(settingsFile(), JSON.stringify({ folders }, null, 2));
  return describeMod();
}

async function describeMod() {
  const folder = folders[0] ?? null;
  return { folder, folders, ...(folder ? await readMod(folder) : { units: [], factions: [] }) };
}

function currentFolder() {
  if (!folders.length) throw new Error('Choose the folder of your mod first.');
  return folders[0];
}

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
  // The page asks to stay open while there is unsaved work.
  win.webContents.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question',
      message: 'Close without saving this card?',
      buttons: ['Close', 'Keep editing'],
      defaultId: 1,
      cancelId: 1,
    });
    if (choice === 0) event.preventDefault();
  });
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

handle('mod', describeMod);
handle('choose-folder', async () => {
  const picked = await dialog.showOpenDialog(win, {
    title: 'Choose the data folder of your mod',
    defaultPath: folders[0],
    properties: ['openDirectory'],
  });
  return picked.canceled ? null : useFolder(await findDataFolder(picked.filePaths[0]));
});
handle('select-folder', async (folder) => {
  if (!folders.includes(folder)) throw new Error('This folder is not in the list.');
  return useFolder(await findDataFolder(folder));
});
handle('existing-card', (target) => readExisting(currentFolder(), target));
handle('save-card', (target, bytes, overwrite) =>
  saveCard(currentFolder(), backupFolder(), target, bytes, { overwrite: overwrite === true }));

handle('save-as', async (name, tga, png) => {
  const picked = await dialog.showSaveDialog(win, {
    title: 'Save the card as',
    defaultPath: `${name}.tga`,
    filters: [{ name: 'Game card (TGA)', extensions: ['tga'] }, { name: 'PNG picture', extensions: ['png'] }],
  });
  if (picked.canceled) return null;
  await writeSafely(picked.filePath, /\.png$/i.test(picked.filePath) ? png : tga);
  return picked.filePath;
});

handle('show-backups', async () => {
  await mkdir(backupFolder(), { recursive: true });
  const problem = await shell.openPath(backupFolder());
  if (problem) throw new Error(problem);
});

handle('save-project', async (name, text) => {
  const picked = await dialog.showSaveDialog(win, {
    title: 'Save the project', defaultPath: `${name}.unitcard`, filters: [PROJECT],
  });
  if (picked.canceled) return null;
  await writeSafely(picked.filePath, text);
  return picked.filePath;
});

handle('open-project', async () => {
  const picked = await dialog.showOpenDialog(win, {
    title: 'Open a project', properties: ['openFile'], filters: [PROJECT],
  });
  if (picked.canceled) return null;
  const text = await readFile(picked.filePaths[0], 'utf8');
  // The picture is read here, but only a local picture file: a project can come from someone else.
  let picture = null;
  try {
    const file = JSON.parse(text).picture.path;
    const local = path.isAbsolute(file) && !/^[\\/]{2}/.test(file);
    if (local && PICTURES.includes(path.extname(file).slice(1).toLowerCase())) picture = await readPicture(file);
  } catch {
    // The page explains a broken project, and asks for the picture when it has moved.
  }
  return { text, picture };
});

app.whenReady().then(async () => {
  await loadSettings();
  // Own shortcuts are handled in the page; without this, the default menu would catch Ctrl+Z.
  Menu.setApplicationMenu(null);
  createWindow();
});
app.on('window-all-closed', () => app.quit());
