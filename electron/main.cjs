const { app, BrowserWindow, shell, dialog, ipcMain, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const PORT = 4173;
const HOST = '127.0.0.1';
let server;
let mainWindow;

const geminiKeyFile = () => path.join(app.getPath('userData'), 'gemini-api-key.enc');
function readGeminiKey() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return '';
    const encrypted = fs.readFileSync(geminiKeyFile());
    return safeStorage.decryptString(encrypted);
  } catch { return ''; }
}
ipcMain.handle('fresnel:gemini-key:get', () => readGeminiKey());
ipcMain.handle('fresnel:gemini-key:set', (_event, value) => {
  const key = typeof value === 'string' ? value.trim() : '';
  if (!key || key.length > 512) throw new Error('Enter a valid Gemini API key.');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows secure storage is unavailable on this device.');
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(geminiKeyFile(), safeStorage.encryptString(key), { mode: 0o600 });
  return { ok: true };
});
ipcMain.handle('fresnel:gemini-key:delete', () => {
  try { fs.rmSync(geminiKeyFile(), { force: true }); } catch {}
  return { ok: true };
});

const providerKeyFile = (provider) => {
  if (!['openai', 'grok', 'anthropic', 'deepseek'].includes(provider)) throw new Error('Unsupported AI provider.');
  return path.join(app.getPath('userData'), `provider-${provider}-api-key.enc`);
};
const readProviderKey = (provider) => {
  try {
    if (provider === 'gemini') return readGeminiKey();
    if (!safeStorage.isEncryptionAvailable()) return '';
    return safeStorage.decryptString(fs.readFileSync(providerKeyFile(provider)));
  } catch { return ''; }
};
const writeProviderKey = (provider, value) => {
  const key = typeof value === 'string' ? value.trim() : '';
  if (!key || key.length > 512) throw new Error('Enter a valid provider API key.');
  if (provider === 'gemini') {
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows secure storage is unavailable on this device.');
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(geminiKeyFile(), safeStorage.encryptString(key), { mode: 0o600 });
    return;
  }
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows secure storage is unavailable on this device.');
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(providerKeyFile(provider), safeStorage.encryptString(key), { mode: 0o600 });
};
const deleteProviderKey = (provider) => {
  if (provider === 'gemini') {
    try { fs.rmSync(geminiKeyFile(), { force: true }); } catch {}
    return;
  }
  try { fs.rmSync(providerKeyFile(provider), { force: true }); } catch {}
};
globalThis.fresnelSecretStore = Object.freeze({
  get: readProviderKey,
  set: writeProviderKey,
  delete: deleteProviderKey
});

// Desktop release lifecycle: one server instance, one primary window, and focus-on-relaunch.
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) app.quit();
app.on('second-instance', () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

function waitForServer(url, attempts = 60) {
  return new Promise((resolve, reject) => {
    let count = 0;
    const probe = async () => {
      count += 1;
      try {
        const response = await fetch(url, { signal: AbortSignal.timeout(1500) });
        if (response.ok) return resolve();
      } catch {}
      if (count >= attempts) return reject(new Error('Fresnel local server did not start.'));
      setTimeout(probe, 500);
    };
    probe();
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 980,
    minHeight: 680,
    show: false,
    backgroundColor: '#0b1020',
    title: 'Fresnel',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs')
    }
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(`http://${HOST}:${PORT}/`) || url.startsWith(`http://localhost:${PORT}/`)) {
      return { action: 'allow' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`http://${HOST}:${PORT}/`) && !url.startsWith(`http://localhost:${PORT}/`)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });
  mainWindow.loadURL(`http://${HOST}:${PORT}/`);
  mainWindow.on('closed', () => { mainWindow = null; });
}

app.whenReady().then(async () => {
  if (!hasSingleInstanceLock) return;
  try {
    process.env.HOST = HOST;
    process.env.PORT = String(PORT);
    process.env.NODE_ENV = 'production';
    process.env.FRESNEL_DESKTOP = '1';
    // Convert the absolute Windows path to a file:// URL before importing an ES module.
    // Dynamic import() does not accept a raw C:\\... filesystem path on Windows.
    const serverEntry = path.join(__dirname, '..', 'server', 'index.js');
    const serverModule = await import(pathToFileURL(serverEntry).href);
    server = serverModule.startFresnelServer(PORT, HOST);
    server.once('error', (error) => {
      dialog.showErrorBox('Fresnel server error', error?.message || String(error));
      app.quit();
    });
    await waitForServer(`http://${HOST}:${PORT}/api/config`);
    createWindow();
  } catch (error) {
    dialog.showErrorBox('Fresnel startup error', error?.stack || String(error));
    app.quit();
  }
});

app.on('before-quit', () => {
  if (server) server.close();
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0 && server) createWindow();
});
