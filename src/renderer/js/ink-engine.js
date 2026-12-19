'use strict';

(function () {
  const App = (window.App = window.App || {});

  const ERASER_WIDTH = 30;

  /**
   * 笔迹层绘制引擎。
   * 桌面端窗口整体透明：canvas 之下是 PPT / WPS 的放映画面，
   * 因此橡皮用 destination-out 做像素擦除时只会擦掉笔迹，碰不到下层画面。
   */
  class InkEngine {
    constructor(canvas, options) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.page = { pageNo: 1, actions: [] };
      // 多指书写：每个 pointerId 各自一条进行中的笔迹
      this.live = new Map();
      this.dpr = 1;
      // 板中板缩成小窗时由 CSS 决定显示尺寸，画布位图保持全屏分辨率
      this.manageCss = !options || options.manageCss !== false;
      this.images = new WeakMap();
      this.resize();
      window.addEventListener('resize', () => {
        this.resize();
        this.renderAll();
      });
    }

    resize() {
      const width = Math.max(1, window.innerWidth);
      const height = Math.max(1, window.innerHeight);
      const dpr = window.devicePixelRatio || 1;
      this.dpr = dpr;
      this.canvas.width = Math.round(width * dpr);
      this.canvas.height = Math.round(height * dpr);
      if (this.manageCss) {
        this.canvas.style.width = `${width}px`;
        this.canvas.style.height = `${height}px`;
      }
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    setPage(page) {
      // 同一页内的落笔提交（store.add）也会走到这里；只有真正换页时才丢弃进行中的多指笔迹
      const changed = this.page !== page;
      this.page = page;
      if (changed) this.live = new Map();
      this.renderAll();
    }

    begin(pointerId, opts, point) {
      const isErase = opts.tool === 'eraser';
      const stroke = {
        kind: isErase ? 'erase' : 'stroke',
        tool: opts.tool,
        color: opts.color,
        width: opts.width,
        alpha: opts.alpha,
        points: [{ x: point.x, y: point.y }],
      };
      this.live.set(pointerId, stroke);
      if (opts.tool === 'highlighter') {
        this.renderAll();
      } else {
        this.paintAction(stroke);
      }
      return stroke;
    }

    extend(pointerId, point) {
      const stroke = this.live.get(pointerId);
      if (!stroke) return;
      const prev = stroke.points[stroke.points.length - 1];
      if (Math.abs(point.x - prev.x) < 0.4 && Math.abs(point.y - prev.y) < 0.4) return;
      stroke.points.push({ x: point.x, y: point.y });

      if (stroke.tool === 'highlighter') {
        // 半透明笔迹必须整笔重绘，否则分段叠加会出现深浅接缝
        this.renderAll();
      } else {
        this.paintSegment(stroke, prev, stroke.points[stroke.points.length - 1]);
      }
    }

    end(pointerId) {
      const stroke = this.live.get(pointerId);
      this.live.delete(pointerId);
      if (!stroke) return null;
      if (stroke.points.length === 1) {
        stroke.points.push({ x: stroke.points[0].x + 0.6, y: stroke.points[0].y + 0.6 });
      }
      // 收笔后由 store 变更驱动的 renderAll 统一走平滑曲线，并保留其他手指仍在写的笔迹
      return stroke;
    }

    /** 实时绘制单段：只用 lineTo，收笔后由 renderAll 统一走平滑曲线 */
    paintSegment(stroke, from, to) {
      const ctx = this.ctx;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (stroke.kind === 'erase') {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = ERASER_WIDTH;
      } else {
        ctx.globalAlpha = stroke.alpha == null ? 1 : stroke.alpha;
        ctx.strokeStyle = stroke.color;
        ctx.lineWidth = stroke.width;
      }
      ctx.beginPath();
      ctx.moveTo(from.x, from.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      ctx.restore();
    }

    renderAll() {
      const ctx = this.ctx;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      const actions = this.page ? this.page.actions : [];
      for (let i = 0; i < actions.length; i += 1) this.paintAction(actions[i]);
      this.live.forEach((stroke) => this.paintAction(stroke));
    }

    paintAction(action) {
      const ctx = this.ctx;
      if (action.kind === 'clear') {
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        return;
      }
      // 移动 / 缩放 / 删除后的整页快照
      if (action.kind === 'replace') {
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        const actions = action.actions || [];
        for (let i = 0; i < actions.length; i += 1) this.paintAction(actions[i]);
        return;
      }
      if (action.kind === 'image') {
        const image = this.resolveImage(action);
        if (image && image.complete && image.naturalWidth) {
          ctx.drawImage(image, action.x, action.y, action.width, action.height);
        }
        return;
      }
      const points = action.points;
      if (!points || !points.length) return;

      const isErase = action.kind === 'erase';
      const width = isErase ? ERASER_WIDTH : action.width;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (isErase) {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.strokeStyle = '#000';
        ctx.fillStyle = '#000';
      } else {
        ctx.globalAlpha = action.alpha == null ? 1 : action.alpha;
        ctx.strokeStyle = action.color;
        ctx.fillStyle = action.color;
      }
      ctx.lineWidth = width;

      if (points.length === 1) {
        ctx.beginPath();
        ctx.arc(points[0].x, points[0].y, width / 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      ctx.beginPath();
      ctx.moveTo(points[0].x, points[0].y);
      if (points.length === 2) {
        ctx.lineTo(points[1].x, points[1].y);
      } else {
        for (let i = 1; i < points.length - 1; i += 1) {
          const midX = (points[i].x + points[i + 1].x) / 2;
          const midY = (points[i].y + points[i + 1].y) / 2;
          ctx.quadraticCurveTo(points[i].x, points[i].y, midX, midY);
        }
        const last = points[points.length - 1];
        ctx.lineTo(last.x, last.y);
      }
      ctx.stroke();
      ctx.restore();
    }

    /** 截取到本页贴进来的位图：按 action 缓存图片对象，加载完后重绘一次 */
    resolveImage(action) {
      let image = this.images.get(action);
      if (!image) {
        image = new Image();
        image.onload = () => this.renderAll();
        image.src = action.src;
        this.images.set(action, image);
      }
      return image;
    }
  }

  InkEngine.ERASER_WIDTH = ERASER_WIDTH;
  App.InkEngine = InkEngine;
})();
