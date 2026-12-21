'use strict';

(function () {
  const App = (window.App = window.App || {});
  const { Store, InkEngine } = App;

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

  /** 点到线段的距离，用于点选笔迹 */
  function distanceToSegment(point, a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = dx * dx + dy * dy;
    let t = length ? ((point.x - a.x) * dx + (point.y - a.y) * dy) / length : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
  }

  /**
   * 板中板：纯绿底黑板，多页，默认全屏。
   * 底栏左侧收起 / 小窗 / 截取，中间 选择·笔·橡皮·撤销·恢复，右侧 ‹ 页码 › 与加页。
   */
  class Board {
    constructor(mainStore, notify) {
      this.mainStore = mainStore;
      this.notify = notify || (() => {});
      this.root = document.getElementById('board');
      this.canvas = document.getElementById('board-ink');
      this.stage = document.getElementById('board-stage');
      this.engine = new InkEngine(this.canvas, { manageCss: false });
      this.store = new Store();
      this.pageLabel = document.getElementById('board-page');
      this.palette = document.getElementById('board-palette');
      this.selectionBox = document.getElementById('board-selection');
      this.onClose = null;

      this.isOpen = false;
      this.drawing = false;
      this.drag = null;
      this.selection = null;
      this.selGesture = null;
      this.state = {
        tool: 'pen',
        small: false,
        smallWidth: 0,
        paletteOpen: false,
        clearOpen: false,
        clearValue: 0,
        pen: { color: '#ffffff', size: 'medium' },
      };

      this.buildToolbar();
      this.buildPalette();
      this.bind();
      this.engine.setPage(this.store.current());
      this.updateToolUi();
      this.updatePageUi();
      this.updateHistoryUi();
    }

    /* ---------- 构建 ---------- */

    buildToolbar() {
      const bar = document.getElementById('board-toolbar');
      const clone = (selector) => {
        const button = document.querySelector(selector).cloneNode(true);
        button.removeAttribute('id');
        bar.appendChild(button);
        return button;
      };
      this.btnSelect = clone('.tool[data-tool="select"]');
      this.btnSelect.title = '选择（点选笔迹，可移动、缩放、删除）';
      this.btnPen = clone('.tool[data-tool="pen"]');
      this.btnEraser = clone('.tool[data-tool="eraser"]');

      // 板中板保留自己的撤销 / 重做，不依赖主工具栏按钮
      const makeHistoryButton = (action, label, paths) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'tool';
        button.dataset.boardAction = action;
        button.title = label;
        button.setAttribute('aria-label', label);
        button.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
        bar.appendChild(button);
        return button;
      };
      this.btnUndo = makeHistoryButton('undo', '撤销', '<path d="M9 8H5V4"/><path d="M5.5 8.5A7 7 0 1112 19"/>');
      this.btnRedo = makeHistoryButton('redo', '重做', '<path d="M15 8h4V4"/><path d="M18.5 8.5A7 7 0 1012 19"/>');
    }

    buildPalette() {
      const wrap = document.getElementById('board-colors');
      COLORS.forEach((color) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'swatch';
        button.dataset.color = color;
        button.style.background = color;
        wrap.appendChild(button);
      });
    }

    press(target, handler, options) {
      App.bindButton(target, handler, options);
    }

    bind() {
      this.press(this.btnSelect, () => {
        this.setTool('select');
        this.closePalette();
      });
      this.press(this.btnPen, () => this.onPenClick());
      this.press(this.btnEraser, () => {
        const wasEraser = this.state.tool === 'eraser';
        this.setTool('eraser');
        this.closePalette();
        // 再点一次橡皮弹出滑动清屏，和底层工具栏一致
        if (wasEraser) this.toggleClearbar();
        else this.closeClearbar();
      });
      this.press(this.btnUndo, () => this.undo());
      this.press(this.btnRedo, () => this.redo());

      this.press(document.getElementById('board-close'), () => this.close());
      this.press(document.getElementById('board-size'), () => this.toggleSmall());
      this.press(document.getElementById('board-capture'), () => this.captureToPage());
      this.press(document.getElementById('board-prev'), () => this.goPage(-1));
      this.press(document.getElementById('board-next'), () => this.nextOrAdd());

      this.press(this.palette, (event) => {
        const swatch = event.target.closest('.swatch');
        if (swatch) {
          this.state.pen.color = swatch.dataset.color;
          this.syncPalette();
          return;
        }
        const sizeBtn = event.target.closest('.size-btn');
        if (sizeBtn) {
          this.state.pen.size = sizeBtn.dataset.size;
          this.syncPalette();
        }
      });

      this.bindCanvas();
      this.bindSelection();
      this.bindClearbar();
      this.bindDrag();
      this.bindResize();
      window.addEventListener('resize', () => {
        if (this.isOpen) {
          this.updateRatio();
          this.updateSelectionBox();
        }
      });

      // 板中板打开时接管方向键与 Esc，避免同时翻动下层 PPT 页码
      window.addEventListener(
        'keydown',
        (event) => {
          if (!this.isOpen) return;
          if (event.key === 'Escape') {
            if (this.state.clearOpen) this.closeClearbar();
            else if (this.selection) this.clearSelection();
            else this.close();
            event.stopPropagation();
          } else if ((event.key === 'Delete' || event.key === 'Backspace') && this.selection) {
            event.preventDefault();
            event.stopPropagation();
            this.deleteSelection();
          } else if (event.key === 'ArrowRight') {
            event.preventDefault();
            event.stopPropagation();
            this.goPage(1);
          } else if (event.key === 'ArrowLeft') {
            event.preventDefault();
            event.stopPropagation();
            this.goPage(-1);
          }
        },
        true,
      );
    }

    bindCanvas() {
      this.pointers = new Set();

      this.canvas.addEventListener('pointerdown', (event) => {
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        this.closePalette();
        this.closeClearbar();
        if (this.state.tool === 'select') {
          this.beginSelect(event);
          return;
        }
        const options = this.brushOptions();
        if (!options) return;
        this.pointers.add(event.pointerId);
        try {
          this.canvas.setPointerCapture(event.pointerId);
        } catch (err) {
          /* 合成事件或已释放的指针直接跳过捕获 */
        }
        this.drawing = true;
        this.engine.begin(event.pointerId, options, this.point(event));
        event.preventDefault();
      });

      // 移动与收笔挂在 window 上：手指划出板中板边界也不会断笔
      window.addEventListener(
        'pointermove',
        (event) => {
          if (this.selGesture && this.selGesture.mode === 'move' && this.selGesture.id === event.pointerId) {
            this.moveSelection(this.point(event));
            event.preventDefault();
            return;
          }
          if (!this.pointers.has(event.pointerId)) return;
          const coalesced = event.getCoalescedEvents ? event.getCoalescedEvents() : [];
          const list = coalesced.length ? coalesced : [event];
          for (let i = 0; i < list.length; i += 1) this.engine.extend(event.pointerId, this.point(list[i]));
          event.preventDefault();
        },
        { capture: true, passive: false },
      );

      const finish = (event) => {
        if (event && event.pointerId !== undefined && this.pointers.has(event.pointerId)) {
          this.pointers.delete(event.pointerId);
          const stroke = this.engine.end(event.pointerId);
          if (stroke) {
            this.store.add(stroke);
            this.engine.renderAll();
            this.updateHistoryUi();
          }
        } else if (event && event.pointerId !== undefined && this.pointers.size && !this.pointers.has(event.pointerId)) {
          return;
        }
        this.drawing = this.pointers.size > 0;
        if (this.selGesture && (!event || event.pointerId === this.selGesture.id)) this.selGesture = null;
      };
      window.addEventListener('pointerup', finish, true);
      window.addEventListener('pointercancel', finish, true);

      const stopTouchGesture = (event) => {
        if (this.state.tool !== 'select') event.preventDefault();
      };
      this.canvas.addEventListener('touchstart', stopTouchGesture, { passive: false });
      this.canvas.addEventListener('touchmove', stopTouchGesture, { passive: false });
    }

    /* ---------- 选择：选中笔迹后可移动、缩放、删除 ---------- */

    bindSelection() {
      this.selectionBox.querySelectorAll('.sel-handle').forEach((handle) => {
        let gesture = null;

        handle.addEventListener('pointerdown', (event) => {
          if (!this.selection) return;
          event.stopPropagation();
          event.preventDefault();
          const id = this.selection.id;
          this.store.replaceWith(this.store.snapshot());
          this.selection = this.store.effectiveActions().find((action) => action.id === id) || null;
          if (!this.selection) return;
          const bounds = this.selectionBounds();
          gesture = {
            corner: handle.dataset.corner,
            anchor: {
              x: handle.dataset.corner.includes('w') ? bounds.x + bounds.w : bounds.x,
              y: handle.dataset.corner.includes('n') ? bounds.y + bounds.h : bounds.y,
            },
            baseW: Math.max(bounds.w, 1),
            baseH: Math.max(bounds.h, 1),
            points: this.selection.points.map((point) => ({ x: point.x, y: point.y })),
            width: this.selection.width,
          };
          this.selGesture = { mode: 'resize', gesture };
          handle.setPointerCapture(event.pointerId);
          this.updateHistoryUi();
        });

        handle.addEventListener('pointermove', (event) => {
          if (!gesture || !this.selection) return;
          const logical = this.point(event);
          const scaleX = Math.max(0.12, Math.abs(logical.x - gesture.anchor.x) / gesture.baseW);
          const scaleY = Math.max(0.12, Math.abs(logical.y - gesture.anchor.y) / gesture.baseH);
          this.selection.points = gesture.points.map((point) => ({
            x: gesture.anchor.x + (point.x - gesture.anchor.x) * scaleX,
            y: gesture.anchor.y + (point.y - gesture.anchor.y) * scaleY,
          }));
          this.selection.width = gesture.width * Math.sqrt(scaleX * scaleY);
          this.engine.renderAll();
          this.updateSelectionBox();
          event.preventDefault();
        });

        const stop = () => {
          gesture = null;
          this.selGesture = null;
        };
        handle.addEventListener('pointerup', stop);
        handle.addEventListener('pointercancel', stop);
      });

      this.press(document.getElementById('board-sel-delete'), () => this.deleteSelection());
    }

    beginSelect(event) {
      const point = this.point(event);
      const hit = this.hitTest(point);
      if (!hit) {
        this.clearSelection();
        return;
      }
      if (!this.selection || this.selection.id !== hit.id) this.select(hit);
      this.selGesture = { mode: 'move', last: point, snapshotted: false };
      this.canvas.setPointerCapture(event.pointerId);
      this.updateSelectionBox();
      event.preventDefault();
    }

    moveSelection(point) {
      const gesture = this.selGesture;
      if (!gesture || !this.selection) return;
      const dx = point.x - gesture.last.x;
      const dy = point.y - gesture.last.y;

      // 第一次真正拖动时才落快照，单纯点选不产生多余历史
      if (!gesture.snapshotted) {
        if (Math.abs(dx) < 0.6 && Math.abs(dy) < 0.6) return;
        const id = this.selection.id;
        this.store.replaceWith(this.store.snapshot());
        this.selection = this.store.effectiveActions().find((action) => action.id === id) || null;
        if (!this.selection) return;
        gesture.snapshotted = true;
        this.updateHistoryUi();
      }

      gesture.last = point;
      this.selection.points.forEach((item) => {
        item.x += dx;
        item.y += dy;
      });
      this.engine.renderAll();
      this.updateSelectionBox();
    }

    select(action) {
      this.selection = action;
      this.updateSelectionBox();
    }

    clearSelection() {
      this.selection = null;
      this.selGesture = null;
      this.selectionBox.hidden = true;
    }

    deleteSelection() {
      if (!this.selection) return;
      const id = this.selection.id;
      const remaining = this.store.effectiveActions().filter((action) => action.id !== id);
      this.store.replaceWith(remaining);
      this.clearSelection();
      this.engine.renderAll();
      this.updateHistoryUi();
    }

    selectionBounds() {
      if (!this.selection || !this.selection.points || !this.selection.points.length) return null;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      this.selection.points.forEach((point) => {
        if (point.x < minX) minX = point.x;
        if (point.y < minY) minY = point.y;
        if (point.x > maxX) maxX = point.x;
        if (point.y > maxY) maxY = point.y;
      });
      const pad = Math.max((this.selection.width || 2) / 2, 4);
      return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
    }

    updateSelectionBox() {
      const bounds = this.selectionBounds();
      if (!bounds) {
        this.selectionBox.hidden = true;
        return;
      }
      const stageRect = this.stage.getBoundingClientRect();
      const logicalW = Math.max(1, this.canvas.width / this.engine.dpr);
      const logicalH = Math.max(1, this.canvas.height / this.engine.dpr);
      const scaleX = stageRect.width / logicalW;
      const scaleY = stageRect.height / logicalH;
      this.selectionBox.hidden = false;
      this.selectionBox.style.left = `${bounds.x * scaleX}px`;
      this.selectionBox.style.top = `${bounds.y * scaleY}px`;
      this.selectionBox.style.width = `${Math.max(bounds.w * scaleX, 12)}px`;
      this.selectionBox.style.height = `${Math.max(bounds.h * scaleY, 12)}px`;
    }

    /** 找到点击位置下最上层的笔迹 */
    hitTest(point) {
      const actions = this.store.effectiveActions();
      for (let i = actions.length - 1; i >= 0; i -= 1) {
        const action = actions[i];
        if (action.kind !== 'stroke' || !action.points || !action.points.length) continue;
        const radius = Math.max((action.width || 2) / 2, 6) + 5;
        const points = action.points;
        if (points.length === 1) {
          if (Math.hypot(point.x - points[0].x, point.y - points[0].y) <= radius) return action;
          continue;
        }
        for (let j = 1; j < points.length; j += 1) {
          if (distanceToSegment(point, points[j - 1], points[j]) <= radius) return action;
        }
      }
      return null;
    }

    bindDrag() {
      // 小窗时拖底栏空白处或左上角“板中板”标签即可移动
      const handles = [document.getElementById('board-bar'), this.root.querySelector('.board__tag')];

      handles.forEach((handle) => {
        App.PointerDrag({
          target: handle,
          filter: (event) => this.state.small && !event.target.closest('button'),
          onStart: (event) => {
            const rect = this.root.getBoundingClientRect();
            this.root.style.right = 'auto';
            this.root.style.bottom = 'auto';
            this.root.style.left = `${rect.left}px`;
            this.root.style.top = `${rect.top}px`;
            this.drag = { id: event.pointerId };
            return { dx: event.clientX - rect.left, dy: event.clientY - rect.top };
          },
          onMove: (event, offset) => {
            const maxX = window.innerWidth - this.root.offsetWidth;
            const maxY = window.innerHeight - this.root.offsetHeight;
            const x = Math.min(Math.max(0, event.clientX - offset.dx), maxX);
            const y = Math.min(Math.max(0, event.clientY - offset.dy), maxY);
            this.root.style.left = `${x}px`;
            this.root.style.top = `${y}px`;
          },
          onEnd: () => {
            if (!this.drag) return;
            this.drag = null;
            if (this.onLayoutChange) this.onLayoutChange();
          },
        });
      });
    }

    bindResize() {
      const handle = document.getElementById('board-resize');
      let gesture = null;

      App.PointerDrag({
        target: handle,
        threshold: 2,
        stopPropagation: true,
        filter: () => this.state.small,
        onStart: (event) => {
          const rect = this.root.getBoundingClientRect();
          gesture = {
            x: event.clientX,
            y: event.clientY,
            width: rect.width,
            left: rect.left,
            top: rect.top,
          };
          this.root.style.left = `${rect.left}px`;
          this.root.style.top = `${rect.top}px`;
          this.root.style.right = 'auto';
          this.root.style.bottom = 'auto';
          return gesture;
        },
        onMove: (event) => {
          if (!gesture) return;
          const ratio = window.innerWidth / Math.max(1, window.innerHeight);
          const dx = event.clientX - gesture.x;
          const dy = (event.clientY - gesture.y) * ratio;
          const delta = Math.abs(dx) >= Math.abs(dy) ? dx : dy;
          const minWidth = Math.min(360, window.innerWidth - 16);
          const width = Math.min(Math.max(minWidth, gesture.width + delta), window.innerWidth - 16);
          this.root.style.width = `${Math.round(width)}px`;
          this.state.smallWidth = Math.round(width);

          // 保持原始宽高比，只缩放显示，不重排或重建全屏笔迹位图
          const rect = this.root.getBoundingClientRect();
          this.root.style.left = `${Math.min(Math.max(8, gesture.left), Math.max(8, window.innerWidth - rect.width - 8))}px`;
          this.root.style.top = `${Math.min(Math.max(8, gesture.top), Math.max(8, window.innerHeight - rect.height - 8))}px`;
          this.updateSelectionBox();
          if (!this.layoutRaf) {
            this.layoutRaf = requestAnimationFrame(() => {
              this.layoutRaf = null;
              if (this.onLayoutChange) this.onLayoutChange();
            });
          }
        },
        onEnd: () => {
          if (!gesture) return;
          gesture = null;
          if (this.onLayoutChange) this.onLayoutChange();
        },
      });
    }

    /* ---------- 开关 ---------- */

    open() {
      this.isOpen = true;
      this.root.hidden = false;
      this.root.classList.toggle('is-small', this.state.small);
      this.root.dataset.tool = this.state.tool;
      this.updateRatio();
      this.engine.resize();
      this.engine.setPage(this.store.current());
      this.updateToolUi();
      this.updatePageUi();
      this.updateHistoryUi();
      this.updateSelectionBox();
      if (this.onOpen) this.onOpen();
    }

    /** 小窗跟随全屏宽高比，保证缩小时笔迹等比缩放 */
    updateRatio() {
      const ratio = `${window.innerWidth} / ${window.innerHeight}`;
      this.root.style.setProperty('--board-ratio', ratio);
    }

    close() {
      App.lockButtons(360);
      this.isOpen = false;
      this.drawing = false;
      this.root.hidden = true;
      this.clearSelection();
      this.closePalette();
      this.closeClearbar();
      if (this.onClose) this.onClose();
    }

    reset() {
      this.isOpen = false;
      this.drawing = false;
      this.drag = null;
      this.pointers.clear();
      this.root.hidden = true;
      this.root.classList.remove('is-small');
      this.root.dataset.tool = 'pen';
      this.root.style.left = '';
      this.root.style.top = '';
      this.root.style.right = '';
      this.root.style.bottom = '';
      this.root.style.width = '';
      this.clearSelection();
      this.closePalette();
      this.closeClearbar();
      if (this.clearRaf) cancelAnimationFrame(this.clearRaf);
      this.clearRaf = null;

      this.store.reset();
      this.state.tool = 'pen';
      this.state.small = false;
      this.state.smallWidth = 0;
      this.state.clearValue = 0;
      this.state.pen = { color: '#ffffff', size: 'medium' };
      this.engine.live.clear();
      this.engine.setPage(this.store.current());
      this.updateToolUi();
      this.updatePageUi();
      this.updateHistoryUi();
      if (this.onClose) this.onClose();
    }

    /* ---------- 工具栏 ---------- */

    onPenClick() {
      if (this.state.tool !== 'pen') {
        this.setTool('pen');
        this.closePalette();
        return;
      }
      if (this.state.paletteOpen) this.closePalette();
      else this.openPalette();
    }

    setTool(tool) {
      if (tool !== 'eraser') this.closeClearbar();
      if (tool !== 'select') this.clearSelection();
      this.state.tool = tool;
      this.root.dataset.tool = tool;
      this.updateToolUi();
    }

    updateToolUi() {
      const active = this.state.tool;
      this.btnSelect.classList.toggle('is-active', active === 'select');
      this.btnPen.classList.toggle('is-active', active === 'pen');
      this.btnEraser.classList.toggle('is-active', active === 'eraser');
    }

    /** 板中板始终使用自己的工具，与希沃一致 */
    brushOptions() {
      if (this.state.tool === 'select') return null;
      if (this.state.tool === 'eraser') return { tool: 'eraser' };
      return { tool: 'pen', color: this.state.pen.color, width: PEN_WIDTHS[this.state.pen.size] };
    }

    /* ---------- 色板 ---------- */

    openPalette() {
      this.closeClearbar();
      this.syncPalette();
      this.palette.hidden = false;
      this.state.paletteOpen = true;
    }

    closePalette() {
      this.palette.hidden = true;
      this.state.paletteOpen = false;
      if (this.onLayoutChange) this.onLayoutChange();
    }

    syncPalette() {
      const pen = this.state.pen;
      this.palette.querySelectorAll('.swatch').forEach((swatch) => {
        swatch.classList.toggle('is-active', swatch.dataset.color.toLowerCase() === pen.color.toLowerCase());
      });
      this.palette.querySelectorAll('.size-btn').forEach((button) => {
        button.classList.toggle('is-active', button.dataset.size === pen.size);
      });
    }

    /* ---------- 滑动清屏 ---------- */

    bindClearbar() {
      const range = document.getElementById('board-clear-range');
      const fill = (value) => range.style.setProperty('--fill', `${value}%`);

      range.addEventListener('input', () => {
        const value = Number(range.value);
        this.state.clearValue = value;
        fill(value);
        if (value >= 96) {
          this.store.add({ kind: 'clear' });
          this.engine.renderAll();
          this.updateHistoryUi();
          this.updatePageUi();
          this.closeClearbar();
          if (this.notify) this.notify('已清空板中板本页，可撤销');
        }
      });

      // 松手回弹到 0，只有滑到底才清屏
      window.addEventListener('pointerup', () => {
        if (!this.state.clearOpen) return;
        this.springClear();
      });
      range.addEventListener('pointerdown', () => {
        if (this.clearRaf) {
          cancelAnimationFrame(this.clearRaf);
          this.clearRaf = null;
        }
      });
    }

    /** 没滑到底就松手：板中板清屏条也平滑弹回 0 */
    springClear() {
      const range = document.getElementById('board-clear-range');
      const from = this.state.clearValue;
      if (from <= 0) {
        range.value = '0';
        range.style.setProperty('--fill', '0%');
        return;
      }
      const start = performance.now();
      const tick = (now) => {
        const t = Math.min(1, (now - start) / 180);
        const value = Math.round(from * (1 - t));
        this.state.clearValue = value;
        range.value = String(value);
        range.style.setProperty('--fill', `${value}%`);
        if (t < 1 && this.state.clearOpen) {
          this.clearRaf = requestAnimationFrame(tick);
        } else {
          this.clearRaf = null;
          this.state.clearValue = 0;
          range.value = '0';
          range.style.setProperty('--fill', '0%');
        }
      };
      this.clearRaf = requestAnimationFrame(tick);
    }

    toggleClearbar() {
      if (this.state.clearOpen) this.closeClearbar();
      else this.openClearbar();
    }

    openClearbar() {
      this.closePalette();
      const bar = document.getElementById('board-clearbar');
      const range = document.getElementById('board-clear-range');
      this.state.clearValue = 0;
      range.value = '0';
      range.style.setProperty('--fill', '0%');
      bar.hidden = false;
      this.state.clearOpen = true;
      if (this.onLayoutChange) this.onLayoutChange();
    }

    closeClearbar() {
      const bar = document.getElementById('board-clearbar');
      if (!bar) return;
      bar.hidden = true;
      this.state.clearOpen = false;
      if (this.onLayoutChange) this.onLayoutChange();
    }

    /* ---------- 页与历史 ---------- */

    goPage(delta) {
      const next = this.store.pageNo + delta;
      if (next < 1 || next > this.pageTotal()) return;
      this.clearSelection();
      this.store.goTo(next);
      this.engine.setPage(this.store.current());
      this.updatePageUi();
      this.updateHistoryUi();
    }

    /** 不在最后一页时翻到下一页；在最后一页时变成加页 */
    nextOrAdd() {
      if (this.store.pageNo >= this.pageTotal()) this.newPage();
      else this.goPage(1);
    }

    /** 板中板总页数，与页码一起显示成 3 / 5 */
    pageTotal() {
      let max = 1;
      this.store.pages.forEach((_page, pageNo) => {
        if (pageNo > max) max = pageNo;
      });
      return Math.max(max, this.store.pageNo);
    }

    newPage() {
      let max = 0;
      this.store.pages.forEach((page) => {
        if (page.pageNo > max) max = page.pageNo;
      });
      this.clearSelection();
      this.store.goTo(Math.max(max + 1, this.store.pageNo + 1));
      this.engine.setPage(this.store.current());
      this.updatePageUi();
      this.updateHistoryUi();
    }

    undo() {
      this.clearSelection();
      if (!this.store.undo()) return;
      this.engine.renderAll();
      this.updateHistoryUi();
      this.updatePageUi();
    }

    redo() {
      this.clearSelection();
      if (!this.store.redo()) return;
      this.engine.renderAll();
      this.updateHistoryUi();
      this.updatePageUi();
    }

    updatePageUi() {
      const total = this.pageTotal();
      const atLast = this.store.pageNo >= total;
      this.pageLabel.textContent = `${this.store.pageNo} / ${total}`;
      const prev = document.getElementById('board-prev');
      const next = document.getElementById('board-next');
      prev.classList.toggle('is-disabled', this.store.pageNo <= 1);
      next.classList.toggle('is-add', atLast);
      next.title = App.I18n.t(atLast ? '加页' : '下一页');
      next.setAttribute('aria-label', App.I18n.t(atLast ? '加页' : '下一页'));
    }

    updateHistoryUi() {
      this.btnUndo.classList.toggle('is-disabled', !this.store.canUndo());
      this.btnRedo.classList.toggle('is-disabled', !this.store.canRedo());
    }

    /* ---------- 小窗 / 截取 ---------- */

    toggleSmall() {
      App.lockButtons(300);
      if (this.state.small) this.state.smallWidth = Math.round(this.root.getBoundingClientRect().width);
      this.state.small = !this.state.small;
      this.root.classList.toggle('is-small', this.state.small);
      this.root.style.left = '';
      this.root.style.top = '';
      this.root.style.right = '';
      this.root.style.bottom = '';
      this.root.style.width = this.state.small && this.state.smallWidth ? `${this.state.smallWidth}px` : '';
      this.updateRatio();
      this.engine.resize();
      this.engine.renderAll();
      this.closePalette();
      this.updateSelectionBox();
      if (this.onLayoutChange) this.onLayoutChange();
    }

    captureToPage() {
      if (!this.store.hasInk()) {
        this.notify('板中板还是空的，没有可截取的内容');
        return;
      }
      const src = this.canvas.toDataURL('image/png');
      this.mainStore.add({
        kind: 'image',
        src,
        x: 0,
        y: 0,
        width: window.innerWidth,
        height: window.innerHeight,
      });
      this.close();
      this.notify('已截取到当前页，可撤销');
    }

    /* ---------- 坐标 ---------- */

    point(event) {
      const rect = this.canvas.getBoundingClientRect();
      const width = rect.width || 1;
      const height = rect.height || 1;
      const logicalWidth = this.canvas.width / this.engine.dpr;
      const logicalHeight = this.canvas.height / this.engine.dpr;
      return {
        x: ((event.clientX - rect.left) / width) * logicalWidth,
        y: ((event.clientY - rect.top) / height) * logicalHeight,
      };
    }

    view() {
      return {
        open: this.isOpen,
        tool: this.state.tool,
        small: this.state.small,
        smallWidth: this.state.smallWidth,
        page: this.store.pageNo,
        total: this.pageTotal(),
        paletteOpen: this.state.paletteOpen,
        clearOpen: this.state.clearOpen,
        selected: Boolean(this.selection),
        canUndo: this.store.canUndo(),
        canRedo: this.store.canRedo(),
        actions: this.store.actions().length,
      };
    }
  }

  App.Board = Board;
})();
