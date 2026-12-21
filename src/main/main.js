'use strict';

const { app, BrowserWindow, Tray, Menu, nativeImage, globalShortcut, ipcMain, screen, desktopCapturer, shell } = require('electron');
const { spawn, spawnSync } = require('child_process');
const path = require('path');
const fs = require('fs');
const { SlideSync } = require('./slide-sync');

// Windows 触屏一体机必须显式启用触摸事件，否则 Chromium 可能把触摸当成普通鼠标或直接忽略，
// 导致画笔层收不到 pointer 事件、触摸滑到 PPT 里触发翻页。
app.commandLine.appendSwitch('touch-events', 'enabled');
app.commandLine.appendSwitch('disable-pinch');

const HOTKEYS = {
  clickThrough: 'Control+Alt+X',
  quit: 'Control+Alt+Q',
};

let win = null;
let tray = null;
let slideSync = null;
let isQuitting = false;
let hiddenInTray = false;
let exitingSlide = false;
let exitingSlideAt = 0;
// 点了“退出放映”后 COM 若没退出成功，最多压制这么久就恢复检测，避免批注层永远不再呼出
const EXIT_SUPPRESS_MS = 2500;

// 鼠标穿透（选择模式）：整窗穿透，但光标落在工具栏 / 面板 / 板中板小窗上时临时恢复可点
let pointerMode = 'draw';
let interactiveRects = [];
let slideActive = false;
let rendererReady = false;
let slideState = { position: 0, total: 0 };
let ignoring = false;
let pointerTimer = null;
// 只有观察到真实鼠标移动后才允许“选择模式”穿透；触屏设备没有鼠标移动，
// 避免启动瞬间误开穿透，让触摸滑到 PPT 里变成翻页
let mouseMoved = false;
let lastCursorPoint = null;
let leaveTimer = null;
let language = 'zh-CN';
let installedLanguage = null;
let settingsWin = null;
let overlayBeforeSettings = false;
let touchCapable = null;

const TRAY_TEXT = {
  'zh-CN': {
    tooltip: 'PPT教学批注（正在运行）',
    toggle: '显示 / 隐藏批注工具',
    settings: '设置',
    logs: '打开日志文件夹',
    quit: '退出程序',
  },
  'en-US': {
    tooltip: 'PPT Annotation (running)',
    toggle: 'Show / hide annotation tools',
    settings: 'Settings',
    logs: 'Open log folder',
    quit: 'Quit',
  },
  'zh-TW': {
    tooltip: 'PPT 教學批註（正在執行）',
    toggle: '顯示 / 隱藏批註工具',
    settings: '設定',
    logs: '開啟記錄資料夾',
    quit: '結束程式',
  },
  'zh-HK': {
    tooltip: 'PPT 教學批註（正在執行）',
    toggle: '顯示 / 隱藏批註工具',
    settings: '設定',
    logs: '開啟記錄資料夾',
    quit: '結束程式',
  },
  'ja-JP': {
    tooltip: 'PPT 授業用注釈（実行中）',
    toggle: '注釈ツールの表示 / 非表示',
    settings: '設定',
    logs: 'ログフォルダーを開く',
    quit: '終了',
  },
  'ko-KR': {
    tooltip: 'PPT 수업 주석 (실행 중)',
    toggle: '주석 도구 표시 / 숨기기',
    settings: '설정',
    logs: '로그 폴더 열기',
    quit: '종료',
  },
  'fr-FR': {
    tooltip: 'Annotations PPT (en cours)',
    toggle: 'Afficher / masquer les outils',
    settings: 'Paramètres',
    logs: 'Ouvrir le dossier des journaux',
    quit: 'Quitter',
  },
  'de-DE': {
    tooltip: 'PPT-Annotation (aktiv)',
    toggle: 'Werkzeuge ein-/ausblenden',
    settings: 'Einstellungen',
    logs: 'Protokollordner öffnen',
    quit: 'Beenden',
  },
  'es-ES': {
    tooltip: 'Anotaciones PPT (en ejecución)',
    toggle: 'Mostrar / ocultar herramientas',
    settings: 'Ajustes',
    logs: 'Abrir carpeta de registros',
    quit: 'Salir',
  },
  'ru-RU': {
    tooltip: 'Аннотации PPT (работает)',
    toggle: 'Показать / скрыть инструменты',
    settings: 'Настройки',
    logs: 'Открыть папку журналов',
    quit: 'Выход',
  },
};

function trayText(key) {
  return (TRAY_TEXT[language] || TRAY_TEXT['zh-CN'])[key];
}

function userDataDir() {
  try {
    return app.getPath('userData');
  } catch (err) {
    return path.join(process.env.APPDATA || process.cwd(), 'ppt-annotation');
  }
}

function annotationFile() {
  return path.join(userDataDir(), 'annotations.json');
}

function instanceFile() {
  return path.join(userDataDir(), 'instance.json');
}

function readInstance() {
  try {
    return JSON.parse(fs.readFileSync(instanceFile(), 'utf8'));
  } catch (err) {
    return null;
  }
}

function isPidAlive(pid) {
  if (!pid || pid === process.pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

function writeInstance(pollerPid) {
  try {
    fs.writeFileSync(
      instanceFile(),
      JSON.stringify({ pid: process.pid, version: app.getVersion(), pollerPid: pollerPid || 0, startedAt: Date.now() }),
    );
  } catch (err) {
    console.error('[instance] 写入运行标记失败', err);
  }
}

function removeInstance() {
  const inst = readInstance();
  // 只清理属于本进程的标记，避免误删新启动实例的记录
  if (inst && inst.pid !== process.pid) return;
  try {
    fs.unlinkSync(instanceFile());
  } catch (err) {
    // 忽略
  }
}

/**
 * 结束同名的旧版/残留进程以及遗留的放映轮询脚本。
 * 只在“新启动的实例拿不到单实例锁”时调用：旧版关闭窗口后隐藏常驻，
 * 不清理的话覆盖安装后新版本会因单实例机制直接退出，看起来像新版失效。
 */
function killOtherInstances() {
  if (process.platform !== 'win32') return;
  const script = [
    "$ErrorActionPreference = 'SilentlyContinue'",
    '$me = [int]$env:PPT_ANNO_PID',
    '$exe = $env:PPT_ANNO_EXE',
    '$name = Split-Path $exe -Leaf',
    'Get-WmiObject Win32_Process | ForEach-Object {',
    '  if ($_.ProcessId -ne $me) {',
    "    $sameExe = ($_.ExecutablePath -and ($_.ExecutablePath -ieq $exe)) -or ($_.Name -ieq $name)",
    "    $poller = ($_.Name -ieq 'cscript.exe') -and ($_.CommandLine -like '*slide-position.vbs*')",
    '    if ($sameExe -or $poller) { Stop-Process -Id $_.ProcessId -Force }',
    '  }',
    '}',
  ].join('\n');
  try {
    spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      timeout: 8000,
      env: { ...process.env, PPT_ANNO_PID: String(process.pid), PPT_ANNO_EXE: process.execPath },
    });
  } catch (err) {
    logSync(`清理残留进程失败 ${err.message}`);
  }
}

/**
 * 检测 Windows 是否带触摸屏。
 * 个别触控一体机的驱动不会让 Chromium 上报 maxTouchPoints，
 * 这里额外查一次系统信息，确保触屏设备一定能开启触控模式、不会进入鼠标穿透。
 */
function detectTouchCapable() {
  if (process.platform !== 'win32') return;
  let done = false;
  const finish = (value) => {
    if (done) return;
    done = true;
    touchCapable = Boolean(value);
    logSync(`触控硬件检测：${touchCapable ? '支持触摸' : '未检测到触摸'}`);
    if (rendererReady && win && !win.isDestroyed()) {
      win.webContents.send('overlay:touch-capable', touchCapable);
    }
  };
  try {
    const ps = spawn(
      'powershell',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Add-Type -AssemblyName System.Windows.Forms; if ([System.Windows.Forms.SystemInformation]::TouchInputSupport) { "1" } else { "0" }',
      ],
      { windowsHide: true },
    );
    let out = '';
    if (ps.stdout) ps.stdout.on('data', (chunk) => { out += chunk; });
    const timer = setTimeout(() => {
      try { ps.kill(); } catch (err) { /* 忽略 */ }
      finish(false);
    }, 5000);
    ps.on('close', () => {
      clearTimeout(timer);
      finish(out.trim() === '1');
    });
    ps.on('error', () => {
      clearTimeout(timer);
      finish(false);
    });
  } catch (err) {
    finish(false);
  }
}

/** 放映联动的诊断日志，出问题时可直接查看 %APPDATA%\ppt-annotation\sync.log */
function logSync(message) {
  const line = `${new Date().toISOString()} ${message}\n`;
  try {
    const file = path.join(userDataDir(), 'sync.log');
    fs.appendFileSync(file, line);
    if (fs.statSync(file).size > 64 * 1024) fs.writeFileSync(file, line);
  } catch (err) {
    // 日志失败不影响功能
  }
}

function resetSlideSession() {
  try {
    fs.unlinkSync(annotationFile());
  } catch (err) {
    if (err.code !== 'ENOENT') console.error('[ink] 清理放映笔迹失败', err);
  }
  if (rendererReady && win && !win.isDestroyed()) {
    win.webContents.send('sync:session-reset');
  }
}

function toggleTrayOverlay() {
  if (!win || win.isDestroyed()) return;
  hiddenInTray = win.isVisible();
  if (hiddenInTray) win.hide();
  else {
    win.setBounds(screen.getPrimaryDisplay().bounds);
    win.showInactive();
  }
}

function settingsFile() {
  return path.join(userDataDir(), 'settings.json');
}

const DEFAULT_SETTINGS = {
  language: 'zh-CN',
  order: ['select', 'pen', 'eraser', 'undo', 'collapse', 'more', 'magnifier', 'board', 'piano', 'timer', 'roll'],
  pinned: [],
  // null = 按设备是否支持触控自动决定；true / false = 用户手动指定
  touchMode: null,
};

function readSettings() {
  let data = { ...DEFAULT_SETTINGS };
  try {
    const saved = JSON.parse(fs.readFileSync(settingsFile(), 'utf8'));
    if (saved && typeof saved === 'object') {
      data = {
        language: typeof saved.language === 'string' ? saved.language : data.language,
        order: Array.isArray(saved.order) && saved.order.length ? saved.order : data.order,
        pinned: Array.isArray(saved.pinned) ? saved.pinned : data.pinned,
        touchMode: typeof saved.touchMode === 'boolean' ? saved.touchMode : null,
      };
    }
  } catch (err) {
    // 首次运行或文件损坏时使用默认设置
  }
  return data;
}

function writeSettings(next) {
  try {
    fs.writeFileSync(settingsFile(), JSON.stringify(next, null, 2));
  } catch (err) {
    logSync(`保存设置失败 ${err.message}`);
  }
  return next;
}

function broadcastSettings() {
  if (win && !win.isDestroyed() && rendererReady) {
    win.webContents.send('settings:changed', readSettings());
  }
}

/** 设置使用独立窗口，打开时先把批注层收起来，避免两者叠在一起 */
function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.show();
    settingsWin.focus();
    return;
  }
  overlayBeforeSettings = Boolean(win && !win.isDestroyed() && win.isVisible());
  if (win && !win.isDestroyed() && win.isVisible()) win.hide();

  const bounds = screen.getPrimaryDisplay().bounds;
  const width = 620;
  const height = 700;
  settingsWin = new BrowserWindow({
    x: Math.round(bounds.x + (bounds.width - width) / 2),
    y: Math.round(bounds.y + (bounds.height - height) / 2),
    width,
    height,
    minWidth: 520,
    minHeight: 560,
    frame: false,
    resizable: true,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: false,
    show: false,
    backgroundColor: '#1b1e26',
    title: 'PPT Annotation',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  settingsWin.loadFile(path.join(__dirname, '..', 'renderer', 'settings.html'));
  settingsWin.once('ready-to-show', () => settingsWin.show());
  settingsWin.on('closed', () => {
    settingsWin = null;
    // Windows 仅在放映中恢复；Linux / macOS 使用常驻覆盖层，关闭设置后同样恢复
    if (overlayBeforeSettings && (slideActive || process.platform !== 'win32')) setSlideActive(true);
    overlayBeforeSettings = false;
  });
}

function refreshTray() {
  if (!tray) return;
  tray.setToolTip(trayText('tooltip'));
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: trayText('toggle'), click: toggleTrayOverlay },
      { label: trayText('settings'), click: openSettings },
      { label: trayText('logs'), click: () => shell.openPath(userDataDir()) },
      { label: trayText('quit'), click: () => app.quit() },
    ]),
  );
}

function createTray() {
  try {
    const icon = nativeImage.createFromPath(path.join(__dirname, '..', '..', 'build', 'icon.png'));
    const sized = icon.isEmpty() ? icon : icon.resize({ width: 16, height: 16 });
    tray = new Tray(sized);
    refreshTray();
    tray.on('click', toggleTrayOverlay);
  } catch (err) {
    // 托盘只是附加入口，创建失败不能影响放映自动检测
    tray = null;
    console.error('[tray] 托盘创建失败', err);
  }
}

function createWindow() {
  const bounds = screen.getPrimaryDisplay().bounds;
  rendererReady = false;

  win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  win.setAlwaysOnTop(true, 'screen-saver');
  if (process.platform !== 'win32') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  }

  win.webContents.on('did-finish-load', () => {
    rendererReady = true;
    if (installedLanguage) win.webContents.send('settings:initial-language', installedLanguage);
    win.webContents.send('settings:changed', readSettings());
    if (touchCapable !== null) win.webContents.send('overlay:touch-capable', touchCapable);
    // 软件启动时若 PPT 已在放映，补发启动阶段缓存的页码，避免首条通知丢失
    if (slideState.position > 0) {
      win.webContents.send('sync:position', slideState.position, slideState.total);
    }
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => {
    win.setBounds(bounds);
    // Windows 上默认隐藏，检测到 PPT / WPS 开始放映再自动显示；
    // 开发调试（非 Windows 或带 --show）直接显示，方便看界面
    if (process.platform !== 'win32' || process.argv.includes('--show')) {
      // 不抢焦点：PPT 仍在前台接收翻页笔 / 方向键，笔迹层靠页码轮询跟随
      win.showInactive();
    }
  });
  win.on('close', (event) => {
    if (isQuitting) return;
    event.preventDefault();
    hiddenInTray = true;
    win.hide();
  });
  win.on('closed', () => {
    rendererReady = false;
    win = null;
  });
}

/** 放映期间每次都重新申明置顶，PPT / WPS 全屏放映会把自己抬到最上层 */
function setSlideActive(active) {
  slideActive = active;
  if (!win || win.isDestroyed()) return;
  if (process.platform !== 'win32') {
    if (active && !win.isVisible()) win.showInactive();
    else if (!active && win.isVisible()) win.hide();
    return;
  }
  if (active) {
    hiddenInTray = false;
    const bounds = screen.getPrimaryDisplay().bounds;
    const current = win.getBounds();
    if (current.width !== bounds.width || current.height !== bounds.height) {
      win.setBounds(bounds);
    }
    // 先置顶再显示：Win7 上全屏放映窗口会把后显示的窗口压在下面
    win.setAlwaysOnTop(true, 'screen-saver');
    // 书写模式绝不能穿透，否则触屏滑动会落到 PPT 上变成翻页
    if (pointerMode !== 'through') applyIgnoring(false);
    if (!win.isVisible()) win.showInactive();
    else win.moveTop();
  } else if (win.isVisible()) {
    win.hide();
  }
}

/** 退出放映先播收起动画，动画结束再真正隐藏窗口 */
function hideOverlayWithAnimation() {
  if (!win || win.isDestroyed()) return;
  if (rendererReady) win.webContents.send('sync:leaving');
  clearTimeout(leaveTimer);
  leaveTimer = setTimeout(() => setSlideActive(false), 260);
}

function applyIgnoring(next) {
  if (!win || ignoring === next) return;
  ignoring = next;
  win.setIgnoreMouseEvents(next, { forward: true });
}

/** 光标是否落在渲染层上报的可交互区域（工具栏、弹窗、板中板小窗） */
function cursorInsideInteractive() {
  if (!interactiveRects.length) return false;
  const point = screen.getCursorScreenPoint();
  const dip = typeof win.screenToDipPoint === 'function' ? win.screenToDipPoint(point) : point;
  const bounds = win.getBounds();
  const x = dip.x - bounds.x;
  const y = dip.y - bounds.y;
  // 外扩几个像素，光标接近工具栏时就提前恢复可点，避免第一下点击漏到 PPT
  const pad = 10;
  return interactiveRects.some(
    (rect) =>
      x >= rect.x - pad &&
      x <= rect.x + rect.width + pad &&
      y >= rect.y - pad &&
      y <= rect.y + rect.height + pad,
  );
}

function watchPointer() {
  if (pointerTimer) return;
  pointerTimer = setInterval(() => {
    if (!win || win.isDestroyed()) return;
    const point = screen.getCursorScreenPoint();
    if (!lastCursorPoint) {
      lastCursorPoint = point;
    } else if (Math.abs(point.x - lastCursorPoint.x) > 1 || Math.abs(point.y - lastCursorPoint.y) > 1) {
      lastCursorPoint = point;
      mouseMoved = true;
    }
    if (pointerMode !== 'through' || !mouseMoved) {
      // 非选择模式一律不穿透；触屏设备（未观察到鼠标移动）也保持可接收触摸
      applyIgnoring(false);
      return;
    }
    applyIgnoring(!cursorInsideInteractive());
  }, 50);
}

function registerHotkeys() {
  globalShortcut.register(HOTKEYS.clickThrough, () => {
    if (win && !win.isDestroyed()) {
      // 窗口在非放映时是隐藏的，快捷键需要能把批注层叫出来
      if (!win.isVisible()) {
        hiddenInTray = false;
        win.showInactive();
      }
      win.webContents.send('overlay:toggle-pointer');
    }
  });
  globalShortcut.register(HOTKEYS.quit, () => {
    isQuitting = true;
    app.quit();
  });
}

ipcMain.handle('overlay:pointer-mode', (_event, mode) => {
  const next = mode === 'through' ? 'through' : 'draw';
  if (next !== pointerMode) logSync(`指针模式切换：${next}`);
  pointerMode = next;
  if (pointerMode === 'draw') applyIgnoring(false);
  return pointerMode;
});

ipcMain.handle('overlay:interactive-rects', (_event, rects) => {
  interactiveRects = Array.isArray(rects) ? rects : [];
});

ipcMain.handle('settings:get', () => readSettings());

ipcMain.handle('settings:save', (_event, patch) => {
  const current = readSettings();
  const next = {
    language: typeof patch?.language === 'string' ? patch.language : current.language,
    order: Array.isArray(patch?.order) ? patch.order : current.order,
    pinned: Array.isArray(patch?.pinned) ? patch.pinned : current.pinned,
    touchMode: typeof patch?.touchMode === 'boolean' ? patch.touchMode : current.touchMode,
  };
  writeSettings(next);
  language = next.language;
  refreshTray();
  broadcastSettings();
  return next;
});

ipcMain.handle('settings:close', () => {
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.close();
});

ipcMain.handle('sync:command', (_event, action) => {
  if (action === 'exit') {
    // 先收起批注层并清掉本场内容，不等待 COM 和下一轮轮询
    exitingSlide = true;
    exitingSlideAt = Date.now();
    hiddenInTray = false;
    resetSlideSession();
    hideOverlayWithAnimation();
  }
  if (slideSync) slideSync.command(action);
});

ipcMain.handle('ink:save', (_event, data) => {
  try {
    fs.writeFileSync(annotationFile(), JSON.stringify(data));
    return true;
  } catch (err) {
    console.error('[ink] 保存失败', err);
    return false;
  }
});

ipcMain.handle('ink:load', () => {
  try {
    return JSON.parse(fs.readFileSync(annotationFile(), 'utf8'));
  } catch (err) {
    return null;
  }
});

/** 放大镜需要读到覆盖层下方的真实放映画面：抓一张全屏缩略图给渲染层 */
ipcMain.handle('screen:grab', async () => {
  try {
    const display = screen.getPrimaryDisplay();
    const width = Math.round(display.size.width * display.scaleFactor);
    const height = Math.round(display.size.height * display.scaleFactor);
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width, height },
    });
    if (!sources.length) return null;
    const source = sources.find((item) => String(item.display_id) === String(display.id)) || sources[0];
    return source.thumbnail.toDataURL();
  } catch (err) {
    console.error('[screen] 抓屏失败', err);
    return null;
  }
});

// 到点铃声不依赖用户手势，避免倒计时结束时被自动播放策略拦掉
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

if (process.platform === 'linux') {
  // 部分 Linux 桌面环境需要关闭硬件加速才能得到真正的透明窗口
  app.commandLine.appendSwitch('enable-transparent-visuals');
  app.disableHardwareAcceleration();
}

// 单实例：透明覆盖层重复启动会叠出多层窗口并重复注册全局快捷键。
// 但如果占着锁的是旧版本（覆盖安装时旧进程仍隐藏常驻），新版本必须接管，
// 否则新进程会立刻退出，用户看到的就是“装了新版依然不呼出”。
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  const inst = readInstance();
  const sameVersionRunning = Boolean(
    inst && inst.version === app.getVersion() && inst.pid && inst.pid !== process.pid && isPidAlive(inst.pid),
  );
  const alreadyRelaunched = process.argv.includes('--takeover-relaunch');
  if (!sameVersionRunning && process.platform === 'win32' && !alreadyRelaunched) {
    logSync(`检测到旧版本或残留实例（${inst && inst.version ? inst.version : '无运行记录'}），清理后接管启动`);
    killOtherInstances();
    app.relaunch({ args: process.argv.slice(1).concat('--takeover-relaunch') });
    app.exit(0);
  } else {
    app.quit();
  }
} else {
  app.on('second-instance', () => {
    if (!win || win.isDestroyed()) return;
    // 再次启动时把批注层叫到前面并提示，避免用户以为程序没运行
    hiddenInTray = false;
    win.setBounds(screen.getPrimaryDisplay().bounds);
    win.setAlwaysOnTop(true, 'screen-saver');
    win.showInactive();
    if (rendererReady) {
      const message = language === 'en-US'
        ? `PPT Annotation is already running (version ${app.getVersion()})`
        : `批注工具已在运行（版本 ${app.getVersion()}）`;
      win.webContents.send('overlay:notice', message);
    }
  });

  app.whenReady().then(() => {
    const stored = readSettings();
    language = stored.language || 'zh-CN';
    try {
      if (!fs.existsSync(settingsFile())) {
        const selected = fs.readFileSync(path.join(userDataDir(), 'language.txt'), 'utf8').trim();
        if (selected) {
          installedLanguage = selected;
          language = selected;
        }
      }
    } catch (err) {
      // 没有安装语言记录时使用默认语言
    }
    logSync(`应用启动 v${app.getVersion()}`);
    detectTouchCapable();
    resetSlideSession();
    createWindow();

    // 放映检测是核心功能，先启动；托盘、快捷键属于增强项，失败也不影响自动呼出
    slideSync = new SlideSync((position, total) => {
      const active = position > 0;
      const wasActive = slideActive;

      // 点了退出后，COM 可能短暂仍返回旧页码；等它确认退出，期间不重新弹出批注层。
      // 但如果退出命令一直没生效，超时后必须恢复，否则之后整场放映都不会再呼出。
      if (exitingSlide) {
        if (active && Date.now() - exitingSlideAt < EXIT_SUPPRESS_MS) return;
        if (active) {
          logSync('退出放映命令超时未生效，恢复批注层显示');
        }
        exitingSlide = false;
      }

      if (active && !wasActive) {
        hiddenInTray = false;
        mouseMoved = false;
        lastCursorPoint = null;
        resetSlideSession();
      } else if (!active && wasActive) {
        resetSlideSession();
      }

      slideState = { position, total };
      if (rendererReady && win && !win.isDestroyed()) {
        win.webContents.send('sync:position', position, total);
      }
      if (active) {
        setSlideActive(true);
        // 只在真正进入放映时播放入场动画；翻页仍重新置顶，但不重复播放
        if (active && !wasActive && rendererReady && win && !win.isDestroyed()) {
          win.webContents.send('sync:entering');
        }
      } else if (win && !win.isDestroyed() && win.isVisible()) {
        hideOverlayWithAnimation();
      }
    }, {
      dir: userDataDir(),
      session: String(process.pid),
      log: logSync,
      onPoller: (pid) => writeInstance(pid),
    });
    slideSync.start();

    createTray();
    registerHotkeys();
    watchPointer();

    // 打包后随系统启动，常驻后台等放映；开发环境不写注册表
    if (app.isPackaged && process.platform === 'win32') {
      try {
        app.setLoginItemSettings({ openAtLogin: true });
      } catch (err) {
        console.error('[startup] 开机自启设置失败', err);
      }
    }
  });
}

app.on('activate', () => {
  if (!win) createWindow();
  else if (process.platform === 'darwin' && !win.isDestroyed()) win.showInactive();
});

app.on('before-quit', () => {
  isQuitting = true;
});

// 关闭覆盖层只回到托盘；退出请用托盘菜单或 Ctrl+Alt+Q
app.on('window-all-closed', (event) => {
  if (!isQuitting && tray) event.preventDefault();
});

app.on('will-quit', () => {
  removeInstance();
  clearTimeout(leaveTimer);
  globalShortcut.unregisterAll();
  if (settingsWin && !settingsWin.isDestroyed()) settingsWin.destroy();
  if (tray) {
    tray.destroy();
    tray = null;
  }
  if (slideSync) slideSync.stop();
  if (pointerTimer) {
    clearInterval(pointerTimer);
    pointerTimer = null;
  }
});
