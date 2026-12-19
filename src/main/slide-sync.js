'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

/** asar 内的脚本外部进程读不到，转成 app.asar.unpacked 真实路径 */
function realPath(p) {
  return p.includes('app.asar') ? p.replace('app.asar', 'app.asar.unpacked') : p;
}

const POSITION_SCRIPT = realPath(path.join(__dirname, 'win', 'slide-position.vbs'));
const STALE_FILE = /^ppt-anno-(status|command|heartbeat)-.+\.txt$/;
const LEGACY_FILES = ['ppt-anno-status.txt', 'ppt-anno-command.txt', 'slide-command.txt'];
const READ_INTERVAL = 120;
const WATCHDOG_INTERVAL = 1500;
const STALE_MS = 2600;
const RESPAWN_GAP = 2000;
const COMMAND_TIMEOUT = 2000;
const COMMAND_RETRY = 2;
const HEARTBEAT_INTERVAL = 1000;

/**
 * PPT / WPS 放映页码联动（仅 Windows）。
 * 常驻 cscript 轮询页码并写入状态文件，这里读取状态文件：
 * 不走 stdout 管道，老系统、中文用户目录下都不受转码和缓冲影响。
 * 状态文件同时是心跳，超过 STALE_MS 没更新就重启轮询脚本；
 * 每次启动使用独立会话编号，旧进程残留文件不会互相覆盖。
 */
class SlideSync {
  constructor(onPosition, options = {}) {
    this.onPosition = onPosition;
    this.dir = options.dir || process.cwd();
    this.session = String(options.session || process.pid);
    this.log = typeof options.log === 'function' ? options.log : () => {};
    this.onPoller = typeof options.onPoller === 'function' ? options.onPoller : () => {};

    this.statusFile = path.join(this.dir, `ppt-anno-status-${this.session}.txt`);
    this.commandFile = path.join(this.dir, `ppt-anno-command-${this.session}.txt`);
    this.heartbeatFile = path.join(this.dir, `ppt-anno-heartbeat-${this.session}.txt`);

    this.pendingCommands = [];
    this.sentCommand = null;
    this.sentCommandData = null;
    this.sentAt = 0;
    this.commandRetry = 0;
    this.commandSeq = 0;

    this.process = null;
    this.pollerPid = 0;
    this.lastPosition = 0;
    this.lastTotal = 0;
    this.source = '-';
    this.lastError = '';
    this.stopped = false;

    this.startedAt = 0;
    this.lastRespawn = 0;
    this.readTimer = null;
    this.watchTimer = null;
    this.heartbeatTimer = null;
  }

  start() {
    if (process.platform !== 'win32') return;
    this.stopped = false;
    this.startedAt = Date.now();
    this.pendingCommands = [];
    this.sentCommand = null;
    this.lastPosition = 0;
    this.lastTotal = 0;
    this.source = '-';
    this.cleanupStaleFiles();
    this.touchHeartbeat();
    this.spawnPoller();
    this.startTimers();
  }

  /** 清理以前运行留下的状态/命令/心跳文件，避免旧进程数据被误读 */
  cleanupStaleFiles() {
    try {
      for (const name of fs.readdirSync(this.dir)) {
        if (STALE_FILE.test(name) || LEGACY_FILES.includes(name)) {
          this.removeFile(path.join(this.dir, name));
        }
      }
    } catch (err) {
      this.log(`清理旧联动文件失败 ${err.message}`);
    }
  }

  startTimers() {
    if (!this.readTimer) {
      this.readTimer = setInterval(() => this.readStatus(), READ_INTERVAL);
    }
    if (!this.watchTimer) {
      this.watchTimer = setInterval(() => this.watchdog(), WATCHDOG_INTERVAL);
    }
    if (!this.heartbeatTimer) {
      this.heartbeatTimer = setInterval(() => this.touchHeartbeat(), HEARTBEAT_INTERVAL);
    }
  }

  /** 心跳文件：轮询脚本据此判断主程序是否还在，主程序退出后脚本最多 5 秒自行结束 */
  touchHeartbeat() {
    try {
      fs.writeFileSync(this.heartbeatFile, String(Date.now()));
    } catch (err) {
      // 心跳失败不影响检测，最多让脚本自行退出
    }
  }

  removeFile(file) {
    try {
      fs.unlinkSync(file);
    } catch (err) {
      if (err.code !== 'ENOENT') this.log(`清理文件失败 ${path.basename(file)} ${err.message}`);
    }
  }

  spawnPoller() {
    if (this.stopped) return;
    this.lastRespawn = Date.now();
    // cwd 必须是可写目录：脚本只用相对文件名读写状态与命令文件
    const child = spawn('cscript', ['//nologo', '//B', POSITION_SCRIPT], {
      cwd: this.dir,
      windowsHide: true,
      env: { ...process.env, PPT_ANNO_SESSION: this.session },
    });
    this.process = child;
    this.pollerPid = child.pid || 0;
    this.onPoller(this.pollerPid);
    this.log(`已启动放映页码轮询脚本 pid=${this.pollerPid}`);

    if (child.stdout) child.stdout.resume();
    if (child.stderr) {
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk) => {
        const text = String(chunk).trim();
        if (text) this.log(`轮询脚本报错 ${text.slice(0, 200)}`);
      });
    }

    child.on('error', (err) => {
      this.process = null;
      this.pollerPid = 0;
      this.onPoller(0);
      this.log(`启动 cscript 失败 ${err.message}`);
    });

    child.on('exit', (code) => {
      this.process = null;
      this.pollerPid = 0;
      this.onPoller(0);
      this.log(`轮询脚本退出 code=${code}`);
      if (!this.stopped) setTimeout(() => this.spawnPoller(), 1000);
    });
  }

  /** 心跳停了说明脚本卡死或被打断，重启一次 */
  watchdog() {
    if (this.stopped) return;
    if (Date.now() - this.startedAt < 3500) return;
    let mtime = 0;
    try {
      mtime = fs.statSync(this.statusFile).mtimeMs;
    } catch (err) {
      mtime = 0;
    }
    if (Date.now() - mtime > STALE_MS) {
      if (Date.now() - this.lastRespawn < RESPAWN_GAP) return;
      this.log('轮询脚本无心跳，重启');
      if (this.process) {
        try {
          this.process.kill();
        } catch (err) {
          this.log(`结束旧轮询进程失败 ${err.message}`);
        }
        this.process = null;
      }
      this.spawnPoller();
    }
    this.checkCommand();
  }

  readStatus() {
    let text = '';
    try {
      text = fs.readFileSync(this.statusFile, 'utf8');
    } catch (err) {
      return;
    }
    const line = (text.split(/\r?\n/).find((item) => item.trim()) || '').trim();
    if (!line) return;

    if (line.startsWith('ERR')) {
      if (line !== this.lastError) {
        this.lastError = line;
        this.log(`放映读取异常 ${line}`);
      }
      return;
    }
    this.lastError = '';

    const match = /^POS (\d+)(?: (\d+))? (\S+)$/.exec(line);
    if (!match) return;
    const position = Number(match[1]);
    const total = match[2] ? Number(match[2]) : 0;
    this.source = match[3];
    if (position === this.lastPosition && total === this.lastTotal) return;
    this.lastPosition = position;
    this.lastTotal = total;
    this.onPosition(position, total);
  }

  command(action) {
    if (process.platform !== 'win32') return;
    if (action !== 'next' && action !== 'prev' && action !== 'exit') return;
    const source = this.source === 'PP' || this.source === 'WPS' ? this.source : 'ALL';
    this.commandSeq += 1;
    this.pendingCommands.push({ id: this.commandSeq, action, source });
    this.flushCommand();
  }

  flushCommand() {
    if (this.sentCommand !== null || !this.pendingCommands.length || this.stopped) return;
    const command = this.pendingCommands.shift();
    this.sentCommandData = command;
    this.writeCommand(command);
    this.sentCommand = command.id;
    this.sentAt = Date.now();
    this.commandRetry = 0;
  }

  writeCommand(command) {
    try {
      fs.writeFileSync(this.commandFile, `${command.id} ${command.action} ${command.source}\n`, 'utf8');
    } catch (err) {
      this.log(`写入放映命令失败 ${err.message}`);
    }
  }

  /** 命令文件被脚本读走即视为执行；超时则重写，仍不通就跳过，避免卡住后续翻页 */
  checkCommand() {
    if (this.sentCommand === null) return;
    if (!fs.existsSync(this.commandFile)) {
      this.sentCommand = null;
      this.flushCommand();
      return;
    }
    if (Date.now() - this.sentAt < COMMAND_TIMEOUT) return;
    if (this.commandRetry < COMMAND_RETRY) {
      this.commandRetry += 1;
      this.sentAt = Date.now();
      this.writeCommand(this.sentCommandData);
      this.log('放映命令未被响应，重试');
      return;
    }
    this.log('放映命令超时，跳过');
    this.removeFile(this.commandFile);
    this.sentCommand = null;
    this.flushCommand();
  }

  stop() {
    this.stopped = true;
    this.pendingCommands = [];
    this.sentCommand = null;
    if (this.readTimer) {
      clearInterval(this.readTimer);
      this.readTimer = null;
    }
    if (this.watchTimer) {
      clearInterval(this.watchTimer);
      this.watchTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.removeFile(this.statusFile);
    this.removeFile(this.commandFile);
    this.removeFile(this.heartbeatFile);
    if (this.process) {
      try {
        this.process.kill();
      } catch (err) {
        this.log(`结束轮询进程失败 ${err.message}`);
      }
      this.process = null;
    }
    this.pollerPid = 0;
    this.onPoller(0);
  }
}

module.exports = { SlideSync };
