'use strict';

(function () {
  const App = (window.App = window.App || {});
  const bridge = window.pptAnno || null;

  // 语言清单：安装器支持的 9 种 + 香港繁体（安装器统一显示繁体中文）
  const LANGUAGES = [
    { code: 'zh-CN', label: '简体中文' },
    { code: 'zh-TW', label: '繁體中文（台灣）' },
    { code: 'zh-HK', label: '繁體中文（香港）' },
    { code: 'en-US', label: 'English' },
    { code: 'ja-JP', label: '日本語' },
    { code: 'ko-KR', label: '한국어' },
    { code: 'fr-FR', label: 'Français' },
    { code: 'de-DE', label: 'Deutsch' },
    { code: 'es-ES', label: 'Español' },
    { code: 'ru-RU', label: 'Русский' },
  ];

  const EN = {
    'PPT 教学批注工具': 'PPT Annotation',
    '计时器': 'Timer',
    '关闭': 'Close',
    '倒计时': 'Countdown',
    '正计时': 'Stopwatch',
    '加十小时': 'Add ten hours',
    '减十小时': 'Subtract ten hours',
    '加一小时': 'Add one hour',
    '减一小时': 'Subtract one hour',
    '加十分钟': 'Add ten minutes',
    '减十分钟': 'Subtract ten minutes',
    '加一分钟': 'Add one minute',
    '减一分钟': 'Subtract one minute',
    '加十秒': 'Add ten seconds',
    '减十秒': 'Subtract ten seconds',
    '加一秒': 'Add one second',
    '减一秒': 'Subtract one second',
    '时': 'hr',
    '分': 'min',
    '秒': 'sec',
    '全屏计时': 'Fullscreen timer',
    '全屏': 'Fullscreen',
    '开始': 'Start',
    '重置': 'Reset',
    '退出全屏': 'Exit fullscreen',
    '聚光': 'Spotlight',
    '框外压暗，只保留放大区域': 'Dim everything outside the magnified area',
    '关闭放大镜': 'Close magnifier',
    '拖动调整大小': 'Drag to resize',
    '随机点名': 'Random name picker',
    '准备好了吗？': 'Ready?',
    '开始点名': 'Pick a name',
    '钢琴': 'Piano',
    '按住琴键发声，支持同时按多个音': 'Hold keys to play; multiple keys are supported',
    '笔': 'Pen',
    '荧光笔': 'Highlighter',
    '细': 'Thin',
    '中': 'Medium',
    '粗': 'Thick',
    '滑动清除笔迹': 'Slide to clear ink',
    '更多工具': 'More tools',
    '切换工具栏位置': 'Move toolbar',
    '上一页': 'Previous page',
    '下一页': 'Next page',
    '选择': 'Select',
    '选择（鼠标穿透，操作 PPT 本身）': 'Select (mouse pass-through to control PPT)',
    '笔（再点一下选颜色 / 荧光笔）': 'Pen (click again for colors / highlighter)',
    '橡皮': 'Eraser',
    '橡皮（再点一下出清屏滑块）': 'Eraser (click again for the clear slider)',
    '撤销': 'Undo',
    '收起工具栏': 'Collapse toolbar',
    '更多': 'More',
    '退出放映': 'Exit slideshow',
    '展开工具栏': 'Expand toolbar',
    '板中板': 'Board',
    '删除选中的笔迹': 'Delete selected ink',
    '删除': 'Delete',
    '收起板中板': 'Close board',
    '全屏 / 缩小': 'Fullscreen / windowed',
    '全屏或缩小': 'Fullscreen or windowed',
    '截取到当前页': 'Capture to current slide',
    '加页': 'Add page',
    '调整板中板大小': 'Resize board',
    '拖动调整板中板大小': 'Drag to resize board',
    '放大': 'Magnifier',
    '计时': 'Timer',
    '点名': 'Roll call',
    '已清空本页墨迹，可撤销': 'Ink cleared on this page; undo is available',
    '正在退出放映…': 'Exiting slideshow…',
    '预览模式：模拟退出放映': 'Preview mode: simulated slideshow exit',
    '已跟随 PPT 放映页码': 'Following the PPT slide number',
    '未检测到放映，翻页只作用于批注层': 'No slideshow detected; paging only affects annotations',
    '倒计时结束': 'Time is up',
    '先输入名单，每行一个名字': 'Enter names first, one per line',
    'Ctrl+Alt+X 切换选择/笔 · Ctrl+Alt+Q 退出': 'Ctrl+Alt+X: select/pen · Ctrl+Alt+Q: quit',
    '已清空板中板本页，可撤销': 'Board page cleared; undo is available',
    '板中板还是空的，没有可截取的内容': 'The board is empty; there is nothing to capture',
    '已截取到当前页，可撤销': 'Captured to the current slide; undo is available',
    '选择（点选笔迹，可移动、缩放、删除）': 'Select ink to move, resize or delete it',
    '设置': 'Settings',
    '语言': 'Language',
    '工具栏排序': 'Toolbar layout',
    '设置已保存': 'Settings saved',
    '恢复默认排序': 'Reset toolbar',
    '完成': 'Done',
    '在主工具栏': 'On toolbar',
    '在更多工具中': 'In More tools',
    '上移': 'Move up',
    '下移': 'Move down',
    '可拖动图标调整顺序；点“更多”可展开其余功能，把需要的拖到工具栏。':
      'Drag the icons to reorder them. Click "More" to reveal the remaining tools, then drag one onto the toolbar.',
    '更多工具（拖到上方工具栏即可固定）': 'More tools (drag onto the toolbar to pin)',
    '已固定到工具栏，拖回“更多”可取消': 'Pinned to the toolbar; drag back to "More" to remove',
    '设置已保存，正在同步到批注工具': 'Settings saved and applied to the annotation tools',
    '每行一个名字，例如：\n张三\n李四\n王五': 'One name per line, for example:\nAlice\nBob\nCarol',
    '触控优化': 'Touch optimization',
    '触屏电脑推荐开启': 'Recommended for touch-screen PCs',
    '开启后工具栏和缩放手柄会放大，手指更容易拖动和缩放；同时“选择”模式不再整窗穿透，改用两侧按钮翻页。':
      'Enlarges the toolbar and resize handles so fingers can drag and resize more easily. In this mode Select no longer passes clicks through; use the side arrows to change slides.',
  };

  const ZH_TW = {
    'PPT 教学批注工具': 'PPT 教學批註工具',
    '计时器': '計時器',
    '关闭': '關閉',
    '倒计时': '倒數計時',
    '正计时': '正計時',
    '加十小时': '加十小時',
    '减十小时': '減十小時',
    '加一小时': '加一小時',
    '减一小时': '減一小時',
    '加十分钟': '加十分鐘',
    '减十分钟': '減十分鐘',
    '加一分钟': '加一分鐘',
    '减一分钟': '減一分鐘',
    '加十秒': '加十秒',
    '减十秒': '減十秒',
    '加一秒': '加一秒',
    '减一秒': '減一秒',
    '时': '時',
    '分': '分',
    '秒': '秒',
    '全屏计时': '全螢幕計時',
    '全屏': '全螢幕',
    '开始': '開始',
    '重置': '重設',
    '退出全屏': '退出全螢幕',
    '聚光': '聚光',
    '框外压暗，只保留放大区域': '框外壓暗，只保留放大區域',
    '关闭放大镜': '關閉放大鏡',
    '拖动调整大小': '拖曳調整大小',
    '随机点名': '隨機點名',
    '准备好了吗？': '準備好了嗎？',
    '开始点名': '開始點名',
    '钢琴': '鋼琴',
    '按住琴键发声，支持同时按多个音': '按住琴鍵發聲，支援同時按多個音',
    '笔': '筆',
    '荧光笔': '螢光筆',
    '细': '細',
    '中': '中',
    '粗': '粗',
    '滑动清除笔迹': '滑動清除筆跡',
    '更多工具': '更多工具',
    '切换工具栏位置': '切換工具列位置',
    '上一页': '上一頁',
    '下一页': '下一頁',
    '选择': '選擇',
    '选择（鼠标穿透，操作 PPT 本身）': '選擇（滑鼠穿透，操作 PPT 本身）',
    '笔（再点一下选颜色 / 荧光笔）': '筆（再點一下選顏色／螢光筆）',
    '橡皮': '橡皮擦',
    '橡皮（再点一下出清屏滑块）': '橡皮擦（再點一下顯示清除滑桿）',
    '撤销': '復原',
    '收起工具栏': '收合工具列',
    '更多': '更多',
    '退出放映': '退出放映',
    '展开工具栏': '展開工具列',
    '板中板': '板中板',
    '删除选中的笔迹': '刪除選取的筆跡',
    '删除': '刪除',
    '收起板中板': '收合板中板',
    '全屏 / 缩小': '全螢幕／縮小',
    '全屏或缩小': '全螢幕或縮小',
    '截取到当前页': '截取到目前頁面',
    '加页': '新增頁面',
    '调整板中板大小': '調整板中板大小',
    '拖动调整板中板大小': '拖曳調整板中板大小',
    '放大': '放大鏡',
    '计时': '計時',
    '点名': '點名',
    '已清空本页墨迹，可撤销': '已清空本頁筆跡，可復原',
    '正在退出放映…': '正在退出放映…',
    '预览模式：模拟退出放映': '預覽模式：模擬退出放映',
    '已跟随 PPT 放映页码': '已跟隨 PPT 放映頁碼',
    '未检测到放映，翻页只作用于批注层': '未偵測到放映，翻頁只作用於批註層',
    '倒计时结束': '倒數結束',
    '先输入名单，每行一个名字': '先輸入名單，每行一個名字',
    'Ctrl+Alt+X 切换选择/笔 · Ctrl+Alt+Q 退出': 'Ctrl+Alt+X 切換選擇／筆 · Ctrl+Alt+Q 結束',
    '已清空板中板本页，可撤销': '已清空板中板本頁，可復原',
    '板中板还是空的，没有可截取的内容': '板中板還是空的，沒有可截取的內容',
    '已截取到当前页，可撤销': '已截取到目前頁面，可復原',
    '选择（点选笔迹，可移动、缩放、删除）': '選擇（點選筆跡，可移動、縮放、刪除）',
    '设置': '設定',
    '语言': '語言',
    '工具栏排序': '工具列排序',
    '设置已保存': '設定已儲存',
    '恢复默认排序': '恢復預設排序',
    '完成': '完成',
    '在主工具栏': '在工具列',
    '在更多工具中': '在更多工具中',
    '上移': '上移',
    '下移': '下移',
    '可拖动图标调整顺序；点“更多”可展开其余功能，把需要的拖到工具栏。':
      '可拖曳圖示調整順序；點「更多」可展開其餘功能，把需要的拖到工具列。',
    '更多工具（拖到上方工具栏即可固定）': '更多工具（拖到上方工具列即可固定）',
    '已固定到工具栏，拖回“更多”可取消': '已固定到工具列，拖回「更多」可取消',
    '设置已保存，正在同步到批注工具': '設定已儲存，正在同步到批註工具',
    '每行一个名字，例如：\n张三\n李四\n王五': '每行一個名字，例如：\n小明\n小華\n小美',
    '触控优化': '觸控最佳化',
    '触屏电脑推荐开启': '觸控電腦建議開啟',
    '开启后工具栏和缩放手柄会放大，手指更容易拖动和缩放；同时“选择”模式不再整窗穿透，改用两侧按钮翻页。':
      '開啟後工具列與縮放手柄會放大，手指更容易拖曳和縮放；同時「選擇」模式不再整窗穿透，改用兩側按鈕翻頁。',
  };

  // 香港繁体沿用共同翻译，只覆盖两地确有差异的用词，不为了不同而硬改
  const ZH_HK = Object.assign({}, ZH_TW, {
    '设置': '設定',
    '笔': '筆',
    '荧光笔': '熒光筆',
    '笔（再点一下选颜色 / 荧光笔）': '筆（再點一下選顏色／熒光筆）',
    '橡皮': '擦膠',
    '橡皮（再点一下出清屏滑块）': '擦膠（再點一下顯示清除滑桿）',
    '全屏': '全熒幕',
    '全屏计时': '全熒幕計時',
    '退出全屏': '退出全熒幕',
    '全屏 / 缩小': '全熒幕／縮小',
    '全屏或缩小': '全熒幕或縮小',
    '选择（鼠标穿透，操作 PPT 本身）': '選擇（鼠標穿透，操作 PPT 本身）',
    '撤销': '還原',
    '已清空本页墨迹，可撤销': '已清空本頁筆跡，可還原',
    '已清空板中板本页，可撤销': '已清空板中板本頁，可還原',
    '已截取到当前页，可撤销': '已擷取到目前頁面，可還原',
    '恢复默认排序': '恢復默認排序',
    '截取到当前页': '擷取到目前頁面',
    '滑动清除笔迹': '滑動清除筆跡',
    '正在退出放映…': '正在退出放映…',
    '开始点名': '開始點名',
    '拖动调整大小': '拖動調整大小',
    '拖动调整板中板大小': '拖動調整板中板大小',
    '在更多工具中': '在更多工具中',
    '更多工具（拖到上方工具栏即可固定）': '更多工具（拖到上方工具列即可固定）',
    '可拖动图标调整顺序；点“更多”可展开其余功能，把需要的拖到工具栏。':
      '可拖動圖示調整順序；點「更多」可展開其餘功能，把需要的拖到工具列。',
    '触控优化': '觸控優化',
    '触屏电脑推荐开启': '觸控電腦建議開啟',
    '开启后工具栏和缩放手柄会放大，手指更容易拖动和缩放；同时“选择”模式不再整窗穿透，改用两侧按钮翻页。':
      '開啟後工具列與縮放手柄會放大，手指更容易拖動和縮放；同時「選擇」模式不再整窗穿透，改用兩側按鈕翻頁。',
  });

  const DICTIONARIES = { 'en-US': EN, 'zh-TW': ZH_TW, 'zh-HK': ZH_HK };
  const textOriginals = new WeakMap();
  const attrOriginals = new WeakMap();
  let language = 'zh-CN';

  function normalize(code) {
    return LANGUAGES.some((item) => item.code === code) ? code : 'zh-CN';
  }

  function translate(text) {
    if (language === 'zh-CN') return text;
    const dict = DICTIONARIES[language] || {};
    return dict[text] || (DICTIONARIES['en-US'][text] || text);
  }

  function translatedNode(node) {
    const current = node.nodeValue;
    const value = current.trim();
    if (!value) return;
    const previous = textOriginals.get(node);
    if (previous === undefined) {
      textOriginals.set(node, value);
    } else if (value !== previous && value !== translate(previous)) {
      // 动态更新的文本（页码、点名结果等）以当前内容为新的原文
      textOriginals.set(node, value);
    }
    const original = textOriginals.get(node);
    const next = translate(original);
    if (value !== next) node.nodeValue = current.replace(value, next);
  }

  function translatedAttribute(element, name) {
    const current = element.getAttribute(name);
    if (!current) return;
    let attrs = attrOriginals.get(element);
    if (!attrs) {
      attrs = {};
      attrOriginals.set(element, attrs);
    }
    const previous = attrs[name];
    if (previous === undefined) attrs[name] = current;
    else if (current !== previous && current !== translate(previous)) attrs[name] = current;
    const next = translate(attrs[name]);
    if (current !== next) element.setAttribute(name, next);
  }

  function apply(root = document) {
    document.documentElement.lang = language;
    document.title = translate('PPT 教学批注工具');
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      if (node.parentElement && !['SCRIPT', 'STYLE'].includes(node.parentElement.tagName)) translatedNode(node);
      node = walker.nextNode();
    }
    const elements = [];
    if (root.nodeType === 1) elements.push(root);
    if (root.querySelectorAll) elements.push(...root.querySelectorAll('*'));
    elements.forEach((element) => {
      ['title', 'aria-label', 'placeholder'].forEach((name) => translatedAttribute(element, name));
    });
  }

  function setLanguage(code, options = {}) {
    language = normalize(code);
    apply();
    if (bridge && bridge.saveSettings && options.persist !== false) {
      bridge.saveSettings({ language }).catch(() => {});
    }
    window.dispatchEvent(new CustomEvent('app-language-change', { detail: language }));
  }

  App.I18n = {
    LANGUAGES,
    t: translate,
    apply,
    setLanguage,
    register(code, dict) {
      DICTIONARIES[normalize(code)] = dict;
    },
    /** 主进程传来的语言：只在首次加载时应用，避免覆盖用户在软件内的选择 */
    useInstalledLanguage(code) {
      if (DICTIONARIES[code] !== undefined || code === 'zh-CN' || LANGUAGES.some((item) => item.code === code)) {
        language = normalize(code);
        apply();
      }
    },
    get language() {
      return language;
    },
    labelOf(code) {
      const item = LANGUAGES.find((entry) => entry.code === code);
      return item ? item.label : code;
    },
  };

  apply();
})();
