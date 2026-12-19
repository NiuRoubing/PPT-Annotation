# PPT 教学批注工具

一款用于 PPT / WPS 放映时的透明批注覆盖层工具。软件常驻系统托盘，开始放映时工具栏带动画滑入，退出放映时自动收起，方便教师在授课过程中直接在画面上书写与标注。

## 功能特性

- **透明批注覆盖层**：浮在放映画面最上层，不干扰 PPT 本身内容。
- **放映联动**：通过 VBS 脚本监听放映状态，开始放映时工具栏滑入、退出放映时向下收起，均带过渡动画。
- **独立设置窗口**：打开设置时自动收起批注工具，关闭后回到放映。
- **可视化工具栏排序**：拖拽图标即可调整工具栏顺序，点「更多」展开其余功能，把图标拖进工具栏即可固定，悬停点叉可取消。
- **多语言界面**：支持简体中文、繁體中文（台灣）、繁體中文（香港）、English、日本語、한국어、Français、Deutsch、Español、Русский 共 10 种界面语言，安装向导支持其中 9 种语言选择。
- **旧系统兼容**：支持 Windows 7 及以上版本。

## 下载安装

可直接从项目主页下载对应安装包：

- [项目主页 / 下载页](https://37qmrqc4q5a1ev5i128.traesite.cn/)
- 64 位安装包：`PPT-Annotation-Setup-1.5.0.exe`（约 70.6 MB）
- 32 位安装包：`PPT-Annotation-Setup-1.5.0-x86.exe`（约 66.9 MB）

不知道选哪个时，可先尝试 64 位；无法安装再使用 32 位。若升级后仍不联动，请先从托盘完全退出旧版，再启动新版。

诊断日志位于 `%APPDATA%\ppt-annotation\sync.log`。

## 本地开发

项目基于 Electron 22 与 electron-builder 26。

```bash
# 安装依赖
npm install

# 启动应用
npm start

# 开发模式
npm run dev

# 预览
npm run preview
```

## 打包构建

```bash
# 生成免安装目录
npm run pack

# 生成 NSIS 安装包
npm run dist
```

产物输出到 `dist/` 目录，安装包命名格式为 `PPT教学批注-${version}-安装包.exe`。

## 项目结构

```text
ppt-annotation/
├── build/                     # 打包资源（图标、NSIS 安装脚本）
│   ├── icon.ico
│   ├── icon.png
│   └── installer.nsh
├── scripts/
│   └── preview.js             # 预览脚本
├── src/
│   ├── main/                  # Electron 主进程
│   │   ├── main.js
│   │   ├── preload.js
│   │   ├── slide-sync.js      # 放映状态联动
│   │   └── win/               # Windows VBS 联动脚本
│   │       ├── slide-command.vbs
│   │       └── slide-position.vbs
│   └── renderer/              # 渲染进程（界面与批注逻辑）
│       ├── index.html
│       ├── settings.html
│       ├── style.css
│       └── js/
│           ├── board.js
│           ├── i18n.js
│           ├── i18n-more.js
│           ├── ink-engine.js
│           ├── main.js
│           ├── settings-page.js
│           ├── settings.js
│           ├── store.js
│           ├── tools.js
│           └── ui.js
├── package.json
└── package-lock.json
```

## 历史版本

| 版本 | 更新说明 |
| --- | --- |
| 1.5.0 | 工具栏滑入/收起动画、独立设置窗口、可视化拖拽排序、新增 6 种语言共 10 种界面语言 |
| 1.4.0 | 中英文切换、托盘设置与工具排序 |
| 1.3.0 | 旧实例接管、会话心跳与退出恢复 |
| 1.2.0 | 文件式页码联动与轮询心跳监控 |
| 1.1.0 | 放映置顶与托盘容错调整 |
| 0.1.0 | 早期版本 |

> 仅建议需要回退时使用旧版本。旧版本可能包含后续版本已经修复的问题，请优先使用当前版本 1.5.0。
