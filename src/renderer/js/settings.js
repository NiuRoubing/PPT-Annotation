'use strict';

(function () {
  const App = (window.App = window.App || {});
  const DEFAULT_ORDER = ['select', 'pen', 'eraser', 'undo', 'collapse', 'more', 'magnifier', 'board', 'piano', 'timer', 'roll'];

  /**
   * 主工具栏布局：设置窗口保存在主进程，这里只负责把顺序和固定的工具应用到工具栏。
   * “更多”里已固定到工具栏的功能会自动从列表移除，避免重复入口。
   */
  class ToolbarLayout {
    constructor(ui) {
      this.ui = ui;
      this.order = DEFAULT_ORDER.slice();
      this.pinned = [];
      this.apply();
    }

    isPinned(key) {
      return this.pinned.includes(key);
    }

    elementFor(key) {
      if (key === 'select' || key === 'pen' || key === 'eraser') {
        return this.ui.toolbar.querySelector(`.tool[data-tool="${key}"]`);
      }
      if (key === 'undo') return document.getElementById('btn-undo');
      if (key === 'collapse') return document.getElementById('btn-collapse');
      if (key === 'more') return document.getElementById('btn-more');
      return document.getElementById(`tool-${key}`);
    }

    ensureExtraButton(item) {
      let btn = document.getElementById(`tool-${item.key}`);
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.id = `tool-${item.key}`;
        btn.className = 'tool more-tool';
        btn.dataset.moreKey = item.key;
        btn.innerHTML = item.icon;
      }
      btn.title = App.I18n.t(item.label);
      btn.setAttribute('aria-label', App.I18n.t(item.label));
      return btn;
    }

    apply() {
      this.order.forEach((key) => {
        const extra = App.MORE_ITEMS.find((item) => item.key === key);
        const element = extra ? this.ensureExtraButton(extra) : this.elementFor(key);
        if (!element) return;
        if (extra) element.hidden = !this.isPinned(key);
        this.ui.toolbar.appendChild(element);
      });
      this.ui.buildMorePanel();
      App.I18n.apply(this.ui.toolbar);
      this.ui.repositionPopovers();
    }

    update(settings) {
      if (!settings) return;
      if (Array.isArray(settings.order) && settings.order.length) {
        this.order = settings.order.filter((key) => typeof key === 'string');
        DEFAULT_ORDER.forEach((key) => {
          if (!this.order.includes(key)) this.order.push(key);
        });
      }
      if (Array.isArray(settings.pinned)) {
        this.pinned = settings.pinned.filter((key) => App.MORE_ITEMS.some((item) => item.key === key));
      }
      this.apply();
    }
  }

  App.ToolbarLayout = ToolbarLayout;
})();
