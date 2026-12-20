'use strict';

(function () {
  const bridge = window.pptAnno || null;
  const BASE_KEYS = ['select', 'pen', 'eraser', 'undo', 'collapse', 'more'];
  const DEFAULT_ORDER = ['select', 'pen', 'eraser', 'undo', 'collapse', 'more', 'magnifier', 'board', 'piano', 'timer', 'roll'];
  const ICONS = {
    select: '<path d="M6 3l12 8.5-5.4 1.2L10.2 19 6 3z"/>',
    pen: '<path d="M4 20l1-4.5L15.5 5a2.1 2.1 0 013 3L8 18.5 4 20z"/>',
    eraser: '<path d="M8.5 20H20"/><path d="M4.6 15.1l5-5a2 2 0 012.8 0l3.5 3.5a2 2 0 010 2.8L12.5 20H9l-4.4-4.4a.7.7 0 010-.5z"/>',
    undo: '<path d="M9 8H5V4"/><path d="M5.5 8.5A7 7 0 1112 19"/>',
    collapse: '<path d="M6 9l6 6 6-6"/>',
    more: '<circle cx="6" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.1" fill="currentColor" stroke="none"/><circle cx="18" cy="12" r="1.1" fill="currentColor" stroke="none"/>',
    magnifier: '<circle cx="10.5" cy="10.5" r="6.2"/><path d="M15.2 15.2L21 21"/>',
    board: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
    piano: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7.5 5v9M12 5v9M16.5 5v9"/>',
    timer: '<circle cx="12" cy="13" r="8"/><path d="M12 8.5V13l3 2M9 2.5h6"/>',
    roll: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><circle cx="8.5" cy="8.5" r="1.25" fill="currentColor" stroke="none"/><circle cx="15.5" cy="8.5" r="1.25" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.25" fill="currentColor" stroke="none"/><circle cx="8.5" cy="15.5" r="1.25" fill="currentColor" stroke="none"/><circle cx="15.5" cy="15.5" r="1.25" fill="currentColor" stroke="none"/>',
  };
  const LABELS = {
    select: '选择', pen: '笔', eraser: '橡皮', undo: '撤销', collapse: '收起工具栏', more: '更多',
    magnifier: '放大', board: '板中板', piano: '钢琴', timer: '计时', roll: '点名',
  };
  const TOOLBAR = document.getElementById('strip-toolbar');
  const MORES = document.getElementById('strip-more');
  const languageSelect = document.getElementById('language');
  const touchToggle = document.getElementById('touch-mode');
  const toastEl = document.getElementById('toast');

  let order = DEFAULT_ORDER.slice();
  let pinned = [];
  let touchMode = null;
  let drag = null;
  let toastTimer = null;
  let initialized = false;

  const t = (key) => App.I18n.t(key);
  const isExtra = (key) => !BASE_KEYS.includes(key);
  const onToolbar = (key) => !isExtra(key) || pinned.includes(key);

  function toast(message) {
    toastEl.textContent = message;
    toastEl.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), 1800);
  }

  function iconSvg(key) {
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[key]}</svg>`;
  }

  function chip(key, options = {}) {
    const el = document.createElement('div');
    el.className = 'chip';
    el.dataset.key = key;
    el.title = t(LABELS[key]);
    el.innerHTML = iconSvg(key);
    if (options.removable) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'chip__remove';
      remove.textContent = '×';
      remove.title = t('已固定到工具栏，拖回“更多”可取消');
      remove.addEventListener('click', (event) => {
        event.stopPropagation();
        pinned = pinned.filter((item) => item !== key);
        save();
        render();
        toast(t('已固定到工具栏，拖回“更多”可取消'));
      });
      el.appendChild(remove);
    }
    return el;
  }

  function render() {
    TOOLBAR.textContent = '';
    MORES.textContent = '';
    order.forEach((key) => {
      if (onToolbar(key)) TOOLBAR.appendChild(chip(key, { removable: isExtra(key) }));
    });
    const rest = order.filter((key) => isExtra(key) && !pinned.includes(key));
    rest.forEach((key) => MORES.appendChild(chip(key)));
    if (!rest.length) {
      const empty = document.createElement('span');
      empty.className = 'empty';
      empty.textContent = t('更多工具（拖到上方工具栏即可固定）').replace(/^.*（/, '').replace(/）$/, '');
      MORES.appendChild(empty);
    }
    App.I18n.apply(document);
  }

  function save() {
    if (!bridge) return;
    bridge.saveSettings({ language: App.I18n.language, order, pinned, touchMode }).then(() => {
      if (initialized) toast(t('设置已保存，正在同步到批注工具'));
    }).catch(() => {});
  }

  function buildLanguageOptions() {
    languageSelect.textContent = '';
    App.I18n.LANGUAGES.forEach((item) => {
      const option = document.createElement('option');
      option.value = item.code;
      option.textContent = item.label;
      languageSelect.appendChild(option);
    });
    languageSelect.value = App.I18n.language;
  }

  /** 指针拖拽：工具栏内排序，或从“更多”拖进工具栏固定 */
  function beginDrag(event, key) {
    if (event.button !== undefined && event.button !== 0) return;
    const source = event.currentTarget;
    const rect = source.getBoundingClientRect();
    event.preventDefault();
    drag = {
      key,
      startX: event.clientX,
      startY: event.clientY,
      moved: false,
      ghost: null,
      source,
      touch: event.pointerType === 'touch',
    };
    try {
      if (source.setPointerCapture) source.setPointerCapture(event.pointerId);
    } catch (err) {
      /* 触控驱动可能拒绝捕获，后面靠 window 上的监听继续跟随 */
    }
  }

  function moveDrag(event) {
    if (!drag) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    // 手指抖动比鼠标大，触控时给更大的启动阈值
    if (!drag.moved && Math.hypot(dx, dy) < (drag.touch ? 8 : 5)) return;
    if (!drag.moved) {
      drag.moved = true;
      drag.source.classList.add('is-dragging');
      drag.ghost = document.createElement('div');
      drag.ghost.className = 'drag-ghost';
      drag.ghost.innerHTML = iconSvg(drag.key);
      document.body.appendChild(drag.ghost);
    }
    drag.ghost.style.left = `${event.clientX - 25}px`;
    drag.ghost.style.top = `${event.clientY - 25}px`;

    const overToolbar = hitTest(TOOLBAR, event);
    TOOLBAR.classList.toggle('is-target', overToolbar);
    MORES.classList.toggle('is-target', hitTest(MORES, event));
    if (overToolbar) {
      const target = insertionTarget(TOOLBAR, event.clientX);
      document.querySelectorAll('.chip.is-dragover').forEach((el) => el.classList.remove('is-dragover'));
      if (target && target.dataset.key !== drag.key) target.classList.add('is-dragover');
    }
  }

  function endDrag(event) {
    if (!drag) return;
    const current = drag;
    drag = null;
    current.source.classList.remove('is-dragging');
    if (current.ghost) current.ghost.remove();
    document.querySelectorAll('.chip.is-dragover').forEach((el) => el.classList.remove('is-dragover'));
    TOOLBAR.classList.remove('is-target');
    MORES.classList.remove('is-target');
    if (!current.moved) return;

    if (hitTest(TOOLBAR, event)) {
      if (isExtra(current.key) && !pinned.includes(current.key)) pinned.push(current.key);
      const target = insertionTarget(TOOLBAR, event.clientX);
      order = order.filter((key) => key !== current.key);
      if (target && target.dataset.key !== current.key) {
        const index = order.indexOf(target.dataset.key);
        // 插到目标前面还是后面，取决于指针在图标中心哪一侧
        const rect = target.getBoundingClientRect();
        order.splice(index + (event.clientX > rect.left + rect.width / 2 ? 1 : 0), 0, current.key);
      } else {
        order.push(current.key);
      }
    } else if (hitTest(MORES, event) && isExtra(current.key)) {
      pinned = pinned.filter((key) => key !== current.key);
    }
    save();
    render();
  }

  function hitTest(element, event) {
    const rect = element.getBoundingClientRect();
    return event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
  }

  function insertionTarget(strip, x) {
    const chips = [...strip.querySelectorAll('.chip')];
    return chips.find((el) => {
      const rect = el.getBoundingClientRect();
      return x < rect.left + rect.width / 2;
    }) || null;
  }

  function bindDrag(container) {
    container.addEventListener('pointerdown', (event) => {
      const el = event.target.closest('.chip');
      if (!el || event.target.classList.contains('chip__remove')) return;
      beginDrag(event, el.dataset.key);
    });
  }

  // 移动与结束统一挂在 window 上：手指划出工具栏时拖拽也不会中断
  window.addEventListener('pointermove', moveDrag, { passive: true });
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);

  function applySettings(next) {
    if (!next) return;
    if (Array.isArray(next.order) && next.order.length) {
      order = next.order.filter((key) => ICONS[key]);
      DEFAULT_ORDER.forEach((key) => {
        if (!order.includes(key)) order.push(key);
      });
    }
    if (Array.isArray(next.pinned)) pinned = next.pinned.filter((key) => ICONS[key] && isExtra(key));
    if (next.language && next.language !== App.I18n.language) App.I18n.useInstalledLanguage(next.language);
    if (next.touchMode === true || next.touchMode === false) touchMode = next.touchMode;
    languageSelect.value = App.I18n.language;
    touchToggle.checked = touchMode === null ? (navigator.maxTouchPoints || 0) > 0 : touchMode;
    render();
  }

  languageSelect.addEventListener('change', () => {
    App.I18n.setLanguage(languageSelect.value);
    render();
    save();
  });

  touchToggle.addEventListener('change', () => {
    touchMode = touchToggle.checked;
    save();
  });

  document.getElementById('btn-reset').addEventListener('click', () => {
    order = DEFAULT_ORDER.slice();
    pinned = [];
    save();
    render();
  });
  document.getElementById('btn-close').addEventListener('click', () => {
    if (bridge) bridge.closeSettingsWindow();
    else window.close();
  });
  document.getElementById('btn-done').addEventListener('click', () => {
    if (bridge) bridge.closeSettingsWindow();
    else window.close();
  });
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !drag) {
      if (bridge) bridge.closeSettingsWindow();
      else window.close();
    }
  });
  window.addEventListener('app-language-change', () => {
    buildLanguageOptions();
    render();
  });

  bindDrag(TOOLBAR);
  bindDrag(MORES);
  buildLanguageOptions();

  (async () => {
    let settings = null;
    if (bridge) {
      settings = await bridge.getSettings();
      bridge.onSettingsChanged((next) => applySettings(next));
    }
    if (settings) applySettings(settings);
    else render();
    initialized = true;
  })();
})();
