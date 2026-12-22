const path = require('path');
const fs = require('fs');
const { app, BrowserWindow, ipcMain, shell, Menu } = require('electron');
const { autoUpdater } = require('electron-updater');

let mainWindow = null;
let serverInstance = null;
let serverPort = null;

let updateState = {
  status: 'idle', // idle | checking | available | not-available | downloading | downloaded | error | dev-mode
  version: app.getVersion(),
  availableVersion: null,
  percent: 0,
  message: '',
};

const emitUpdateState = (patch) => {
  updateState = { ...updateState, ...patch };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('powervolt:update-status', updateState);
  }
  return updateState;
};

const resolvePaths = () => {
  const isPackaged = app.isPackaged;
  const backendDir = isPackaged
    ? path.join(process.resourcesPath, 'backend')
    : path.resolve(__dirname, '../backend');

  const frontendDistDir = isPackaged
    ? path.join(process.resourcesPath, 'frontend-dist')
    : path.resolve(__dirname, '../frontend/dist');

  const iconPath = path.join(__dirname, 'assets', 'icon.png');

  return { backendDir, frontendDistDir, iconPath, isPackaged };
};

const startBundledBackend = async () => {
  const { backendDir, frontendDistDir, isPackaged } = resolvePaths();
  const userDataDir = app.getPath('userData');

  process.env.NODE_ENV = isPackaged ? 'production' : (process.env.NODE_ENV || 'development');
  process.env.POWERVOLT_DESKTOP = 'true';
  process.env.POWERVOLT_NO_AUTOSTART = 'true';
  process.env.POWERVOLT_USER_DATA = userDataDir;
  process.env.POWERVOLT_CONFIG_PATH = path.join(userDataDir, 'db-config.json');
  process.env.POWERVOLT_LOCAL_DB_PATH = path.join(userDataDir, 'local', 'powervolt-local.db');
  process.env.POWERVOLT_BACKUPS_DIR = path.join(userDataDir, 'backups');
  process.env.SERVE_FRONTEND = 'true';
  process.env.FRONTEND_DIST_PATH = frontendDistDir;

  if (!process.env.JWT_SECRET) {
    process.env.JWT_SECRET = 'powervolt_desktop_secret_key';
  }

  // Load backend server module from resources
  const backendEntry = path.join(backendDir, 'src', 'index.js');
  const expressApp = require(backendEntry);
  const { server, port } = await expressApp.startServer(0, '127.0.0.1');
  serverInstance = server;
  serverPort = port;

  console.log(`[DESKTOP] Backend + UI running at http://127.0.0.1:${port}`);
  return port;
};

const setupAutoUpdater = () => {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    emitUpdateState({ status: 'checking', message: 'Checking for updates...' });
  });

  autoUpdater.on('update-available', (info) => {
    emitUpdateState({
      status: 'downloading',
      availableVersion: info?.version || 'new version',
      percent: 0,
      message: `Downloading version ${info?.version || ''}...`,
    });
  });

  autoUpdater.on('update-not-available', () => {
    emitUpdateState({
      status: 'not-available',
      availableVersion: null,
      percent: 0,
      message: 'You are on the latest version.',
    });
  });

  autoUpdater.on('download-progress', (progressObj) => {
    const pct = Math.round(progressObj?.percent || 0);
    emitUpdateState({
      status: 'downloading',
      percent: pct,
      message: `Downloading update (${pct}%)...`,
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    emitUpdateState({
      status: 'downloaded',
      availableVersion: info?.version || updateState.availableVersion,
      percent: 100,
      message: `Version ${info?.version || ''} ready to install.`,
    });
  });

  autoUpdater.on('error', (err) => {
    emitUpdateState({
      status: 'error',
      message: err?.message || 'Failed to check for updates.',
    });
  });
};

const registerIpcHandlers = () => {
  ipcMain.handle('powervolt:get-app-info', () => ({
    isDesktop: true,
    isPackaged: app.isPackaged,
    version: app.getVersion(),
    platform: process.platform,
    userDataPath: app.getPath('userData'),
  }));

  ipcMain.handle('powervolt:get-update-state', () => updateState);

  ipcMain.handle('powervolt:check-updates', async () => {
    if (!app.isPackaged) {
      return emitUpdateState({
        status: 'dev-mode',
        message: 'Auto-updates work in installed release builds (.exe).',
      });
    }
    try {
      await autoUpdater.checkForUpdates();
      return updateState;
    } catch (err) {
      return emitUpdateState({
        status: 'error',
        message: err?.message || 'Unable to check for updates.',
      });
    }
  });

  ipcMain.handle('powervolt:download-update', async () => {
    if (!app.isPackaged) {
      return emitUpdateState({
        status: 'dev-mode',
        message: 'Download is only available in installed release builds.',
      });
    }
    try {
      emitUpdateState({ status: 'downloading', percent: 0, message: 'Starting download...' });
      await autoUpdater.downloadUpdate();
      return updateState;
    } catch (err) {
      return emitUpdateState({
        status: 'error',
        message: err?.message || 'Failed to download update.',
      });
    }
  });

  ipcMain.handle('powervolt:open-backups-folder', () => {
    const backupsDir = path.join(app.getPath('userData'), 'backups');
    fs.mkdirSync(backupsDir, { recursive: true });
    shell.openPath(backupsDir);
    return backupsDir;
  });

  ipcMain.handle('powervolt:install-update', () => {
    if (app.isPackaged) {
      setImmediate(() => {
        if (serverInstance) {
          try { serverInstance.close(); } catch {}
        }
        autoUpdater.quitAndInstall(false, true);
      });
    }
    return true;
  });
};

const createWindow = (port) => {
  const { iconPath } = resolvePaths();
  const winOptions = {
    width: 1360,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    title: 'Power Volt — Business Management',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  };

  if (fs.existsSync(iconPath)) {
    winOptions.icon = iconPath;
  }

  mainWindow = new BrowserWindow(winOptions);
  Menu.setApplicationMenu(null);

  // Open external links (e.g., WhatsApp share) in default OS browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://127.0.0.1') || url.startsWith('http://localhost')) {
      return { action: 'allow' };
    }
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.loadURL(`http://127.0.0.1:${port}/admin`);

  mainWindow.webContents.on('did-finish-load', () => {
    if (app.isPackaged) {
      setTimeout(() => {
        autoUpdater.checkForUpdates().catch(() => {});
      }, 4000);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
};

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    setupAutoUpdater();
    registerIpcHandlers();
    const port = await startBundledBackend();
    createWindow(port);
  });

  app.on('window-all-closed', () => {
    if (serverInstance) {
      try { serverInstance.close(); } catch {}
    }
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
