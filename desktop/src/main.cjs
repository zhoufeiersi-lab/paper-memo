const {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  nativeImage,
  net,
  Notification,
  protocol,
  session,
  shell,
  Tray,
} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const APP_ID = 'com.zhoufeiersi.papermemo';
const APP_TITLE = '纸笺计划';
const APP_ORIGIN = 'app://paper-memo';

// 必须在 app.whenReady() 之前注册自定义安全协议，确保 localStorage / IndexedDB / 录音权限跨版本稳定生效
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true,
    },
  },
]);

// 单实例锁：重复双击桌面图标时直接唤醒已驻留托盘的窗口
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
  app.quit();
}

let mainWindow = null;
let tray = null;
let isQuitting = false;
let hasShownTrayHint = false;

function resolveRendererDir() {
  const packagedDist = path.join(__dirname, '..', 'renderer-dist');
  if (fs.existsSync(path.join(packagedDist, 'index.html'))) {
    return packagedDist;
  }
  return path.resolve(__dirname, '..', '..', 'dist');
}

function resolveAssetPath(fileName) {
  return path.join(__dirname, '..', 'build-assets', fileName);
}

function loadAppIcon(fileName) {
  const filePath = resolveAssetPath(fileName);
  if (fs.existsSync(filePath)) {
    const img = nativeImage.createFromPath(filePath);
    if (!img.isEmpty()) return img;
  }
  return undefined;
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

function buildTrayMenu() {
  const isPackaged = app.isPackaged;
  const openAtLogin = isPackaged ? app.getLoginItemSettings().openAtLogin : false;

  const template = [
    {
      label: '打开纸笺计划',
      click: () => showMainWindow(),
    },
    {
      label: '立即同步云端',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.webContents.send('desktop:sync-now');
        }
      },
    },
    { type: 'separator' },
    {
      label: isPackaged ? '开机自动启动' : '开机自动启动（安装版可用）',
      type: 'checkbox',
      checked: openAtLogin,
      enabled: isPackaged,
      click: (menuItem) => {
        if (!isPackaged) return;
        app.setLoginItemSettings({ openAtLogin: menuItem.checked });
      },
    },
    { type: 'separator' },
    {
      label: '完全退出',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ];

  return Menu.buildFromTemplate(template);
}

function createSystemTray() {
  if (tray) return;
  const icon = loadAppIcon('tray.png') || loadAppIcon('icon.png') || nativeImage.createEmpty();
  tray = new Tray(icon);
  tray.setToolTip(`${APP_TITLE} · 后台运行中`);
  tray.setContextMenu(buildTrayMenu());

  tray.on('click', () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      createMainWindow();
      return;
    }
    if (mainWindow.isVisible() && mainWindow.isFocused()) {
      mainWindow.hide();
    } else {
      showMainWindow();
    }
  });

  tray.on('double-click', () => {
    showMainWindow();
  });

  tray.on('right-click', () => {
    tray.setContextMenu(buildTrayMenu());
    tray.popUpContextMenu();
  });
}

function createMainWindow() {
  const windowIcon = loadAppIcon('icon.png');
  mainWindow = new BrowserWindow({
    title: APP_TITLE,
    width: 460,
    height: 780,
    minWidth: 390,
    minHeight: 600,
    backgroundColor: '#E7DFD1',
    icon: windowIcon,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // 窗口隐藏到右下角托盘后，继续保持定时提醒与云端轮询准确运行
      backgroundThrottling: false,
    },
  });

  Menu.setApplicationMenu(null);

  mainWindow.once('ready-to-show', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // 点关闭按钮时缩到右下角托盘后台运行，保证定时提醒不断开
  mainWindow.on('close', (event) => {
    if (isQuitting) return;
    event.preventDefault();
    mainWindow.hide();

    if (!hasShownTrayHint && Notification.isSupported()) {
      hasShownTrayHint = true;
      const hint = new Notification({
        title: APP_TITLE,
        body: '已缩小到右下角托盘后台运行，到点仍会准时提醒。右键托盘图标可完全退出。',
        silent: true,
        icon: windowIcon,
      });
      hint.on('click', () => showMainWindow());
      hint.show();
    }
  });

  const devUrl = process.env.PAPER_MEMO_DEV_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadURL(`${APP_ORIGIN}/`);
  }
}

function registerAppProtocol() {
  const rendererRoot = resolveRendererDir();

  protocol.handle('app', (request) => {
    const parsedUrl = new URL(request.url);
    let relativePath = decodeURIComponent(parsedUrl.pathname).replace(/^\/+/, '');
    if (!relativePath || relativePath.endsWith('/')) {
      relativePath = 'index.html';
    }
    const candidate = path.resolve(rendererRoot, relativePath);
    const isInsideRoot =
      candidate === rendererRoot || candidate.startsWith(rendererRoot + path.sep);
    const targetFile =
      isInsideRoot && fs.existsSync(candidate) && fs.statSync(candidate).isFile()
        ? candidate
        : path.join(rendererRoot, 'index.html');

    return net.fetch(pathToFileURL(targetFile).toString());
  });
}

function registerPermissions() {
  const allowedOrigins = new Set([APP_ORIGIN, 'http://127.0.0.1:5173', 'http://localhost:5173']);
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    try {
      const origin = new URL(webContents.getURL()).origin;
      const allow =
        allowedOrigins.has(origin) &&
        (permission === 'media' || permission === 'notifications');
      callback(allow);
    } catch {
      callback(false);
    }
  });
}

function registerIpcHandlers() {
  ipcMain.handle('desktop:notify', (_event, payload) => {
    if (!Notification.isSupported()) return false;
    const title =
      typeof payload?.title === 'string' && payload.title.trim()
        ? payload.title.trim()
        : `${APP_TITLE} · 到点提醒`;
    const body = typeof payload?.body === 'string' ? payload.body.trim() : '';
    const useSystemSound = payload?.useSystemSound === true;

    const notification = new Notification({
      title,
      body,
      silent: !useSystemSound,
      icon: loadAppIcon('icon.png'),
    });
    notification.on('click', () => {
      showMainWindow();
    });
    notification.show();
    return true;
  });
}

if (hasSingleInstanceLock) {
  app.on('second-instance', () => {
    showMainWindow();
  });

  app.on('before-quit', () => {
    isQuitting = true;
  });

  app.whenReady().then(() => {
    if (process.platform === 'win32') {
      app.setAppUserModelId(APP_ID);
    }

    registerAppProtocol();
    registerPermissions();
    registerIpcHandlers();
    createSystemTray();
    createMainWindow();

    // 若携带 --smoke-test 参数启动，验证页面加载、安全上下文与桌面桥接就绪后自动干净退出
    if (process.argv.includes('--smoke-test') && mainWindow) {
      mainWindow.webContents.once('did-finish-load', async () => {
        try {
          const check = await mainWindow.webContents.executeJavaScript(`(() => {
            const k = '__desktop_smoke__';
            localStorage.setItem(k, 'ok');
            const storageOk = localStorage.getItem(k) === 'ok';
            localStorage.removeItem(k);
            return {
              origin: location.origin,
              isSecureContext: window.isSecureContext,
              hasDesktopBridge: Boolean(window.paperMemoDesktop && window.paperMemoDesktop.isDesktop),
              hasNotebook: Boolean(document.querySelector('.notebook-shell')),
              hasSyncButton: Boolean(document.querySelector('[aria-label="云端同步设置"]')),
              storageOk,
            };
          })()`);
          console.log('ELECTRON_SMOKE_RESULT=' + JSON.stringify(check));
        } catch (err) {
          console.error('ELECTRON_SMOKE_ERROR=', err);
          process.exitCode = 1;
        } finally {
          setTimeout(() => {
            isQuitting = true;
            app.quit();
          }, 400);
        }
      });
    }
  });

  app.on('window-all-closed', () => {
    // Windows 托盘常驻模式下不因窗口隐藏而退出；仅主动退出时结束进程
    if (isQuitting) {
      app.quit();
    }
  });
}
