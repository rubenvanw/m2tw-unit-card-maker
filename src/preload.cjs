// The only functions the page can use to reach the disk.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const call = (channel) => async (...args) => {
  const result = await ipcRenderer.invoke(channel, ...args);
  if (result && result.error) throw new Error(result.error);
  return result;
};

contextBridge.exposeInMainWorld('files', {
  frame: call('frame'),
  openPicture: call('open-picture'),
  pickCard: call('pick-card'),
  mod: call('mod'),
  chooseFolder: call('choose-folder'),
  selectFolder: call('select-folder'),
  existingCard: call('existing-card'),
  saveCard: call('save-card'),
  saveAs: call('save-as'),
  showBackups: call('show-backups'),
  saveProject: call('save-project'),
  openProject: call('open-project'),
  pathOf: (file) => webUtils.getPathForFile(file),
});
