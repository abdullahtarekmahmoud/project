const { app, BrowserWindow, dialog } = require('electron');
const path = require('node:path');

let mainWindow;
let localServer;
const PORT = Number(process.env.FRESNEL_PORT || 4173);
const HOST = '127.0.0.1';

async function startServer() {
  const root = app.getAppPath();
  process.env.FRESNEL_DESKTOP = '1';
  process.env.PORT = String(PORT);
  process.env.HOST = HOST;

  // Run the backend in Electron's main process. This avoids child-process
  // startup and ASAR path issues in packaged Windows applications.
  const serverModulePath = path.join(root, 'server', 'index.js');
  const { startFresnelServer } = await import(serverModulePath);

  localServer = startFresnelServer(PORT, HOST);

  await new Promise((resolve, reject) => {
    if (localServer.listening) return resolve();
    const onError = (error) => {
      localServer.off('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      localServer.off('error', onError);
      resolve();
    };
    localServer.once('error', onError);
    localServer.once('listening', onListening);
  });
}

async function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 980,
    minHeight: 700,
    show: false,
    backgroundColor: '#0b1020',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  mainWindow.once('ready-to-show', () => mainWindow.show());
  await mainWindow.loadURL(`http://${HOST}:${PORT}`);
}

app.whenReady().then(async () => {
  try {
    await startServer();
    await createWindow();
  } catch (error) {
    dialog.showErrorBox('Unable to start Fresnel', error?.stack || error?.message || String(error));
    app.quit();
  }
});

app.on('before-quit', () => {
  if (localServer?.listening) {
    localServer.close();
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow().catch((error) => {
      dialog.showErrorBox('Unable to open Fresnel', error?.stack || String(error));
    });
  }
});
