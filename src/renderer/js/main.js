'use strict';

(function () {
  const App = window.App;
  const bridge = window.pptAnno || null;
  const { Store, InkEngine, UI, Board } = App;

  const store = new Store();
  const engine = new InkEngine(document.getElementById('ink'));
  const ui = new UI(store, engine);
  const layout = new App.ToolbarLayout(ui);
  ui.settings = layout;
  const board = new Board(store, (message) => ui.toast(message, 1800));
  const tools = new App.Tools(ui);

  ui.init();
  ui.onMoreTool = (key) => tools.handle(key);
  ui.onToolChanged = (tool) => tools.onToolChanged(tool);
  ui.onBoardOpen = () => board.open();
  board.onOpen = () => ui.setForceDraw(true);
  board.onClose = () => ui.setForceDraw(false);
  board.onLayoutChange = () => ui.reportInteractiveRects();

  const demoSlide = document.getElementById('demo-slide');
  const eraserGhost = document.getElementById('eraser-ghost');

  /** 开始放映：工具栏自下而上滑入，两侧翻页与退出按钮淡入 */
  const playEnter = () => {
    document.body.classList.remove('is-leaving');
    document.body.classList.add('is-entering');
    clearTimeout(playEnter.timer);
    playEnter.timer = setTimeout(() => document.body.classList.remove('is-entering'), 460);
  };

  /** 退出放映：工具栏向下收起并淡出，动画结束后主进程才真正隐藏窗口 */
  const playLeave = () => {
    document.body.classList.remove('is-entering');
    document.body.classList.add('is-leaving');
    clearTimeout(playLeave.timer);
    playLeave.timer = setTimeout(() => document.body.classList.remove('is-leaving'), 380);
  };
  ui.playEnter = playEnter;
  ui.playLeave = playLeave;

  const moveEraserGhost = (event) => {
    const onBoard = board.isOpen && board.state.tool === 'eraser' && event.target === board.canvas;
    const onStage = !board.isOpen && ui.state.tool === 'eraser' &&
      (event.target === ui.stage || event.target === engine.canvas);
    if (event.pointerType === 'mouse' || (!onBoard && !onStage)) {
      eraserGhost.hidden = true;
      return;
    }
    const scale = onBoard
      ? board.canvas.getBoundingClientRect().width / Math.max(1, board.canvas.width / board.engine.dpr)
      : 1;
    const size = App.InkEngine.ERASER_WIDTH * scale;
    eraserGhost.style.width = `${size}px`;
    eraserGhost.style.height = `${size}px`;
    eraserGhost.style.left = `${event.clientX}px`;
    eraserGhost.style.top = `${event.clientY}px`;
    eraserGhost.hidden = false;
  };
  document.addEventListener('pointerdown', moveEraserGhost, true);
  document.addEventListener('pointermove', moveEraserGhost, true);
  ['pointerup', 'pointercancel'].forEach((name) => {
    document.addEventListener(name, () => { eraserGhost.hidden = true; }, true);
  });
  document.addEventListener('pointerout', (event) => {
    if (!event.relatedTarget) eraserGhost.hidden = true;
  }, true);

  if (bridge) {
    // 桌面端：底图是 PPT / WPS 放映画面，本工具只负责透明笔迹层
    demoSlide.hidden = true;
    document.body.classList.remove('demo');

    bridge.onTogglePointer(() => ui.togglePointerMode());
    bridge.onSlidePosition((position, total) => ui.onSlidePosition(position, total));
    if (bridge.onNotice) {
      bridge.onNotice((message) => ui.toast(message, 2600));
    }
    if (bridge.onTouchCapable) {
      bridge.onTouchCapable((capable) => ui.setHardwareTouch(capable));
    }
    if (bridge.onInitialLanguage) {
      bridge.onInitialLanguage((language) => App.I18n.useInstalledLanguage(language));
    }
    if (bridge.onSettingsChanged) {
      bridge.onSettingsChanged((settings) => {
        if (!settings) return;
        if (settings.language) App.I18n.useInstalledLanguage(settings.language);
        layout.update(settings);
        ui.applyTouchMode(settings.touchMode);
      });
    }
    if (bridge.getSettings) {
      bridge.getSettings().then((settings) => {
        if (!settings) return;
        if (settings.language) App.I18n.useInstalledLanguage(settings.language);
        layout.update(settings);
        ui.applyTouchMode(settings.touchMode);
      }).catch(() => {});
    }
    if (bridge.onEntering) bridge.onEntering(() => playEnter());
    if (bridge.onLeaving) bridge.onLeaving(() => playLeave());
    bridge.onSessionReset(() => {
      // 分步清理：任何一步异常都不能让批注层留在空白状态
      eraserGhost.hidden = true;
      [
        () => store.reset(),
        () => board.reset(),
        () => tools.resetSession(),
        () => ui.resetSession(),
      ].forEach((step) => {
        try {
          step();
        } catch (err) {
          console.error('[session] 重置失败', err);
        }
      });
    });
    ui.commandSink = (action) => bridge.sendSyncCommand(action);

    // 无边框窗口没有可见的退出入口，启动时提示一次快捷键
    setTimeout(() => ui.toast('Ctrl+Alt+X 切换选择/笔 · Ctrl+Alt+Q 退出', 3600), 700);
  } else {
    // 浏览器预览模式：用一张模拟课件验证交互，方便没有桌面壳时调试
    demoSlide.hidden = false;
    document.body.classList.add('demo');
  }

  // 暴露给自动化验收脚本，便于读取当前状态（不影响正常使用）
  window.__pptAnno = {
    store,
    engine,
    ui,
    layout,
    board,
    simulateSlide: (position) => ui.onSlidePosition(position),
    boardView: () => board.view(),
    toolsView: () => tools.view(),
    view: () => ({
      tool: ui.state.tool,
      brushKind: ui.state.brushKind,
      page: store.pageNo,
      paletteOpen: ui.state.paletteOpen,
      clearOpen: ui.state.clearOpen,
      moreOpen: ui.state.moreOpen,
      dock: ui.state.dock,
      dockCollapsed: ui.state.dockCollapsed,
      syncActive: ui.syncActive,
      canUndo: store.canUndo(),
      canRedo: store.canRedo(),
      actions: store.actions().length,
    }),
  };
})();
