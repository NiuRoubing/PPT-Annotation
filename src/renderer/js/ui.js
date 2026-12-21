'use strict';

(function () {
  const App = (window.App = window.App || {});
  const bridge = window.pptAnno || null;

  // 十二色，按希沃色板的两行排布
  const COLORS = [
    '#e5484d',
    '#1f2229',
    '#f76b15',
    '#ffc53d',
    '#3d3db8',
    '#0091ff',
    '#2f6b36',
    '#30a46c',
    '#e93d9a',
    '#4a9da8',
    '#8a7a6d',
    '#ffffff',
  ];
  const PEN_WIDTHS = { thin: 2, medium: 4, thick: 8 };
  const HL_WIDTHS = { thin: 8, medium: 16, thick: 26 };
  const HL_ALPHA = 0.34;
  const SWIPE_THRESHOLD = 56;
  const CLICK_SLOP = 12;
  const CLEAR_TRIGGER = 96;
  const BUTTON_DELAY = 0;
  let buttonsLockedUntil = 0;

  // 普通按钮松手即响应；只有会改变布局的按钮才显式设置短暂防误触保护
  App.bindButton = (target, handler, options = {}) => {
    const delay = options.delay ?? BUTTON_DELAY;
    const guard = options.guard ?? 0;
    let pointer = null;
    let suppressClick = false;

    const run = (event) => {
      const now = Date.now();
      if (now < buttonsLockedUntil) return;
      if (delay + guard > 0) buttonsLockedUntil = now + delay + guard;
      if (delay > 0) setTimeout(() => handler(event), delay);
      else handler(event);
    };

    target.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      // 触控不阻止默认行为：部分触屏驱动会在手指轻微移动时发 pointercancel，
      // 保留后续 click 作为兜底，避免“点了画笔没反应”
      if (event.pointerType !== 'touch') event.preventDefault();
      if (Date.now() < buttonsLockedUntil) {
        pointer = null;
        return;
      }
      pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, touch: event.pointerType === 'touch' };
    });

    // 手指可能滑出按钮边缘，pointerup 统一挂在 window 上
    window.addEventListener(
      'pointerup',
      (event) => {
        if (!pointer || pointer.id !== event.pointerId) return;
        const moved = Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y);
        const touch = pointer.touch;
        pointer = null;
        if (!touch) event.preventDefault();
        if (moved <= (touch ? 16 : 12)) {
          // 仅抑制本次 pointerup 之后紧跟的合成 click，不影响 pointercancel 后的兜底 click
          suppressClick = true;
          setTimeout(() => { suppressClick = false; }, 0);
          run(event);
        }
      },
      true,
    );
    window.addEventListener(
      'pointercancel',
      (event) => {
        if (pointer && pointer.id === event.pointerId) pointer = null;
      },
      true,
    );
    target.addEventListener('click', (event) => {
      // 指针操作已在 pointerup 处理；这里响应键盘 click 与 pointercancel 后的兜底 click
      if (suppressClick) {
        suppressClick = false;
        return;
      }
      run(event);
    });
  };
  App.lockButtons = (duration = 300) => {
    buttonsLockedUntil = Math.max(buttonsLockedUntil, Date.now() + duration);
  };

  /**
   * 统一的指针拖拽：鼠标、触控笔、手指共用同一套逻辑。
   * 触屏上手指很容易划出缩放手柄，因此移动与结束事件统一挂在 window 上；
   * 部分触控驱动会让 setPointerCapture 抛错，捕获失败时也要能继续拖动。
   */
  App.PointerDrag = (options) => {
    const { target, onStart, onMove, onEnd, filter, threshold = 3, stopPropagation = false } = options;
    let gesture = null;

    function finish(event, canceled) {
      if (!gesture) return;
      if (event && event.pointerId !== undefined && event.pointerId !== gesture.id) return;
      const current = gesture;
      gesture = null;
      try {
        target.releasePointerCapture(current.id);
      } catch (err) {
        /* 指针已释放时忽略 */
      }
      if (onEnd) onEnd(event, current.context, { canceled, moved: current.moved });
    }

    target.addEventListener('pointerdown', (event) => {
      if (gesture) return;
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (filter && !filter(event)) return;
      const context = onStart ? onStart(event) : {};
      if (context === false) return;
      gesture = {
        id: event.pointerId,
        touch: event.pointerType === 'touch',
        x: event.clientX,
        y: event.clientY,
        moved: false,
        context,
      };
      try {
        target.setPointerCapture(event.pointerId);
      } catch (err) {
        /* 触控驱动拒绝捕获时，仍由 window 上的监听继续跟随 */
      }
      if (stopPropagation) event.stopPropagation();
      event.preventDefault();
    });

    window.addEventListener(
      'pointermove',
      (event) => {
        if (!gesture || event.pointerId !== gesture.id) return;
        if (!gesture.touch && (event.buttons & 1) === 0) {
          finish(event, false);
          return;
        }
        if (!gesture.moved) {
          // 手指的抖动比鼠标大，给触控留更大的启动阈值，避免点一下就误拖动
          const limit = gesture.touch ? Math.max(threshold, 6) : threshold;
          if (Math.hypot(event.clientX - gesture.x, event.clientY - gesture.y) < limit) return;
          gesture.moved = true;
        }
        if (onMove) onMove(event, gesture.context);
        event.preventDefault();
      },
      { capture: true, passive: false },
    );

    window.addEventListener('pointerup', (event) => finish(event, false), true);
    window.addEventListener('pointercancel', (event) => finish(event, true), true);
    window.addEventListener('blur', () => finish(null, true));
  };

  const MORE_ITEMS = [
    { key: 'magnifier', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="10.5" cy="10.5" r="6.2"/><path d="M15.2 15.2L21 21"/></svg>', label: '放大', enabled: true },
    { key: 'board', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>', label: '板中板', enabled: true },
    { key: 'piano', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7.5 5v9M12 5v9M16.5 5v9"/><path d="M6.2 5h2.6v6H6.2zM10.7 5h2.6v6h-2.6zM15.2 5h2.6v6h-2.6z" fill="currentColor" stroke="none"/></svg>', label: '钢琴', enabled: true },
    { key: 'timer', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="13" r="8"/><path d="M12 8.5V13l3 2M9 2.5h6"/></svg>', label: '计时', enabled: true },
    { key: 'roll', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="3.5"/><circle cx="8.5" cy="8.5" r="1.25" fill="currentColor" stroke="none"/><circle cx="15.5" cy="8.5" r="1.25" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.25" fill="currentColor" stroke="none"/><circle cx="8.5" cy="15.5" r="1.25" fill="currentColor" stroke="none"/><circle cx="15.5" cy="15.5" r="1.25" fill="currentColor" stroke="none"/></svg>', label: '点名', enabled: true },
  ];
  App.MORE_ITEMS = MORE_ITEMS;

  class UI {
    constructor(store, engine) {
      this.store = store;
      this.engine = engine;

      this.stage = document.getElementById('stage');
      this.toolbar = document.getElementById('toolbar');
      this.dockMain = document.getElementById('dock-main');
      this.dockExpand = document.getElementById('dock-expand');
      this.palette = document.getElementById('palette');
      this.clearbar = document.getElementById('clearbar');
      this.morePanel = document.getElementById('more');
      this.clearRange = document.getElementById('clear-range');
      this.clearValue = 0;
      this.clearRaf = null;
      this.toastEl = document.getElementById('toast');
      this.posSwitch = document.getElementById('pos-switch');

      this.state = {
        tool: 'select',
        brushKind: 'pen',
        paletteOpen: false,
        clearOpen: false,
        moreOpen: false,
        dock: 'right',
        dockCollapsed: false,
        pen: { color: COLORS[0], size: 'medium' },
        highlighter: { color: COLORS[2], size: 'medium' },
      };

      this.drawing = false;
      this.gesture = null;
      this.toastTimer = null;
      this.saveTimer = null;

      // 选择 = 鼠标穿透；板中板全屏时强制留在书写层
      this.forceDraw = false;
      this.touchMode = false;
      this.touchModeSetting = null;
      this.hardwareTouch = false;
      this.syncActive = false;
      this.commandSink = () => {};
    }

    init() {
      // 触屏设备（含带触控的笔记本）第一次落指就切换成触控尺寸
      if ((navigator.maxTouchPoints || 0) > 0) document.body.classList.add('is-touch');
      window.addEventListener(
        'pointerdown',
        (event) => {
          if (event.pointerType !== 'touch') return;
          document.body.classList.add('is-touch');
          // 真正收到触摸说明设备支持触控：立即退出穿透模式，避免手指滑到 PPT 里翻页
          if (!this.touchMode && this.touchModeSetting === null) {
            this.hardwareTouch = true;
            this.touchMode = true;
            this.syncPointerMode();
          }
        },
        true,
      );
      // 触屏长按会弹出系统右键菜单并打断拖拽，放映覆盖层里直接禁用
      document.addEventListener('contextmenu', (event) => event.preventDefault());
      document.addEventListener('dragstart', (event) => event.preventDefault());
      this.buildPalette();
      this.buildMorePanel();
      this.bindToolbar();
      this.bindPalette();
      this.bindClearBar();
      this.bindMorePanel();
      this.bindStage();
      this.bindKeys();
      this.bindPositionSwitch();
      this.bindSideNav();
      this.bindExitShow();
      this.bindDockVisibility();

      this.store.onChange = (persist) => this.afterStoreChange(persist);
      // 放映时默认选择模式，鼠标可直接操作 PPT；需要批注时再点“笔”
      this.setTool('select');
      this.afterStoreChange();
      this.booted = true;
      window.addEventListener('resize', () => this.repositionPopovers());
    }

    /* ---------- 渲染 ---------- */

    buildPalette() {
      const wrap = document.getElementById('palette-colors');
      COLORS.forEach((color) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'swatch';
        btn.dataset.color = color;
        btn.title = color;
        btn.style.background = color;
        wrap.appendChild(btn);
      });
    }

    buildMorePanel() {
      const grid = document.getElementById('more-grid');
      grid.textContent = '';
      MORE_ITEMS.forEach((item) => {
        // 已固定到主工具栏的功能不再重复出现在“更多”里
        if (this.settings && this.settings.isPinned(item.key)) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'more__item';
        btn.dataset.key = item.key;
        btn.innerHTML = `${item.icon}<span>${App.I18n.t(item.label)}</span>`;
        if (!item.enabled) {
          btn.disabled = true;
          btn.title = '阶段二实现';
        }
        grid.appendChild(btn);
      });
    }

    /* ---------- 事件绑定 ---------- */

    bindPress(target, handler, options) {
      App.bindButton(target, handler, options);
    }

    bindToolbar() {
      this.bindPress(this.toolbar, (event) => {
        const btn = event.target.closest('.tool');
        if (!btn) return;
        if (btn.id === 'btn-collapse') return this.collapseDock();
        if (btn.id === 'btn-more') return this.toggleMore();
        if (btn.id === 'btn-undo') return this.store.undo();
        if (btn.dataset.moreKey) return this.openMoreTool(btn.dataset.moreKey);
        if (btn.dataset.tool === 'pen') return this.onPenClick();
        if (btn.dataset.tool === 'eraser') return this.onEraserClick();
        if (btn.dataset.tool === 'select') return this.onSelectClick();
      });
    }

    bindPalette() {
      this.bindPress(this.palette, (event) => {
        const kind = event.target.closest('[data-kind]');
        if (kind) {
          this.setBrushKind(kind.dataset.kind);
          return;
        }
        const swatch = event.target.closest('.swatch');
        if (swatch) {
          this.activeBrush().color = swatch.dataset.color;
          this.syncPalette();
          return;
        }
        const sizeBtn = event.target.closest('.size-btn');
        if (sizeBtn) {
          this.activeBrush().size = sizeBtn.dataset.size;
          this.syncPalette();
        }
      });
    }

    bindClearBar() {
      this.clearRange.addEventListener('input', () => {
        const value = Number(this.clearRange.value);
        this.clearValue = value;
        this.setRangeFill(value);
        if (value >= CLEAR_TRIGGER) {
          this.store.clearPage();
          this.clearValue = 0;
          this.clearRange.value = '0';
          this.setRangeFill(0);
          this.closeClearbar();
          this.toast('已清空本页墨迹，可撤销', 1600);
        }
      });

      // 松手后回弹到 0；只有滑到底才清屏
      window.addEventListener('pointerup', () => {
        if (!this.state.clearOpen) return;
        this.springClear();
      });
      // 重新拖动时取消回弹动画
      this.clearRange.addEventListener('pointerdown', () => {
        if (this.clearRaf) {
          cancelAnimationFrame(this.clearRaf);
          this.clearRaf = null;
        }
      });
    }

    /** 没滑到底就松手：清屏条平滑弹回 0 */
    springClear() {
      const from = this.clearValue;
      if (from <= 0) {
        this.clearRange.value = '0';
        this.setRangeFill(0);
        return;
      }
      const start = performance.now();
      const tick = (now) => {
        const t = Math.min(1, (now - start) / 180);
        const value = Math.round(from * (1 - t));
        this.clearValue = value;
        this.clearRange.value = String(value);
        this.setRangeFill(value);
        if (t < 1 && this.state.clearOpen) {
          this.clearRaf = requestAnimationFrame(tick);
        } else {
          this.clearRaf = null;
          this.clearValue = 0;
          this.clearRange.value = '0';
          this.setRangeFill(0);
        }
      };
      this.clearRaf = requestAnimationFrame(tick);
    }

    bindMorePanel() {
      this.bindPress(document.getElementById('more-close'), () => this.closeMore());
      this.bindPress(this.morePanel, (event) => {
        const item = event.target.closest('.more__item');
        if (!item || item.disabled) return;
        this.openMoreTool(item.dataset.key);
      });
    }

    openMoreTool(key) {
      this.closePopovers();
      if (key === 'board') {
        if (this.onBoardOpen) this.onBoardOpen();
      } else if (this.onMoreTool) {
        this.onMoreTool(key);
      }
    }

    bindPositionSwitch() {
      this.bindPress(this.posSwitch, () => {
        App.lockButtons(300);
        const dock = document.getElementById('dock');
        const beforeDock = dock.getBoundingClientRect();
        const beforePos = this.posSwitch.getBoundingClientRect();

        this.state.dock = this.state.dock === 'right' ? 'left' : 'right';
        document.body.classList.toggle('dock-left', this.state.dock === 'left');
        this.repositionPopovers();

        // 位置平滑滑动过去，而不是瞬移
        const afterDock = dock.getBoundingClientRect();
        const afterPos = this.posSwitch.getBoundingClientRect();
        const slide = (el, from, to) => {
          const dx = from.left - to.left;
          if (!dx || !el.animate) return;
          el.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], {
            duration: 280,
            easing: 'cubic-bezier(.22,.61,.36,1)',
          });
        };
        slide(dock, beforeDock, afterDock);
        slide(this.posSwitch, beforePos, afterPos);

        // 切换后给“更多”一个短暂保护窗：同一位置的连点不会误触它
        this.moreGuardUntil = Date.now() + 400;
      });
    }

    bindDockVisibility() {
      this.bindPress(this.dockExpand, () => this.expandDock());
    }

    collapseDock() {
      if (this.state.dockCollapsed) return;
      App.lockButtons(300);
      this.state.dockCollapsed = true;
      this.closePopovers();
      clearTimeout(this.dockTimer);
      this.dockMain.classList.add('is-collapsing');
      this.dockTimer = setTimeout(() => {
        if (!this.state.dockCollapsed) return;
        this.dockMain.hidden = true;
        this.dockMain.classList.remove('is-collapsing');
        this.dockExpand.hidden = false;
        this.reportInteractiveRects();
      }, 200);
    }

    expandDock() {
      if (!this.state.dockCollapsed) return;
      App.lockButtons(300);
      clearTimeout(this.dockTimer);
      this.state.dockCollapsed = false;
      this.dockExpand.hidden = true;
      this.dockMain.hidden = false;
      this.dockMain.classList.remove('is-collapsing');
      if (this.dockMain.animate) {
        this.dockMain.animate(
          [
            { opacity: 0, transform: 'translateY(76px)' },
            { opacity: 1, transform: 'translateY(0)' },
          ],
          { duration: 220, easing: 'cubic-bezier(.22,.61,.36,1)' },
        );
      }
      this.reportInteractiveRects();
    }

    /** 退出放映：独立红色按钮，紧挨工具栏 */
    bindExitShow() {
      this.exitShowBtn = document.getElementById('exit-show');
      this.bindPress(this.exitShowBtn, () => {
        if (bridge) {
          // 先播放收起动画，再让 PPT / WPS 退出放映
          if (this.playLeave) this.playLeave();
          bridge.sendSyncCommand('exit');
          this.toast('正在退出放映…');
        } else {
          this.toast('预览模式：模拟退出放映');
        }
      });
    }

    /** 画面正中左右两侧：各一组 上一页 / 页码 / 下一页 */
    bindSideNav() {
      this.sidePageEls = [
        document.getElementById('side-page-left'),
        document.getElementById('side-page-right'),
      ];
      ['left', 'right'].forEach((side) => {
        this.bindPress(document.getElementById(`side-prev-${side}`), () => this.flip(-1));
        this.bindPress(document.getElementById(`side-next-${side}`), () => this.flip(1));
      });
    }

    updateSidePage() {
      const text = `${this.store.pageNo} / ${this.store.total}`;
      this.sidePageEls.forEach((el) => { el.textContent = text; });
    }

    bindStage() {
      // 多指书写：记录所有正在落笔的手指
      this.pointers = new Set();

      this.stage.addEventListener('pointerdown', (event) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        this.closePopovers();

        if (this.state.tool === 'select') {
          // 桌面端：窗口已穿透，事件不会到这里；浏览器预览里模拟 PPT 自带的翻页手势
          if (!bridge && !this.gesture) this.gesture = { x: event.clientX, y: event.clientY, id: event.pointerId };
          return;
        }

        const drawable = this.state.tool === 'pen' || this.state.tool === 'highlighter' || this.state.tool === 'eraser';
        if (!drawable) return; // 激光笔 / 放大镜等指示工具不写笔迹

        this.pointers.add(event.pointerId);
        this.drawing = true;
        try {
          this.stage.setPointerCapture(event.pointerId);
        } catch (err) {
          /* 合成事件或已释放的指针直接跳过捕获 */
        }
        this.engine.begin(event.pointerId, this.brushOptions(), this.toPoint(event));
        event.preventDefault();
      });

      this.stage.addEventListener('pointermove', (event) => {
        if (!this.pointers.has(event.pointerId)) return;
        const events = event.getCoalescedEvents ? event.getCoalescedEvents() : [];
        const list = events.length ? events : [event];
        for (let i = 0; i < list.length; i += 1) this.engine.extend(event.pointerId, this.toPoint(list[i]));
        event.preventDefault();
      });

      const endPointer = (event, allowFlip) => {
        if (this.pointers.has(event.pointerId)) {
          this.pointers.delete(event.pointerId);
          const stroke = this.engine.end(event.pointerId);
          if (stroke) {
            this.store.add(stroke);
          }
        }
        this.drawing = this.pointers.size > 0;

        if (allowFlip && this.gesture && this.gesture.id === event.pointerId) {
          const start = this.gesture;
          this.gesture = null;
          const dx = event.clientX - start.x;
          const dy = event.clientY - start.y;
          if (Math.abs(dx) >= SWIPE_THRESHOLD && Math.abs(dx) > Math.abs(dy)) {
            this.flip(dx < 0 ? 1 : -1);
          } else if (Math.hypot(dx, dy) < CLICK_SLOP) {
            this.flip(1);
          }
        } else if (!allowFlip && this.gesture && this.gesture.id === event.pointerId) {
          this.gesture = null;
        }
      };

      this.stage.addEventListener('pointerup', (event) => endPointer(event, true));
      this.stage.addEventListener('pointercancel', (event) => endPointer(event, false));

      // 阻止浏览器把手指导航识别成滚动 / 缩放并提前取消 pointer 事件；
      // 否则触屏上会出现“刚落下笔就被 pointercancel、画不出线、滑动翻页”的现象
      const stopTouchGesture = (event) => {
        const drawable = this.state.tool === 'pen' || this.state.tool === 'highlighter' || this.state.tool === 'eraser';
        if (drawable || this.touchMode) event.preventDefault();
      };
      this.stage.addEventListener('touchstart', stopTouchGesture, { passive: false });
      this.stage.addEventListener('touchmove', stopTouchGesture, { passive: false });
    }

    bindKeys() {
      window.addEventListener('keydown', (event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
          event.preventDefault();
          this.store.undo();
        } else if (event.key === 'ArrowRight') {
          event.preventDefault();
          this.flip(1);
        } else if (event.key === 'ArrowLeft') {
          event.preventDefault();
          this.flip(-1);
        } else if (event.key === 'Escape') {
          this.closePopovers();
        }
      });
    }

    /* ---------- 工具切换 ---------- */

    onPenClick() {
      const isBrush = this.state.tool === 'pen' || this.state.tool === 'highlighter';
      // 从别的工具切过来只切模式，不弹色板；再点一下才弹
      if (!isBrush) {
        this.setTool(this.state.brushKind);
        this.closePopovers();
        return;
      }
      if (this.state.paletteOpen) this.closePalette();
      else this.openPalette();
    }

    onEraserClick() {
      if (this.state.tool !== 'eraser') {
        this.setTool('eraser');
        this.closePopovers();
        return;
      }
      if (this.state.clearOpen) this.closeClearbar();
      else this.openClearbar();
    }

    onSelectClick() {
      this.setTool('select');
      this.closePopovers();
    }

    setBrushKind(kind) {
      this.state.brushKind = kind === 'highlighter' ? 'highlighter' : 'pen';
      this.setTool(this.state.brushKind);
    }

    setTool(tool) {
      this.state.tool = tool;
      const isBrush = tool === 'pen' || tool === 'highlighter';
      if (isBrush) this.state.brushKind = tool;

      document.body.dataset.tool = tool;
      this.toolbar.querySelectorAll('.tool[data-tool]').forEach((btn) => {
        const active = btn.dataset.tool === tool || (btn.dataset.tool === 'pen' && isBrush);
        btn.classList.toggle('is-active', active);
      });
      this.toolbar.querySelectorAll('.more-tool').forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.moreKey === tool);
      });
      this.syncPalette();
      this.syncPointerMode();
      if (this.onToolChanged) this.onToolChanged(tool);

    }

    activeBrush() {
      return this.state.tool === 'highlighter' ? this.state.highlighter : this.state.pen;
    }

    brushOptions() {
      if (this.state.tool === 'eraser') return { tool: 'eraser' };
      if (this.state.tool === 'highlighter') {
        const brush = this.state.highlighter;
        return { tool: 'highlighter', color: brush.color, width: HL_WIDTHS[brush.size], alpha: HL_ALPHA };
      }
      const brush = this.state.pen;
      return { tool: 'pen', color: brush.color, width: PEN_WIDTHS[brush.size] };
    }

    /* ---------- 选择 = 鼠标穿透 ---------- */

    /**
     * 触控优化：触屏设备放大工具栏和缩放手柄，并让“选择”模式不再整窗穿透。
     * 穿透状态下系统没有鼠标坐标，手指也点不到工具栏（触控不产生光标移动），
     * 所以触屏默认改为常驻可点，翻页交给两侧翻页按钮。
     * value 为 null 时按设备是否支持触控自动判断。
     */
    applyTouchMode(value) {
      this.touchModeSetting = value === null || value === undefined ? null : Boolean(value);
      const touchCapable = (navigator.maxTouchPoints || 0) > 0 || this.hardwareTouch;
      this.touchMode = this.touchModeSetting === null ? touchCapable : this.touchModeSetting;
      document.body.classList.toggle('is-touch', touchCapable || this.touchMode);
      this.syncPointerMode();
    }

    /** 主进程检测到触控硬件（个别触控一体机 navigator.maxTouchPoints 为 0） */
    setHardwareTouch(value) {
      this.hardwareTouch = Boolean(value);
      if (this.touchModeSetting === null) {
        this.applyTouchMode(null);
      } else if (this.hardwareTouch) {
        document.body.classList.add('is-touch');
      }
    }

    syncPointerMode() {
      if (!bridge) return;
      const through = !this.touchMode && this.state.tool === 'select' && !this.forceDraw;
      bridge.setPointerMode(through ? 'through' : 'draw');
      this.reportInteractiveRects();
    }

    setForceDraw(force) {
      this.forceDraw = force;
      this.syncPointerMode();
    }

    togglePointerMode() {
      if (this.state.tool === 'select') this.setTool(this.state.brushKind);
      else this.setTool('select');
    }

    /** 工具栏、位置按钮、弹出面板、板中板小窗：这些区域在穿透状态下依然可点 */
    reportInteractiveRects() {
      if (!bridge) return;
      const rects = [];
      const add = (el) => {
        if (!el || el.hidden) return;
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) rects.push({ x: r.x, y: r.y, width: r.width, height: r.height });
      };
      add(this.toolbar);
      add(this.dockExpand);
      add(this.posSwitch);
      add(document.getElementById('side-group-left'));
      add(document.getElementById('side-group-right'));
      add(this.exitShowBtn);
      add(this.palette);
      add(this.clearbar);
      add(this.morePanel);
      document.querySelectorAll('.tool-panel').forEach(add);
      add(document.getElementById('timer-fullscreen'));
      const board = document.getElementById('board');
      if (board && !board.hidden && board.classList.contains('is-small')) add(board);
      bridge.setInteractiveRects(rects);
    }

    /* ---------- 弹窗 ---------- */

    openPalette() {
      this.closeClearbar();
      this.closeMore();
      this.syncPalette();
      this.palette.hidden = false;
      this.state.paletteOpen = true;
      this.place(this.palette, this.toolbar.querySelector('.tool[data-tool="pen"]'));
      this.reportInteractiveRects();
    }

    closePalette() {
      this.palette.hidden = true;
      this.state.paletteOpen = false;
      this.reportInteractiveRects();
    }

    openClearbar() {
      this.closePalette();
      this.closeMore();
      this.clearValue = 0;
      this.clearRange.value = '0';
      this.setRangeFill(0);
      this.clearbar.hidden = false;
      this.state.clearOpen = true;
      this.place(this.clearbar, this.toolbar.querySelector('.tool[data-tool="eraser"]'));
      this.reportInteractiveRects();
    }

    closeClearbar() {
      this.clearbar.hidden = true;
      this.state.clearOpen = false;
      this.reportInteractiveRects();
    }

    toggleMore() {
      // 刚切换完左右位置时，同一位置的连点不打开更多
      if (Date.now() < (this.moreGuardUntil || 0)) return;
      if (this.state.moreOpen) {
        this.closeMore();
        return;
      }
      this.closePalette();
      this.closeClearbar();
      this.morePanel.hidden = false;
      this.state.moreOpen = true;
      this.place(this.morePanel, document.getElementById('btn-more'));
      this.reportInteractiveRects();
    }

    closeMore() {
      this.morePanel.hidden = true;
      this.state.moreOpen = false;
      this.reportInteractiveRects();
    }

    closePopovers() {
      if (this.state.paletteOpen) this.closePalette();
      if (this.state.clearOpen) this.closeClearbar();
      if (this.state.moreOpen) this.closeMore();
    }

    repositionPopovers() {
      if (this.state.paletteOpen) this.place(this.palette, this.toolbar.querySelector('.tool[data-tool="pen"]'));
      if (this.state.clearOpen) this.place(this.clearbar, this.toolbar.querySelector('.tool[data-tool="eraser"]'));
      if (this.state.moreOpen) this.place(this.morePanel, document.getElementById('btn-more'));
      this.reportInteractiveRects();
    }

    /** 面板浮在触发按钮正上方并水平居中，超出屏幕时向内收 */
    place(panel, anchor) {
      if (!anchor) return;
      const gap = 10;
      const rect = anchor.getBoundingClientRect();
      const width = panel.offsetWidth;
      const height = panel.offsetHeight;
      const margin = 12;
      let left = rect.left + rect.width / 2 - width / 2;
      left = Math.min(Math.max(margin, left), Math.max(margin, window.innerWidth - width - margin));
      let top = rect.top - height - gap;
      if (top < margin) top = rect.bottom + gap;
      panel.style.left = `${Math.round(left)}px`;
      panel.style.top = `${Math.round(top)}px`;
    }

    setRangeFill(value) {
      this.clearRange.style.setProperty('--fill', `${value}%`);
    }

    syncPalette() {
      const brush = this.activeBrush();
      const kind = this.state.tool === 'highlighter' ? 'highlighter' : 'pen';
      this.palette.querySelectorAll('[data-kind]').forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.kind === kind);
      });
      this.palette.querySelectorAll('.swatch').forEach((swatch) => {
        swatch.classList.toggle('is-active', swatch.dataset.color.toLowerCase() === brush.color.toLowerCase());
      });
      this.palette.querySelectorAll('.size-btn').forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.size === brush.size);
      });
    }

    /* ---------- 页面与历史 ---------- */

    flip(delta) {
      // 联动生效时 PPT 才是翻页的执行者，笔迹层等它翻完再跟过去
      if (this.syncActive) {
        this.commandSink(delta > 0 ? 'next' : 'prev');
        return;
      }
      this.store.go(delta);
    }

    /** 收到 PPT / WPS 放映页码（0 表示当前没有放映） */
    onSlidePosition(position, total) {
      if (total > 0 && total !== this.store.total) {
        this.store.total = total;
        this.updateSidePage();
      }
      const active = position > 0;
      if (active !== this.syncActive) {
        this.syncActive = active;
        this.toast(active ? '已跟随 PPT 放映页码' : '未检测到放映，翻页只作用于批注层', 2200);
      }
      if (active) this.store.goTo(position);
    }

    afterStoreChange(persist = true) {
      this.engine.setPage(this.store.current());
      document.body.dataset.page = String(this.store.pageNo);
      const demoPage = document.getElementById('demo-page');
      if (demoPage) demoPage.textContent = String(this.store.pageNo);
      this.updateSidePage();
      const undo = document.getElementById('btn-undo');
      if (undo) undo.classList.toggle('is-disabled', !this.store.canUndo());
      if (persist) this.scheduleSave();
    }

    scheduleSave() {
      if (!bridge) return;
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => bridge.saveInk(this.store.serialize()), 350);
    }

    resetSession() {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
      clearTimeout(this.dockTimer);
      this.pointers.clear();
      this.drawing = false;
      this.gesture = null;
      this.forceDraw = false;
      this.state.dockCollapsed = false;
      this.dockMain.hidden = false;
      this.dockMain.classList.remove('is-collapsing');
      this.dockExpand.hidden = true;
      this.closePopovers();
      this.setTool('select');
      this.toastEl.classList.remove('is-visible');
      this.reportInteractiveRects();
    }

    /* ---------- 杂项 ---------- */

    toPoint(event) {
      const rect = this.engine.canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }

    toast(message, duration = 1800) {
      this.toastEl.textContent = App.I18n.t(message);
      this.toastEl.classList.add('is-visible');
      clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => this.toastEl.classList.remove('is-visible'), duration);
    }
  }

  App.UI = UI;
})();
