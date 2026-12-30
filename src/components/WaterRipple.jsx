import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';

/**
 * Water-ripple trail rendered on one fixed Canvas (desktop / fine pointer only).
 *
 * - Every pointer move spawns a small soft ripple at the cursor position (throttled by distance/time).
 * - Ripples expand, glow and fade like rings on water; the loop stops completely when no ripple is alive.
 * - A hard pool limit (MAX_RIPPLES) keeps the cost constant during fast mouse movement.
 * - Colours follow the active theme (warm peach/rose or electric blue/cyan).
 */
const MAX_RIPPLES = 22;
const MIN_DISTANCE = 16;
const MIN_INTERVAL = 55;

const THEMES = {
  warm: { a: '255, 208, 176', b: '242, 164, 180', c: '228, 93, 127' },
  blue: { a: '155, 231, 255', b: '58, 160, 255', c: '30, 107, 255' },
};

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

const WaterRipple = forwardRef(function WaterRipple(props, ref) {
  const canvasRef = useRef(null);
  const ripplesRef = useRef([]);
  const rafRef = useRef(0);
  const runningRef = useRef(false);
  const lastRef = useRef({ x: 0, y: 0, t: 0, set: false });
  const startRef = useRef(() => {});

  const push = (x, y, options = {}) => {
    const now = performance.now();
    const last = lastRef.current;
    if (!options.force) {
      const dx = x - last.x;
      const dy = y - last.y;
      if (last.set && now - last.t < MIN_INTERVAL && dx * dx + dy * dy < MIN_DISTANCE * MIN_DISTANCE) return;
    }
    lastRef.current = { x, y, t: now, set: true };

    const list = ripplesRef.current;
    list.push({
      x,
      y,
      born: now,
      life: options.life ?? 1050 + Math.random() * 550,
      maxR: options.maxR ?? 40 + Math.random() * 34,
      strength: options.strength ?? 1,
      delay: options.delay ?? 0,
    });
    if (list.length > MAX_RIPPLES) list.splice(0, list.length - MAX_RIPPLES);
    startRef.current();
  };

  useImperativeHandle(ref, () => ({
    spawn(x, y, options) {
      push(x, y, options);
    },
    burst(x, y) {
      // Click: one bright ring + four small droplets around the cursor.
      push(x, y, { force: true, maxR: 86, life: 620, strength: 1.25 });
      for (let i = 0; i < 4; i += 1) {
        const angle = (Math.PI * 2 * i) / 4 + Math.PI / 4;
        push(x + Math.cos(angle) * 10, y + Math.sin(angle) * 10, {
          force: true,
          maxR: 46,
          life: 760,
          strength: 0.75,
          delay: 40 + i * 25,
        });
      }
    },
    clear() {
      ripplesRef.current = [];
    },
  }));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = window.innerWidth;
      const h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const drawFrame = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      ctx.clearRect(0, 0, w, h);
      const now = performance.now();
      const theme = THEMES[document.documentElement.getAttribute('data-theme') === 'blue' ? 'blue' : 'warm'];
      const list = ripplesRef.current;

      for (let i = list.length - 1; i >= 0; i -= 1) {
        const r = list[i];
        const age = now - r.born - r.delay;
        if (age < 0) continue;
        const p = age / r.life;
        if (p >= 1) {
          list.splice(i, 1);
          continue;
        }
        const ease = easeOutCubic(p);
        const radius = Math.max(1, r.maxR * ease);
        const alpha = Math.pow(1 - p, 2.1) * 0.5 * r.strength;

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.shadowColor = `rgba(${theme.a}, ${alpha * 0.9})`;
        ctx.shadowBlur = 10;

        // Outer ring.
        ctx.beginPath();
        ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
        ctx.lineWidth = Math.max(0.35, 1.5 * (1 - p));
        ctx.strokeStyle = `rgba(${theme.a}, ${alpha})`;
        ctx.stroke();

        // Inner, slightly delayed ring — gives the "wave spreading" depth.
        const innerP = Math.max(0, p - 0.13);
        if (innerP < 1) {
          const innerAlpha = Math.pow(1 - innerP, 2.4) * 0.32 * r.strength;
          ctx.beginPath();
          ctx.arc(r.x, r.y, Math.max(0.6, r.maxR * 0.68 * easeOutCubic(innerP)), 0, Math.PI * 2);
          ctx.lineWidth = 0.8;
          ctx.strokeStyle = `rgba(${theme.b}, ${innerAlpha})`;
          ctx.stroke();
        }

        // Faint filled centre for a wet, glassy highlight.
        if (p < 0.55) {
          const gradient = ctx.createRadialGradient(r.x, r.y, 0, r.x, r.y, radius);
          gradient.addColorStop(0, `rgba(${theme.c}, ${alpha * 0.22})`);
          gradient.addColorStop(0.65, `rgba(${theme.b}, ${alpha * 0.1})`);
          gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = gradient;
          ctx.beginPath();
          ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      if (list.length) {
        rafRef.current = window.requestAnimationFrame(drawFrame);
      } else {
        runningRef.current = false;
        rafRef.current = 0;
        ctx.clearRect(0, 0, w, h);
      }
    };

    startRef.current = () => {
      if (runningRef.current) return;
      runningRef.current = true;
      rafRef.current = window.requestAnimationFrame(drawFrame);
    };

    return () => {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
      runningRef.current = false;
      window.removeEventListener('resize', resize);
    };
  }, []);

  return <canvas ref={canvasRef} className="ripple-canvas" aria-hidden="true" data-testid="ripple-canvas" />;
});

export default WaterRipple;
