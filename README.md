# PPT 教学批注工具

一款用于 PPT / WPS 放映时的透明批注覆盖层工具。软件常驻系统托盘，开始放映时工具栏带动画滑入，退出放映时自动收起，方便教师在授课过程中直接在画面上书写与标注。

当前版本：**Windows 1.6.2 / Linux & macOS 1.6.1**

## 支持平台

| 平台 | 版本 | 说明 | 下载地址 |
| --- | --- | --- | --- |
| Windows | 1.6.2 | PowerPoint / WPS 完整放映联动，Windows 7 SP1 及以上 · 64/32 位 | [Releases](../../releases) |
| Linux | 1.6.1 | AppImage · x64，Ubuntu 18.04+ · glibc 2.27+ · 需 FUSE 2 | [Releases](../../releases) |
| macOS | 1.6.1 | 10.15 Catalina+ · Intel x64（Apple 芯片需 Rosetta 2） | [Releases](../../releases) |

Windows 支持 PowerPoint / WPS 自动放映联动；Linux 与 macOS 提供透明批注及教学工具，不依赖 Office 组件。本次 1.6.2 仅更新 Windows，Linux 与 macOS 保持 1.6.1。

## 功能特性

- **透明批注覆盖层**：浮在放映画面最上层，不干扰 PPT 本身内容。
- **放映联动**（Windows）：通过 VBS 脚本监听放映状态，开始放映时工具栏滑入、退出放映时向下收起，均带过渡动画。
- **触控优化**（1.6.1 起）：按钮、板中板、放大镜拖拽与缩放手柄更适合手指；触屏设备自动开启触控优化，可在设置中手动关闭。支持鼠标、触控笔和手指操作。
- **触屏书写修复**（1.6.2，Windows）：修复触屏一体机上画笔/荧光笔/橡皮无法落笔、触屏滑动误翻页的问题；显式启用触摸事件并增加触控硬件检测兜底；阻止浏览器手势接管，透明批注层整屏稳定接收触摸。
- **独立设置窗口**：打开设置时自动收起批注工具，关闭后回到放映。
- **可视化工具栏排序**：拖拽图标即可调整工具栏顺序，点「更多」展开其余功能，把图标拖进工具栏即可固定，悬停点叉可取消。
- **多语言界面**：支持简体中文、繁體中文（台灣）、繁體中文（香港）、English、日本語、한국어、Français、Deutsch、Español、Русский 共 10 种界面语言，安装向导支持其中 9 种语言选择。
- **跨平台**：Linux AppImage 与 macOS 应用包；下载页标明各系统最低版本要求并附安装教程。
- **旧系统兼容**：Windows 7 SP1、32 位系统及多语言安装支持。

## 下载安装

所有版本的安装包均在本仓库的 [Releases](../../releases) 页面：

- **1.6.2**：Windows 64 位 / 32 位、源码 ZIP（本次仅 Windows 更新；Linux/macOS 请用 1.6.1）
- **1.6.1**：Windows 64 位 / 32 位、Linux AppImage、macOS ZIP、源码 ZIP
- **1.6.0**：Windows 64 位 / 32 位、Linux AppImage、macOS ZIP、源码 ZIP
- **1.5.0**：Windows 64 位 / 32 位
- **1.4.0**：Windows 64 位 / 32 位

Windows 上不知道选哪个时，可先尝试 64 位；无法安装再使用 32 位。若升级后仍不联动，请先从托盘完全退出旧版，再启动新版。

诊断日志位于 `%APPDATA%\ppt-annotation\sync.log`。

## 本地开发

项目基于 Electron 与 electron-builder。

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

# 生成安装包
npm run dist
```

产物输出到 `dist/` 目录。

## 项目结构

```text
ppt-annotation/
├── build/                     # 打包资源（图标、NSIS 安装脚本）
│   ├── icon.ico / icon.png / icon.icns
│   └── installer.nsh
├── website/                   # 下载页 HTML 源码
│   ├── index.html
│   └── all.html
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
├── package.json
└── package-lock.json
```

## 版本历史

| 版本 | 平台 | 更新说明 |
| --- | --- | --- |
| 1.6.2 | Windows | 修复触屏一体机上画笔/荧光笔/橡皮无法落笔、触屏滑动误翻页；显式启用触摸事件并增加触控硬件检测兜底；修复触屏点击画笔按钮偶发失效；阻止浏览器手势接管，透明批注层整屏稳定接收触摸。Linux/macOS 保持 1.6.1 |
| 1.6.1 | Win / Linux / macOS | 重做触控操作（按钮、板中板、放大镜拖拽与缩放手柄更适合手指）；触屏设备自动开启触控优化（可在设置中关闭）；下载页标明各系统最低版本要求并补充安装教程；修复翻页重复播放入场动画；台湾繁体与香港繁体分别使用当地用词 |
| 1.6.0 | Win / Linux / macOS | 修复放映中每次翻页都重复播放入场动画的问题；分别调整台湾繁体与香港繁体的地区用词；新增 Linux AppImage 与 macOS 应用包；保留 Windows 7、32 位系统及多语言安装支持 |
| 1.5.0 | Windows | 工具栏滑入/收起动画、独立设置窗口、可视化拖拽排序、新增 6 种语言共 10 种界面语言 |
| 1.4.0 | Windows | 中英文切换、托盘设置与工具排序 |
| 1.3.0 | Windows | 旧实例接管、会话心跳与退出恢复（安装包暂不可下载） |
| 1.2.0 | Windows | 文件式页码联动与轮询心跳监控（安装包暂不可下载） |
| 1.1.0 | Windows | 放映置顶与托盘容错调整（安装包暂不可下载） |
| 0.1.0 | Windows | 早期版本（安装包暂不可下载） |

> 仅建议需要回退时使用旧版本。旧版本可能包含后续版本已经修复的问题，请优先使用当前版本（Windows 1.6.2 / Linux & macOS 1.6.1）。
