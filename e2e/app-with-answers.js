// Starts the normal app, but Windows dialogs are answered from the file in CARD_MAKER_ANSWERS.
// An answer is { "open": path } or { "save": path }; without one, the dialog counts as cancelled.

import { dialog } from 'electron';
import { readFileSync } from 'node:fs';

const answer = (key) => {
  try { return JSON.parse(readFileSync(process.env.CARD_MAKER_ANSWERS, 'utf8'))[key]; } catch { return undefined; }
};
dialog.showOpenDialog = async () => {
  const file = answer('open');
  return { canceled: !file, filePaths: file ? [file] : [] };
};
dialog.showSaveDialog = async () => {
  const file = answer('save');
  return { canceled: !file, filePath: file ?? '' };
};
dialog.showMessageBoxSync = () => 0;

await import('../src/main.js');
