const { app, BrowserWindow, dialog, utilityProcess } = require('electron');
const path = require('node:path');
const net = require('node:net');

let serverProcess;
let mainWindow;
const PORT = Number(process.env.FRESNEL_PORT || 4173);
const HOST = '127.0.0.1';

function waitForPort(port, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    let settled = false;
    const probe = () => {
      if (settled) return;
      const socket = net.connect(port, HOST);
      socket.once('connect', () => {
        socket.destroy();
        settled = true;
        resolve();
      });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() - started > timeoutMs) {
          settled = true;
          reject(new Error('Fresnel local server did not start within 45 seconds.'));
        } else {
          setTimeout(probe, 300);
        }
      });
    };
    probe();
  });
}

async function startServer() {
  const root = app.getAppPath();
  const entry = path.join(root, 'desktop', 'server-entry.mjs');

  // utilityProcess uses Electron's bundled Node runtime. This avoids spawning
  // the Electron executable with ELECTRON_RUN_AS_NODE, which may be disabled
  // by Electron's RunAsNode fuse in packaged Windows builds.
  serverProcess = utilityProcess.fork(entry, [], {
    cwd: root,
    env: {
      ...process.env,
      FRESNEL_DESKTOP: '1',
      PORT: String(PORT),
      HOST
    },
    stdio: 'ignore',
    serviceName: 'Fresnel Local Server'
  });

  serverProcess.once('exit', (code) => {
    if (!app.isQuitting && code !== 0) {
      dialog.showErrorBox(
        'Fresnel server stopped',
        `The local Fresnel service stopped unexpectedly (exit code: ${code}). Please restart the app.`
      );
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
    dialog.showErrorBox('Unable to start Fresnel', error?.stack || error?.message || String(error));
    app.quit();
  }
});

app.on('before-quit', () => {
  app.isQuitting = true;
  if (serverProcess) {
    try {
      serverProcess.kill();
    } catch {
      // The utility process may already have exited.
    }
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
