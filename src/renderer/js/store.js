'use strict';

(function () {
  const App = (window.App = window.App || {});

  let actionSeq = 0;
  const nextActionId = () => {
    actionSeq += 1;
    return `a${actionSeq}`;
  };
  const clone = (value) => JSON.parse(JSON.stringify(value));

  /**
   * 逐页墨迹仓库。
   * 每页保存一串 action，按顺序重放即可还原画面：
   *   { kind: 'stroke' | 'erase', tool, color, width, alpha, points: [{x, y}] }
   *   { kind: 'clear' }  —— 滑动清屏留下的“清空”动作，可被撤销
   *   { kind: 'replace', actions } —— 移动 / 缩放 / 删除后的整页快照，同样可撤销
   */
  class Store {
    constructor() {
      this.pages = new Map();
      this.redos = new Map();
      this.pageNo = 1;
      this.total = 1;
      this.onChange = null;
    }

    page(n) {
      let page = this.pages.get(n);
      if (!page) {
        page = { pageNo: n, actions: [] };
        this.pages.set(n, page);
      }
      return page;
    }

    current() {
      return this.page(this.pageNo);
    }

    actions() {
      return this.current().actions;
    }

    add(action) {
      if (!action.id) action.id = nextActionId();
      this.current().actions.push(action);
      this.redos.set(this.pageNo, []);
      this.changed();
    }

    /** 当前真正可见的笔迹：最后一次整页快照或清屏之后的内容 */
    effectiveActions() {
      const list = this.actions();
      for (let i = list.length - 1; i >= 0; i -= 1) {
        if (list[i].kind === 'replace') return list[i].actions.concat(list.slice(i + 1));
        if (list[i].kind === 'clear') return list.slice(i + 1);
      }
      return list.slice();
    }

    /** 把整页替换成给定快照（用于移动、缩放、删除），可撤销 */
    replaceWith(actions) {
      this.add({ kind: 'replace', actions: clone(actions) });
    }

    snapshot() {
      return clone(this.effectiveActions());
    }

    canUndo() {
      return this.actions().length > 0;
    }

    canRedo() {
      return (this.redos.get(this.pageNo) || []).length > 0;
    }

    undo() {
      const actions = this.actions();
      if (!actions.length) return false;
      const stack = this.redos.get(this.pageNo) || [];
      stack.push(actions.pop());
      this.redos.set(this.pageNo, stack);
      this.changed();
      return true;
    }

    redo() {
      const stack = this.redos.get(this.pageNo) || [];
      if (!stack.length) return false;
      this.current().actions.push(stack.pop());
      this.changed();
      return true;
    }

    hasInk() {
      const actions = this.effectiveActions();
      for (let i = actions.length - 1; i >= 0; i -= 1) {
        const kind = actions[i].kind;
        if (kind === 'stroke' || kind === 'erase' || kind === 'image') return true;
      }
      return false;
    }

    clearPage() {
      if (!this.hasInk()) return false;
      this.add({ kind: 'clear' });
      return true;
    }

    go(delta) {
      return this.goTo(this.pageNo + delta);
    }

    goTo(pageNo) {
      const next = Math.max(1, pageNo);
      if (next === this.pageNo) return this.pageNo;
      this.pageNo = next;
      this.total = Math.max(this.total, next);
      // 翻页只切换视图，不把整本笔迹重新序列化写盘，避免老电脑卡顿
      this.changed(false);
      return this.pageNo;
    }

    reset() {
      this.pages.clear();
      this.redos.clear();
      this.pageNo = 1;
      this.total = 1;
      this.changed(false);
    }

    serialize() {
      const pages = [];
      this.pages.forEach((page) => {
        if (!page.actions.length) return;
        pages.push({
          pageNo: page.pageNo,
          actions: page.actions.map((action) => {
            if (!action.points) return action;
            return {
              ...action,
              points: action.points.map((p) => ({ x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10 })),
            };
          }),
        });
      });
      return { version: 1, savedAt: Date.now(), pageNo: this.pageNo, pages };
    }

    restore(data) {
      if (!data || !Array.isArray(data.pages)) return false;
      this.pages.clear();
      this.redos.clear();
      data.pages.forEach((page) => {
        if (typeof page.pageNo !== 'number') return;
        const actions = page.actions || [];
        const assign = (list) => {
          list.forEach((action) => {
            if (!action.id) action.id = nextActionId();
            if (action.kind === 'replace' && Array.isArray(action.actions)) assign(action.actions);
          });
        };
        assign(actions);
        this.pages.set(page.pageNo, { pageNo: page.pageNo, actions });
      });
      if (typeof data.pageNo === 'number') this.pageNo = Math.max(1, data.pageNo);
      return true;
    }

    changed(persist = true) {
      if (this.onChange) this.onChange(persist);
    }
  }

  App.Store = Store;
})();
