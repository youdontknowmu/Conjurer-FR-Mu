// Conjurer FR desktop app: starts the local server (out/server.cjs) and shows it in a window.
// Updates: electron-updater checks the GitHub releases of youdontknowmu/Conjurer-FR-Mu at start-up,
// downloads a newer version in the background and installs it when the app is closed.
const { app, BrowserWindow, shell, dialog } = require('electron');
const { autoUpdater } = require('electron-updater');
const { fork } = require('child_process');
const path = require('path');
const fs = require('fs');

// 4310: does not clash with the development server (4300) or SCMUI (3000)
const PORT = '4310';
const URL = `http://127.0.0.1:${PORT}/app/`;

let win = null;
let server = null;
let quitting = false;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) { if (win.isMinimized()) win.restore(); win.focus(); }
  });
}

function startServer(logPath) {
  server = fork(path.join(__dirname, 'out', 'server.cjs'), [], {
    env: { ...process.env, PORT, NODE_ENV: 'production', CFR_DATA_DIR: app.getPath('userData'), CFR_RESOURCES: process.resourcesPath },
    stdio: 'pipe',
  });
  const log = (prefix, data) => { try { fs.appendFileSync(logPath, `${prefix} ${data}`); } catch (_) {} };
  server.stdout.on('data', (d) => {
    const out = d.toString();
    log('[server]', out);
    if (out.includes('CFR_READY') && win && !win.isDestroyed()) win.loadURL(URL);
  });
  server.stderr.on('data', (d) => log('[server error]', d.toString()));
  server.on('exit', (code) => {
    log('[main]', `server exited with code ${code}\n`);
    if (!quitting && code !== 0 && code !== null) {
      dialog.showErrorBox('Conjurer FR', `Le serveur local s'est arrêté (code ${code}).\nJournal : ${logPath}`);
    }
  });
}

function createWindow() {
  const icon = path.join(__dirname, 'build', 'icon.png');
  win = new BrowserWindow({
    width: 1500,
    height: 950,
    title: 'Conjurer FR',
    backgroundColor: '#0a0a0e',
    icon: fs.existsSync(icon) ? icon : undefined,
    autoHideMenuBar: true,
    webPreferences: { nodeIntegration: false, contextIsolation: true },
  });
  // links to other sites open in the usual browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url) && !url.startsWith(`http://127.0.0.1:${PORT}`)) { shell.openExternal(url); return { action: 'deny' }; }
    return { action: 'allow' };
  });
  win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(
    '<body style="background:#0a0a0e;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0">'
    + '<div style="text-align:center"><h2 style="margin:0 0 8px">Conjurer FR</h2><p style="color:#818cf8">Démarrage…</p></div></body>')}`);
  win.on('closed', () => { win = null; });

  const logPath = path.join(app.getPath('userData'), 'conjurer-fr.log');
  try { fs.writeFileSync(logPath, `--- ${new Date().toISOString()} v${app.getVersion()} ---\n`); } catch (_) {}
  startServer(logPath);
  // in case the ready line was missed
  setTimeout(() => { if (win && !win.isDestroyed() && !win.webContents.getURL().startsWith('http')) win.loadURL(URL).catch(() => {}); }, 12000);
}

app.whenReady().then(() => {
  createWindow();
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('update-downloaded', (info) => {
    if (!win || win.isDestroyed()) return;
    dialog.showMessageBox(win, {
      type: 'info',
      buttons: ['Redémarrer maintenant', 'Plus tard'],
      defaultId: 0,
      title: 'Mise à jour',
      message: `Conjurer FR ${info.version} est prête.`,
      detail: 'Elle s’installera à la fermeture de l’application, ou tout de suite si tu redémarres.',
    }).then(({ response }) => { if (response === 0) { quitting = true; autoUpdater.quitAndInstall(false, true); } });
  });
  autoUpdater.on('error', () => {}); // offline, no release yet...: the app works the same
  autoUpdater.checkForUpdates().catch(() => {});
});

const stopServer = () => { quitting = true; if (server) { try { server.kill(); } catch (_) {} server = null; } };
app.on('before-quit', stopServer);
app.on('window-all-closed', () => { stopServer(); app.quit(); });
