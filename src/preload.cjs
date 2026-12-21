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
  pathOf: (file) => webUtils.getPathForFile(file),
});
