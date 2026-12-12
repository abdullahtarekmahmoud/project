const { app, BrowserWindow, dialog } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const net = require('node:net');

let serverProcess;
let mainWindow;
const PORT = Number(process.env.FRESNEL_PORT || 4173);
const HOST = '127.0.0.1';

function waitForPort(port, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const probe = () => {
      const socket = net.connect(port, HOST);
      socket.once('connect', () => { socket.destroy(); resolve(); });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() - started > timeoutMs) reject(new Error('Fresnel server did not start in time.'));
        else setTimeout(probe, 300);
      });
    };
    probe();
  });
}

async function startServer() {
  const root = app.getAppPath();
  const entry = path.join(root, 'server.ts');
  serverProcess = spawn(process.execPath, [entry], {
    cwd: root,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', FRESNEL_DESKTOP: '1', PORT: String(PORT), HOST },
    stdio: 'ignore',
    windowsHide: true
  });
  serverProcess.once('exit', (code) => {
    if (!app.isQuitting && code && code !== 0) {
      dialog.showErrorBox('Fresnel server stopped', 'The local Fresnel service stopped unexpectedly. Please restart the app.');
    }
  });
  await waitForPort(PORT);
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
    dialog.showErrorBox('Unable to start Fresnel', error.message || String(error));
    app.quit();
  }
});

app.on('before-quit', () => {
  app.isQuitting = true;
  if (serverProcess && !serverProcess.killed) serverProcess.kill();
});
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
