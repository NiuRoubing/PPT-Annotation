'use strict';

(function () {
  const App = (window.App = window.App || {});
  const bridge = window.pptAnno || null;

  const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
  const pad2 = (n) => String(n).padStart(2, '0');

  /** 生成“叮咚”铃声的 WAV，避免依赖外部音频文件 */
  function buildAlarmDataUrl() {
    const rate = 22050;
    const duration = 2.1;
    const total = Math.floor(rate * duration);
    const samples = new Int16Array(total);
    const rings = [0, 0.62, 1.24];
    rings.forEach((start) => {
      [0, 0.17].forEach((offset) => {
        const begin = start + offset;
        const length = Math.floor(rate * 0.3);
        for (let i = 0; i < length; i += 1) {
          const t = i / rate;
          const index = Math.floor((begin + t) * rate);
          if (index >= total) break;
          const envelope = Math.exp(-t * 12);
          const wave =
            Math.sin(2 * Math.PI * 1046 * t) * 0.6 + Math.sin(2 * Math.PI * 2093 * t) * 0.24;
          samples[index] += Math.max(-1, Math.min(1, wave * envelope)) * 0.55 * 32767;
        }
      });
    });
    const bytes = new Uint8Array(44 + total * 2);
    const view = new DataView(bytes.buffer);
    const write = (offset, text) => {
      for (let i = 0; i < text.length; i += 1) bytes[offset + i] = text.charCodeAt(i);
    };
    write(0, 'RIFF');
    view.setUint32(4, 36 + total * 2, true);
    write(8, 'WAVE');
    write(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, rate, true);
    view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    write(36, 'data');
    view.setUint32(40, total * 2, true);
    for (let i = 0; i < total; i += 1) view.setInt16(44 + i * 2, samples[i], true);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return `data:audio/wav;base64,${btoa(binary)}`;
  }

  let alarmUrl = null;

  /**
   * 教学增效工具：倒计时、随机点名、放大镜、钢琴。
   */
  class Tools {
    constructor(ui) {
      this.ui = ui;
      this.timer = {
        total: 300,
        remaining: 300,
        running: false,
        tick: null,
        last: 0,
        mode: 'countdown',
        finished: false,
        rendered: null,
        audio: null,
        audioEl: null,
        alarmUrl: null,
      };
      this.rolling = false;
      this.rollTimer = null;
      this.alarmPrewarmScheduled = false;
      this.panelMoved = new Set();
      this.lastTool = 'pen';
      this.magnifier = {
        open: false,
        spot: false,
        zoom: 2,
        prevTool: 'pen',
        img: null,
        clone: null,
        drag: null,
        resize: null,
        timer: null,
        moved: false,
      };

      window.addEventListener('resize', () => {
        if (this.magnifier.open) {
          this.clampLens();
          this.drawMagnifier();
        }
      });

      this.bindTimerPanel();
      this.bindPanelDrag();
      this.bindRollcallPanel();
      this.bindPiano();
      this.bindMagnifier();

      document.querySelectorAll('.tool-panel__close').forEach((btn) => {
        App.bindButton(btn, () => this.hidePanel(btn.dataset.close), { guard: 240 });
      });
      window.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
          this.hidePanel('timer-panel');
          this.hidePanel('rollcall-panel');
          this.hidePanel('piano-panel');
          this.toggleFullscreen(false);
          if (this.magnifier.open) this.closeMagnifier();
        }
      });
    }

    /* ---------- 更多面板入口 ---------- */

    handle(key) {
      if (key === 'magnifier') {
        if (this.ui.state.tool === 'magnifier') this.closeMagnifier();
        else this.ui.setTool('magnifier');
      } else if (key === 'timer') {
        this.togglePanel('timer-panel');
      } else if (key === 'roll') {
        this.togglePanel('rollcall-panel');
      } else if (key === 'piano') {
        this.togglePanel('piano-panel');
      }
    }

    onToolChanged(tool) {
      if (tool !== 'magnifier') this.lastTool = tool;
      if (tool === 'magnifier') this.openMagnifier();
      else if (this.magnifier.open) this.closeMagnifier(false);
    }

    /* ---------- 面板通用 ---------- */

    showPanel(id) {
      const panel = document.getElementById(id);
      ['timer-panel', 'rollcall-panel', 'piano-panel'].forEach((other) => {
        if (other !== id) this.hidePanel(other);
      });
      panel.hidden = false;
      if (id === 'timer-panel') this.prewarmAlarm();
      // 拖动过的面板保持用户放置的位置
      if (!this.panelMoved.has(id)) this.ui.place(panel, this.ui.toolbar);
      this.ui.reportInteractiveRects();
    }

    hidePanel(id) {
      const panel = document.getElementById(id);
      if (panel) panel.hidden = true;
      if (id === 'piano-panel') {
        [...this.pianoVoices.keys()].forEach((pointerId) => this.stopPiano(pointerId));
      }
      this.ui.reportInteractiveRects();
    }

    togglePanel(id) {
      const panel = document.getElementById(id);
      if (panel.hidden) this.showPanel(id);
      else this.hidePanel(id);
    }

    /* ---------- 钢琴 ---------- */

    bindPiano() {
      const wrap = document.getElementById('piano-keys');
      if (!wrap) return;
      const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
      const whites = [0, 2, 4, 5, 7, 9, 11];
      const hasBlack = { 0: true, 2: true, 5: true, 7: true, 9: true };
      this.pianoVoices = new Map();

      for (let octave = 0; octave < 2; octave += 1) {
        whites.forEach((pc) => {
          const midi = 60 + octave * 12 + pc;
          const key = document.createElement('button');
          key.type = 'button';
          key.className = 'piano__white';
          key.dataset.midi = String(midi);
          key.innerHTML = `<b>${names[pc]}${octave + 4}</b>`;
          this.bindPianoKey(key, midi);
          wrap.appendChild(key);
        });
      }

      // 黑键绝对定位在相邻白键交界处
      let whiteIndex = 0;
      for (let octave = 0; octave < 2; octave += 1) {
        whites.forEach((pc) => {
          if (hasBlack[pc]) {
            const midi = 60 + octave * 12 + pc + 1;
            const key = document.createElement('button');
            key.type = 'button';
            key.className = 'piano__black';
            key.dataset.midi = String(midi);
            key.style.left = `calc(${((whiteIndex + 1) * 100) / 15}% - 2.08%)`;
            key.innerHTML = `<b>${names[pc + 1]}</b>`;
            this.bindPianoKey(key, midi);
            wrap.appendChild(key);
          }
          whiteIndex += 1;
        });
      }
    }

    bindPianoKey(key, midi) {
      key.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.startPiano(midi, key, event.pointerId);
        key.setPointerCapture(event.pointerId);
      });
      const stop = (event) => {
        event.stopPropagation();
        this.stopPiano(event.pointerId);
      };
      key.addEventListener('pointerup', stop);
      key.addEventListener('pointercancel', stop);
      key.addEventListener('lostpointercapture', stop);
    }

    startPiano(midi, key, pointerId) {
      const ctx = this.ensureAudio();
      if (!ctx) return;
      if (ctx.state === 'suspended') ctx.resume();
      const freq = 440 * 2 ** ((midi - 69) / 12);
      const now = ctx.currentTime;

      // 主输出：快速起音 + 指数衰减，松手再短释放，接近琴弦而非电子长音
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, now);
      master.gain.linearRampToValueAtTime(0.42, now + 0.005);
      master.gain.setTargetAtTime(0.05, now + 0.005, 0.4);
      master.connect(ctx.destination);

      // 低通削掉刺耳高频
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(Math.min(6500, freq * 7), now);
      filter.Q.value = 0.4;
      filter.connect(master);

      const oscs = [];
      // 基频 + 泛音列：泛音越高衰减越快，起音明亮、随后迅速转柔
      const partials = [
        [1, 0.55, 'triangle'],
        [2, 0.26, 'sine'],
        [3, 0.12, 'sine'],
        [4, 0.06, 'sine'],
        [5, 0.03, 'sine'],
      ];
      partials.forEach(([mult, amp, type]) => {
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.setValueAtTime(freq * mult, now);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(amp, now);
        gain.gain.setTargetAtTime(amp * 0.15, now, 0.6 / mult);
        osc.connect(gain);
        gain.connect(filter);
        osc.start(now);
        oscs.push(osc);
      });

      // 轻微失谐的第二基频增加厚度
      const detune = ctx.createOscillator();
      detune.type = 'sine';
      detune.frequency.setValueAtTime(freq, now);
      detune.detune.setValueAtTime(4, now);
      const detuneGain = ctx.createGain();
      detuneGain.gain.setValueAtTime(0.22, now);
      detuneGain.gain.setTargetAtTime(0.04, now, 0.5);
      detune.connect(detuneGain);
      detuneGain.connect(filter);
      detune.start(now);
      oscs.push(detune);

      key.classList.add('is-active');
      this.pianoVoices.set(pointerId, { oscs, master, key });
    }

    stopPiano(pointerId) {
      const voice = this.pianoVoices.get(pointerId);
      if (!voice) return;
      const ctx = this.ensureAudio();
      const now = ctx ? ctx.currentTime : 0;
      try {
        voice.master.gain.cancelScheduledValues(now);
        voice.master.gain.setValueAtTime(Math.max(voice.master.gain.value, 0.0001), now);
        voice.master.gain.setTargetAtTime(0.0001, now, 0.06);
        voice.oscs.forEach((osc) => osc.stop(now + 0.4));
      } catch (err) {
        /* 已停止的振荡器忽略即可 */
      }
      voice.key.classList.remove('is-active');
      this.pianoVoices.delete(pointerId);
    }

    /* ---------- 放大镜 ---------- */

    bindMagnifier() {
      const lens = document.getElementById('magnifier');
      const handle = document.getElementById('magnifier-handle');
      const spot = document.getElementById('magnifier-spot');

      lens.addEventListener('pointerdown', (event) => {
        if (event.target.closest('button') || event.target === handle) return;
        const rect = lens.getBoundingClientRect();
        this.magnifier.drag = { dx: event.clientX - rect.left, dy: event.clientY - rect.top };
        lens.setPointerCapture(event.pointerId);
        event.preventDefault();
      });
      lens.addEventListener('pointermove', (event) => {
        if (!this.magnifier.drag) return;
        const rect = lens.getBoundingClientRect();
        // 镜框可部分移出屏幕，让放大中心抵达四角和四边；仍保留中心区域可拖回
        const x = clamp(event.clientX - this.magnifier.drag.dx, 24 - rect.width / 2, window.innerWidth - 24 - rect.width / 2);
        const y = clamp(event.clientY - this.magnifier.drag.dy, 24 - rect.height / 2, window.innerHeight - 24 - rect.height / 2);
        lens.style.left = `${Math.round(x)}px`;
        lens.style.top = `${Math.round(y)}px`;
        this.drawMagnifier();
      });
      const stopDrag = () => {
        this.magnifier.drag = null;
      };
      lens.addEventListener('pointerup', stopDrag);
      lens.addEventListener('pointercancel', stopDrag);

      handle.addEventListener('pointerdown', (event) => {
        const rect = lens.getBoundingClientRect();
        this.magnifier.resize = { x: event.clientX, y: event.clientY, w: rect.width, h: rect.height };
        handle.setPointerCapture(event.pointerId);
        event.stopPropagation();
        event.preventDefault();
      });
      handle.addEventListener('pointermove', (event) => {
        const resize = this.magnifier.resize;
        if (!resize) return;
        const width = clamp(resize.w + event.clientX - resize.x, 220, window.innerWidth * 0.86);
        const height = clamp(resize.h + event.clientY - resize.y, 150, window.innerHeight * 0.86);
        lens.style.width = `${Math.round(width)}px`;
        lens.style.height = `${Math.round(height)}px`;
        this.drawMagnifier();
      });
      const stopResize = () => {
        this.magnifier.resize = null;
      };
      handle.addEventListener('pointerup', stopResize);
      handle.addEventListener('pointercancel', stopResize);

      App.bindButton(spot, () => {
        this.magnifier.spot = !this.magnifier.spot;
        lens.classList.toggle('is-spot', this.magnifier.spot);
        spot.classList.toggle('is-active', this.magnifier.spot);
        this.drawMagnifier();
      });
      App.bindButton(document.getElementById('magnifier-close'), () => this.closeMagnifier(), { guard: 300 });
    }

    openMagnifier() {
      if (this.magnifier.open) return;
      this.magnifier.open = true;
      this.magnifier.prevTool = this.lastTool || 'pen';
      const lens = document.getElementById('magnifier');
      if (!this.magnifier.moved) {
        const width = Math.min(420, window.innerWidth - 24);
        const height = Math.min(264, window.innerHeight - 24);
        lens.style.width = `${width}px`;
        lens.style.height = `${height}px`;
        lens.style.left = `${Math.round((window.innerWidth - width) / 2)}px`;
        lens.style.top = `${Math.round((window.innerHeight - height) / 2)}px`;
      }
      lens.hidden = false;
      this.magnifier.moved = true;

      if (bridge && bridge.grabScreen) {
        // 抓屏时先把镜框藏起来，避免把放大镜自身也拍进去
        this.refreshScreenGrab(true);
      } else {
        this.buildMagnifierClone();
      }
      this.drawMagnifier();
      this.ui.reportInteractiveRects();
    }

    closeMagnifier(restoreTool = true) {
      if (!this.magnifier.open) return;
      this.magnifier.open = false;
      document.getElementById('magnifier').hidden = true;
      clearInterval(this.magnifier.timer);
      this.magnifier.timer = null;
      this.magnifier.img = null;
      this.magnifier.clone = null;
      document.body.classList.remove('has-screen-grab');
      document.getElementById('magnifier-view').innerHTML = '';
      this.magnifier.spot = false;
      document.getElementById('magnifier').classList.remove('is-spot');
      document.getElementById('magnifier-spot').classList.remove('is-active');
      if (restoreTool) this.ui.setTool(this.magnifier.prevTool || 'pen');
    }

    async refreshScreenGrab(hideLens) {
      if (!bridge || !bridge.grabScreen) return;
      const lens = document.getElementById('magnifier');
      if (hideLens) {
        lens.style.visibility = 'hidden';
        // 等透明顶层完成合成再抓屏，避免把镜框本身拍进去
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      }
      try {
        const dataUrl = await bridge.grabScreen();
        if (!dataUrl) return;
        const image = new Image();
        image.onload = () => {
          this.magnifier.img = image;
          document.body.classList.add('has-screen-grab');
          this.drawMagnifier();
        };
        image.src = dataUrl;
      } catch (err) {
        /* 取屏失败时保持上一帧，不影响其他批注功能 */
      } finally {
        if (hideLens) lens.style.visibility = '';
      }
    }

    /** 浏览器预览没有取屏能力：把当前画面克隆一份，用 CSS 放大 */
    buildMagnifierClone() {
      const view = document.getElementById('magnifier-view');
      view.innerHTML = '';
      const source = document.getElementById('stage');
      const clone = source.cloneNode(true);
      clone.removeAttribute('id');
      clone.querySelectorAll('[id]').forEach((el) => el.removeAttribute('id'));
      const srcCanvases = source.querySelectorAll('canvas');
      const dstCanvases = clone.querySelectorAll('canvas');
      dstCanvases.forEach((dst, index) => {
        const src = srcCanvases[index];
        if (!src) return;
        dst.width = src.width;
        dst.height = src.height;
        const ctx = dst.getContext('2d');
        ctx.drawImage(src, 0, 0);
      });
      clone.style.position = 'absolute';
      clone.style.left = '0';
      clone.style.top = '0';
      clone.style.width = `${window.innerWidth}px`;
      clone.style.height = `${window.innerHeight}px`;
      clone.style.transformOrigin = '0 0';
      if (document.body.classList.contains('demo')) clone.style.background = '#e7eaf1';
      view.appendChild(clone);
      this.magnifier.clone = clone;
    }

    drawMagnifier() {
      if (!this.magnifier.open) return;
      const lens = document.getElementById('magnifier');
      const rect = lens.getBoundingClientRect();
      const zoom = this.magnifier.zoom;
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const halfW = rect.width / (2 * zoom);
      const halfH = rect.height / (2 * zoom);
      // 靠近边缘时把取景框收进屏幕，而不是把负坐标交给 drawImage 留下空白
      const sourceX = clamp(centerX, halfW, Math.max(halfW, window.innerWidth - halfW));
      const sourceY = clamp(centerY, halfH, Math.max(halfH, window.innerHeight - halfH));

      if (this.magnifier.img) {
        const canvas = document.getElementById('magnifier-canvas');
        const dpr = window.devicePixelRatio || 1;
        const pixelWidth = Math.round(rect.width * dpr);
        const pixelHeight = Math.round(rect.height * dpr);
        if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
        if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
        const ctx = canvas.getContext('2d');
        const image = this.magnifier.img;
        const sx = (sourceX - halfW) * (image.naturalWidth / window.innerWidth);
        const sy = (sourceY - halfH) * (image.naturalHeight / window.innerHeight);
        const sw = (rect.width / zoom) * (image.naturalWidth / window.innerWidth);
        const sh = (rect.height / zoom) * (image.naturalHeight / window.innerHeight);
        ctx.drawImage(image, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
        return;
      }

      const clone = this.magnifier.clone;
      if (clone) {
        const tx = rect.width / 2 - sourceX * zoom;
        const ty = rect.height / 2 - sourceY * zoom;
        clone.style.transform = `translate(${tx}px, ${ty}px) scale(${zoom})`;
      }
    }

    clampLens() {
      const lens = document.getElementById('magnifier');
      const rect = lens.getBoundingClientRect();
      lens.style.left = `${clamp(rect.left, 24 - rect.width / 2, window.innerWidth - 24 - rect.width / 2)}px`;
      lens.style.top = `${clamp(rect.top, 24 - rect.height / 2, window.innerHeight - 24 - rect.height / 2)}px`;
    }

    /* ---------- 教学小窗标题栏拖动 ---------- */

    bindPanelDrag() {
      ['timer-panel', 'rollcall-panel', 'piano-panel'].forEach((id) => {
        const panel = document.getElementById(id);
        const head = panel.querySelector('.tool-panel__head');
        let drag = null;

        head.addEventListener('pointerdown', (event) => {
          if (event.target.closest('button')) return;
          const rect = panel.getBoundingClientRect();
          drag = { id: event.pointerId, dx: event.clientX - rect.left, dy: event.clientY - rect.top };
          head.setPointerCapture(event.pointerId);
          event.preventDefault();
        });
        head.addEventListener('pointermove', (event) => {
          if (!drag || drag.id !== event.pointerId) return;
          const rect = panel.getBoundingClientRect();
          const x = clamp(event.clientX - drag.dx, 8, window.innerWidth - rect.width - 8);
          const y = clamp(event.clientY - drag.dy, 8, window.innerHeight - rect.height - 8);
          panel.style.left = `${Math.round(x)}px`;
          panel.style.top = `${Math.round(y)}px`;
          this.panelMoved.add(id);
          this.ui.reportInteractiveRects();
        });
        const stop = (event) => {
          if (!drag || drag.id !== event.pointerId) return;
          drag = null;
          this.ui.reportInteractiveRects();
        };
        head.addEventListener('pointerup', stop);
        head.addEventListener('pointercancel', stop);
      });
    }

    /* ---------- 计时器 ---------- */

    bindTimerPanel() {
      document.querySelectorAll('#timer-panel .timer__step').forEach((btn) => {
        App.bindButton(btn, () => this.stepTimer(Number(btn.dataset.delta)));
      });
      document.querySelectorAll('#timer-modes button').forEach((btn) => {
        App.bindButton(btn, () => this.setTimerMode(btn.dataset.mode));
      });
      App.bindButton(document.getElementById('timer-toggle'), () => {
        if (this.timer.running) this.pauseTimer();
        else this.startTimer();
      });
      App.bindButton(document.getElementById('timer-reset'), () => this.resetTimer());
      App.bindButton(document.getElementById('timer-full'), () => this.toggleFullscreen(true), { guard: 240 });

      const overlay = document.getElementById('timer-fullscreen');
      App.bindButton(overlay, () => this.toggleFullscreen(false), { guard: 240 });

      this.renderTimer();
    }

    setTimerMode(mode) {
      if (this.timer.mode === mode) return;
      this.pauseTimer();
      this.timer.mode = mode === 'stopwatch' ? 'stopwatch' : 'countdown';
      this.timer.finished = false;
      document.getElementById('timer-panel').classList.toggle('is-stopwatch', this.timer.mode === 'stopwatch');
      document.querySelectorAll('#timer-modes button').forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.mode === this.timer.mode);
      });
      if (this.timer.mode === 'stopwatch') {
        this.timer.total = 0;
        this.timer.remaining = 0;
      } else {
        this.timer.total = 300;
        this.timer.remaining = 300;
      }
      this.renderTimer();
    }

    /** 时 / 分 / 秒的加减；计时中也可以直接加减 */
    stepTimer(delta) {
      if (this.timer.mode === 'stopwatch') return;
      this.timer.finished = false;
      if (this.timer.running) {
        this.timer.remaining = Math.max(0, this.timer.remaining + delta);
        this.timer.total = Math.max(0, this.timer.total + delta);
        if (this.timer.remaining <= 0) {
          this.pauseTimer();
          this.timer.total = 0;
          this.timer.remaining = 0;
        }
      } else {
        this.timer.total = clamp(this.timer.total + delta, 0, 359999);
        this.timer.remaining = this.timer.total;
      }
      this.renderTimer();
    }

    toggleFullscreen(show) {
      const overlay = document.getElementById('timer-fullscreen');
      overlay.hidden = !show;
      this.ui.reportInteractiveRects();
    }

    prewarmAlarm() {
      if (this.timer.audioEl || this.alarmPrewarmScheduled) return;
      this.alarmPrewarmScheduled = true;
      const prepare = () => {
        this.alarmPrewarmScheduled = false;
        if (!alarmUrl) alarmUrl = buildAlarmDataUrl();
        if (!this.timer.audioEl) {
          this.timer.alarmUrl = alarmUrl;
          this.timer.audioEl = new Audio(alarmUrl);
          this.timer.audioEl.preload = 'auto';
        }
      };
      // 面板先显示，再在空闲时间准备铃声，首次点击“开始”不再现场编码 WAV
      if (window.requestIdleCallback) window.requestIdleCallback(prepare, { timeout: 400 });
      else setTimeout(prepare, 80);
    }

    /** 到点铃声，用 Web Audio 合成，不依赖音频文件 */
    ensureAudio() {
      if (this.timer.audio) {
        if (this.timer.audio.state === 'suspended') this.timer.audio.resume();
        return this.timer.audio;
      }
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      try {
        this.timer.audio = new Ctx();
      } catch (err) {
        return null;
      }
      return this.timer.audio;
    }

    prepareAlarm() {
      if (!this.timer.audioEl) {
        if (!alarmUrl) alarmUrl = buildAlarmDataUrl();
        this.timer.alarmUrl = alarmUrl;
        this.timer.audioEl = new Audio(alarmUrl);
        this.timer.audioEl.preload = 'auto';
      }
      // 借用户点击的时机解锁一次，保证到点能自动响
      const el = this.timer.audioEl;
      el.volume = 0;
      try {
        const played = el.play();
        if (played && played.then) {
          played
            .then(() => {
              el.pause();
              el.currentTime = 0;
              el.volume = 1;
            })
            .catch(() => {
              el.volume = 1;
            });
        } else {
          el.volume = 1;
        }
      } catch (err) {
        el.volume = 1;
      }
    }

    playAlarm() {
      const el = this.timer.audioEl;
      if (el) {
        try {
          el.pause();
          el.currentTime = 0;
          el.volume = 1;
          const played = el.play();
          if (played && played.catch) {
            played.catch(() => this.playAlarmTone());
            return;
          }
          return;
        } catch (err) {
          /* 落到 Web Audio 兜底 */
        }
      }
      this.playAlarmTone();
    }

    playAlarmTone() {
      const ctx = this.ensureAudio();
      if (!ctx) return;
      if (ctx.state === 'suspended') ctx.resume();
      const now = ctx.currentTime + 0.05;
      for (let ring = 0; ring < 3; ring += 1) {
        for (let beep = 0; beep < 2; beep += 1) {
          const at = now + ring * 0.5 + beep * 0.17;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(1046, at);
          gain.gain.setValueAtTime(0.0001, at);
          gain.gain.exponentialRampToValueAtTime(0.28, at + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.14);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(at);
          osc.stop(at + 0.16);
        }
      }
    }

    startTimer() {
      if (this.timer.running) return;
      this.ensureAudio();
      this.prepareAlarm();
      if (this.timer.mode === 'countdown') {
        if (this.timer.total <= 0) return;
        if (this.timer.remaining <= 0) this.timer.remaining = this.timer.total;
      }
      this.timer.finished = false;
      this.timer.running = true;
      this.timer.last = Date.now();
      document.getElementById('timer-toggle').innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M8 5v14M16 5v14"/></svg>';
      clearInterval(this.timer.tick);
      this.timer.tick = setInterval(() => this.tickTimer(), 200);
    }

    pauseTimer() {
      this.timer.running = false;
      clearInterval(this.timer.tick);
      this.timer.tick = null;
      const toggle = document.getElementById('timer-toggle');
      if (toggle) toggle.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>';
    }

    resetTimer() {
      this.pauseTimer();
      this.timer.finished = false;
      if (this.timer.mode === 'stopwatch') {
        this.timer.total = 0;
        this.timer.remaining = 0;
      } else {
        this.timer.remaining = this.timer.total;
      }
      this.renderTimer();
    }

    tickTimer() {
      const now = Date.now();
      const elapsed = (now - this.timer.last) / 1000;
      this.timer.last = now;
      if (this.timer.mode === 'stopwatch') {
        this.timer.remaining += elapsed;
        this.timer.total = this.timer.remaining;
      } else {
        this.timer.remaining = Math.max(0, this.timer.remaining - elapsed);
        if (this.timer.remaining <= 0) {
          this.finishCountdown();
          return;
        }
      }
      this.renderTimer();
    }

    /** 倒计时结束：响铃、提示，并自动归零，下一次加减从 0 开始 */
    finishCountdown() {
      this.pauseTimer();
      this.timer.remaining = 0;
      this.timer.total = 0;
      this.timer.finished = true;
      this.renderTimer();
      this.playAlarm();
      this.ui.toast('倒计时结束', 2200);
    }

    renderTimer() {
      const remaining = Math.max(0, Math.ceil(this.timer.remaining));
      const rendered = `${remaining}:${this.timer.finished}`;
      if (this.timer.rendered === rendered) return;
      this.timer.rendered = rendered;
      const hours = Math.floor(remaining / 3600);
      const minutes = Math.floor((remaining % 3600) / 60);
      const seconds = remaining % 60;
      const h = pad2(hours);
      const m = pad2(minutes);
      const s = pad2(seconds);

      document.getElementById('timer-h1').textContent = h[0];
      document.getElementById('timer-h2').textContent = h[1];
      document.getElementById('timer-m1').textContent = m[0];
      document.getElementById('timer-m2').textContent = m[1];
      document.getElementById('timer-s1').textContent = s[0];
      document.getElementById('timer-s2').textContent = s[1];
      document.getElementById('timer-fullscreen-time').textContent = `${h}:${m}:${s}`;

      const clock = document.querySelector('.timer__clock');
      clock.classList.toggle('is-finished', this.timer.finished);
      clock.dataset.seconds = String(remaining);
    }

    /* ---------- 随机点名 ---------- */

    bindRollcallPanel() {
      const names = document.getElementById('rollcall-names');
      try {
        names.value = localStorage.getItem('ppt-anno.names') || '';
      } catch (err) {
        /* 某些环境禁用本地存储，忽略 */
      }
      names.addEventListener('input', () => {
        try {
          localStorage.setItem('ppt-anno.names', names.value);
        } catch (err) {
          /* 忽略 */
        }
      });
      App.bindButton(document.getElementById('rollcall-go'), () => this.rollCall());
    }

    nameList() {
      return document
        .getElementById('rollcall-names')
        .value.split(/\r?\n/)
        .map((name) => name.trim())
        .filter(Boolean);
    }

    rollCall() {
      if (this.rolling) return;
      const names = this.nameList();
      const result = document.getElementById('rollcall-result');
      if (!names.length) {
        result.textContent = '先输入名单，每行一个名字';
        return;
      }

      this.rolling = true;
      let step = 0;
      clearInterval(this.rollTimer);
      this.rollTimer = setInterval(() => {
        result.textContent = names[Math.floor(Math.random() * names.length)];
        step += 1;
        if (step >= 14) {
          clearInterval(this.rollTimer);
          this.rollTimer = null;
          result.textContent = names[Math.floor(Math.random() * names.length)];
          this.rolling = false;
        }
      }, 70);
    }

    resetSession() {
      ['timer-panel', 'rollcall-panel', 'piano-panel'].forEach((id) => this.hidePanel(id));
      this.toggleFullscreen(false);
      this.closeMagnifier(false);
      document.body.classList.remove('has-screen-grab');
      this.magnifier.moved = false;
      this.lastTool = 'pen';

      this.pauseTimer();
      this.timer.mode = 'countdown';
      this.timer.total = 300;
      this.timer.remaining = 300;
      this.timer.finished = false;
      document.getElementById('timer-panel').classList.remove('is-stopwatch');
      document.querySelectorAll('#timer-modes button').forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.mode === 'countdown');
      });
      if (this.timer.audioEl) {
        this.timer.audioEl.pause();
        this.timer.audioEl.currentTime = 0;
      }
      this.renderTimer();

      clearInterval(this.rollTimer);
      this.rollTimer = null;
      this.rolling = false;
      document.getElementById('rollcall-result').textContent = '准备好了吗？';
      this.panelMoved.clear();
      this.ui.reportInteractiveRects();
    }

    view() {
      return {
        tool: this.ui.state.tool,
        timerPanel: !document.getElementById('timer-panel').hidden,
        rollcallPanel: !document.getElementById('rollcall-panel').hidden,
        timerRunning: this.timer.running,
        timerRemaining: Math.ceil(this.timer.remaining),
        timerTotal: this.timer.total,
        timerMode: this.timer.mode,
        timerFinished: this.timer.finished,
        timerAudio: Boolean(this.timer.audioEl || this.timer.audio),
        timerFullscreen: !document.getElementById('timer-fullscreen').hidden,
        magnifierOpen: this.magnifier.open,
        magnifierSpot: this.magnifier.spot,
        magnifierRect: this.magnifier.open
          ? document.getElementById('magnifier').getBoundingClientRect().toJSON()
          : null,
        rollcallResult: document.getElementById('rollcall-result').textContent,
      };
    }
  }

  App.Tools = Tools;
})();
