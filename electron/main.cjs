const { app, BrowserWindow, Menu, dialog, shell, ipcMain } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const HOST = '127.0.0.1';
const PORT = '4173';
const APP_URL = `http://${HOST}:${PORT}`;
let mainWindow;
let isQuitting = false;

app.setAppUserModelId('com.fresnel.desktop');
autoUpdater.autoDownload = true;
autoUpdater.autoInstallOnAppQuit = true;
autoUpdater.allowDowngrade = false;

function publishUpdateStatus(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('fresnel:update-status', payload);
}

ipcMain.handle('fresnel:get-version', () => ({ version: app.getVersion(), packaged: app.isPackaged }));
ipcMain.handle('fresnel:check-for-updates', async () => {
  if (!app.isPackaged) return { status: 'development', message: 'Updates are available in the installed desktop version.' };
  try {
    publishUpdateStatus({ status: 'checking', message: 'Checking for updates…' });
    const result = await autoUpdater.checkForUpdates();
    return { status: 'checking', version: result?.updateInfo?.version || null };
  } catch (error) {
    const result = { status: 'error', message: error?.message || String(error) };
    publishUpdateStatus(result);
    return result;
  }
});
ipcMain.handle('fresnel:install-update', () => {
  if (!app.isPackaged) return { status: 'development' };
  autoUpdater.quitAndInstall();
  return { status: 'installing' };
});

function waitForServer(url, timeoutMs = 45000) {
  const startedAt = Date.now();
  return new Promise((resolve, reject) => {
    const probe = async () => {
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(2000) });
        if (response.ok) return resolve();
      } catch {}
      if (Date.now() - startedAt >= timeoutMs) {
        return reject(new Error(`Fresnel local server did not become ready at ${url}`));
      }
      setTimeout(probe, 500);
    };
    probe();
  });
}

async function startLocalServer() {
  process.env.HOST = HOST;
  process.env.PORT = PORT;
  // Importing the existing server starts it in this Electron main process.
  const serverEntry = path.resolve(__dirname, '..', 'server', 'index.js');
  // Windows paths such as C:\\... are not valid ESM specifiers. Convert the
  // absolute entry path to a file:// URL before using dynamic import().
  await import(pathToFileURL(serverEntry).href);
  await waitForServer(`${APP_URL}/api/config`);
}

function showUpdateError(error) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    dialog.showMessageBox(mainWindow, {
      type: 'warning',
      title: 'Fresnel Update',
      message: 'Could not complete the update check.',
      detail: error?.message || String(error),
      buttons: ['OK']
    });
  }
}

function installUpdateMenu() {
  const template = [
    {
      label: 'Fresnel',
      submenu: [
        { label: `Version ${app.getVersion()}`, enabled: false },
        { type: 'separator' },
        {
          label: 'Check for Updates…',
          click: () => {
            if (!app.isPackaged) {
              dialog.showMessageBox(mainWindow, {
                type: 'info',
                message: 'Automatic updates are available in the installed Windows version.'
              });
              return;
            }
            autoUpdater.checkForUpdates().catch(showUpdateError);
          }
        },
        { type: 'separator' },
        { role: 'quit', label: 'Exit Fresnel' }
      ]
    },
    { role: 'editMenu' },
    { role: 'windowMenu' }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function configureUpdaterEvents() {
  autoUpdater.on('checking-for-update', () => {
    publishUpdateStatus({ status: 'checking', message: 'Checking for updates…' });
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setProgressBar(2);
  });
  autoUpdater.on('update-available', info => {
    publishUpdateStatus({ status: 'available', version: info.version, message: 'Version ' + info.version + ' found. Downloading in the background…' });
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setProgressBar(2);
      dialog.showMessageBox(mainWindow, {
        type: 'info',
        title: 'Fresnel Update Available',
        message: `Version ${info.version} is available.`,
        detail: 'The update is downloading in the background. You can keep using Fresnel.',
        buttons: ['OK']
      });
    }
  });
  autoUpdater.on('download-progress', progress => {
    publishUpdateStatus({ status: 'downloading', percent: Math.round(progress.percent), message: 'Downloading update: ' + Math.round(progress.percent) + '%' });
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setProgressBar(Math.max(0, Math.min(1, progress.percent / 100)));
    }
  });
  autoUpdater.on('update-downloaded', async info => {
    publishUpdateStatus({ status: 'downloaded', version: info.version, message: 'Version ' + info.version + ' is ready to install.' });
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setProgressBar(-1);
    const choice = await dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: 'Fresnel Update Ready',
      message: `Fresnel ${info.version} has been downloaded.`,
      detail: 'Restart Fresnel now to install the update. You can also install it automatically when you exit.',
      buttons: ['Restart and Install', 'Later'],
      defaultId: 0,
      cancelId: 1
    });
    if (choice.response === 0) {
      isQuitting = true;
      autoUpdater.quitAndInstall();
    }
  });
  autoUpdater.on('update-not-available', () => {
    publishUpdateStatus({ status: 'up-to-date', message: 'Fresnel ' + app.getVersion() + ' is up to date.' });
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setProgressBar(-1);
      dialog.showMessageBox(mainWindow, {
        type: 'info',
        title: 'Fresnel is up to date',
        message: `You are using the latest version (${app.getVersion()}).`,
        buttons: ['OK']
      });
    }
  });
  autoUpdater.on('error', error => {
    publishUpdateStatus({ status: 'error', message: error?.message || String(error) });
    showUpdateError(error);
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 940,
    minWidth: 980,
    minHeight: 680,
    show: false,
    autoHideMenuBar: false,
    backgroundColor: '#10131a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.loadURL(APP_URL);
}

app.whenReady().then(async () => {
  installUpdateMenu();
  configureUpdaterEvents();
  try {
    await startLocalServer();
    createWindow();
    if (app.isPackaged) {
      setTimeout(() => autoUpdater.checkForUpdates().catch(showUpdateError), 5000);
    }
  } catch (error) {
    dialog.showErrorBox('Fresnel could not start', error?.stack || error?.message || String(error));
    app.quit();
  }
});

app.on('before-quit', () => { isQuitting = true; });
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0 && mainWindow === null) createWindow();
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && !isQuitting) app.quit();
});
