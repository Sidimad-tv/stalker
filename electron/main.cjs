const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');

let mainWindow = null;
const nativePlayer = require('./player-native.cjs');

function getAssetPath() {
  const isDev = !app.isPackaged;
  return isDev ? path.join(__dirname, '..') : process.resourcesPath;
}

function findDllDir() {
  const dirs = [
    path.join(__dirname, '..', '1', 'x64'),
    path.join(__dirname, '..', '1'),
    path.join(__dirname, '..', 'dlls'),
  ];
  for (const d of dirs) {
    if (fs.existsSync(d)) return d;
  }
  return path.join(__dirname, '..', 'dlls');
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 900,
    minHeight: 600,
    title: 'S!d!madtv-Stb-v1',
    backgroundColor: '#030712',
    icon: path.join(getAssetPath(), 'public', 'favicon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const isDev = !app.isPackaged;
  if (isDev) {
    mainWindow.loadURL('http://localhost:5173');
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
    nativePlayer.stopAll();
  });
}

// === IPC Handlers ===
ipcMain.handle('player:play', async (_event, { url, playerType }) => {
  return nativePlayer.play(url, playerType || 'vlc');
});

ipcMain.handle('player:stop', async (_event, { playerType }) => {
  return nativePlayer.stop(playerType);
});

ipcMain.handle('player:stopAll', () => {
  nativePlayer.stopAll();
  return { status: 'ok' };
});

ipcMain.handle('player:pause', async (_event, { playerType }) => {
  return nativePlayer.pause(playerType);
});

ipcMain.handle('player:volume', async (_event, { playerType, level }) => {
  return nativePlayer.volume(playerType, level);
});

ipcMain.handle('player:status', async (_event, { playerType }) => {
  return nativePlayer.status(playerType);
});

ipcMain.handle('dialog:openPlayer', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: 'Choose Player Executable',
    filters: [
      { name: 'Executables', extensions: ['exe', 'bat', 'cmd'] },
      { name: 'All Files', extensions: ['*'] },
    ],
    properties: ['openFile'],
  });
  if (result.canceled || result.filePaths.length === 0) return null;
  return result.filePaths[0];
});

ipcMain.handle('player:detect', () => {
  const players = nativePlayer.detect();
  const dllDir = findDllDir();
  let dlls = [];
  try { dlls = fs.readdirSync(dllDir).filter(f => f.endsWith('.dll')); } catch {}
  return { players, dlls, dllDir };
});

ipcMain.handle('app:isElectron', () => true);

// === App Lifecycle ===
app.whenReady().then(() => {
  const dllDir = path.join(__dirname, '..', 'dlls');
  if (!fs.existsSync(dllDir)) fs.mkdirSync(dllDir, { recursive: true });
  createWindow();
});

app.on('window-all-closed', () => {
  nativePlayer.stopAll();
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
