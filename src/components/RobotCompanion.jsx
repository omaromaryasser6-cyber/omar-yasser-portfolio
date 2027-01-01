import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { MessageCircle, RotateCcw, X } from 'lucide-react';
import { useUi } from '../context/UiContext';
import { gsap } from '../lib/gsap';
import usePrefersReducedMotion from '../hooks/usePrefersReducedMotion';

/**
 * AI Robot Companion — a small, layered SVG robot that lives in the corner of the portfolio.
 *
 *   • entrance + welcome speech bubble with a typewriter effect (once per visit)
 *   • section guide: an IntersectionObserver shows one short message per section (never spammed)
 *   • eye + head tracking of the pointer, idle breathing, random blinking, scroll lean
 *   • click: cinematic disassembly → glowing inner mechanics → spring reassembly
 *
 * It is deliberately decorative ("looks aware") and never claims real intelligence.
 * Touch devices get the same guide without pointer tracking; reduced-motion users get a
 * static robot with the bubbles intact.
 */
const SECTIONS = ['home', 'showreel', 'reels', 'motion', 'work', 'about', 'services', 'contact'];

export default function RobotCompanion({ ready = true }) {
  const { t, lang } = useUi();
  const reduced = usePrefersReducedMotion();

  const rootRef = useRef(null);
  const stageRef = useRef(null);
  const svgRef = useRef(null);
  const headRef = useRef(null);
  const pupilLRef = useRef(null);
  const pupilRRef = useRef(null);
  const armLRef = useRef(null);
  const armRRef = useRef(null);
  const foreLRef = useRef(null);
  const foreRRef = useRef(null);
  const torsoRef = useRef(null);
  const hipsRef = useRef(null);
  const legLRef = useRef(null);
  const legRRef = useRef(null);
  const innerRef = useRef(null);
  const jetsRef = useRef(null);
  const flameLRef = useRef(null);
  const flameRRef = useRef(null);
  const jetGlowRef = useRef(null);
  const particlesLayerRef = useRef(null);
  // Set for one click after a real drag so the existing click-to-disassemble does not fire.
  const suppressClickRef = useRef(false);
  // True while the visitor is actively dragging the robot (jetpack thrust is on).
  const draggingRef = useRef(false);

  const [activeSection, setActiveSection] = useState('home');
  const [bubble, setBubble] = useState(null); // { kind: 'welcome' | 'section', section? }
  const [typed, setTyped] = useState('');
  const [typing, setTyping] = useState(false);
  const [exploded, setExploded] = useState(false);

  const tRef = useRef(t);
  tRef.current = t;
  const bubbleRef = useRef(bubble);
  bubbleRef.current = bubble;
  const seenRef = useRef(new Set());
  const welcomeShownRef = useRef(false);
  const showWelcomeRef = useRef(false);
  const busyRef = useRef(false);
  const timelineRef = useRef(null);
  const timersRef = useRef({ type: 0, hide: 0, welcome: 0 });

  const clearTimers = () => {
    window.clearInterval(timersRef.current.type);
    window.clearTimeout(timersRef.current.hide);
    window.clearTimeout(timersRef.current.welcome);
    timersRef.current.type = 0;
    timersRef.current.hide = 0;
    timersRef.current.welcome = 0;
  };

  /* ----------------------------- entrance + welcome ----------------------------- */
  useLayoutEffect(() => {
    if (!ready || showWelcomeRef.current) return undefined;
    showWelcomeRef.current = true;
    const stage = stageRef.current;

    if (stage) {
      if (reduced) {
        gsap.set(stage, { clearProps: 'all' });
      } else {
        gsap.fromTo(
          stage,
          { y: 64, scale: 0.55, opacity: 0, rotate: 8 },
          { y: 0, scale: 1, opacity: 1, rotate: 0, duration: 1.05, ease: 'back.out(1.5)', clearProps: 'transform,opacity' },
        );
      }
    }

    timersRef.current.welcome = window.setTimeout(() => {
      welcomeShownRef.current = true;
      if (!bubbleRef.current) setBubble({ kind: 'welcome' });
    }, reduced ? 250 : 1050);

    // If the effect is torn down before the greeting fired (e.g. React StrictMode's
    // mount → unmount → mount in development), re-arm it on the next run instead of
    // leaving showWelcomeRef stuck at true with no pending timer.
    return () => {
      if (!welcomeShownRef.current) {
        window.clearTimeout(timersRef.current.welcome);
        timersRef.current.welcome = 0;
        showWelcomeRef.current = false;
      }
    };
  }, [ready, reduced]);

  /* -------------------------------- typewriter -------------------------------- */
  useEffect(() => {
    window.clearInterval(timersRef.current.type);
    window.clearTimeout(timersRef.current.hide);

    if (!bubble) {
      setTyped('');
      setTyping(false);
      return undefined;
    }

    const translate = tRef.current;
    const full =
      bubble.kind === 'welcome' ? translate('robot.welcome') : translate(`robot.sec.${bubble.section || 'home'}`);

    const scheduleHide = () => {
      window.clearTimeout(timersRef.current.hide);
      timersRef.current.hide = window.setTimeout(
        () => setBubble((current) => (current === bubble ? null : current)),
        bubble.kind === 'welcome' ? 9500 : 8500,
      );
    };

    if (reduced) {
      setTyped(full);
      setTyping(false);
      scheduleHide();
      return () => window.clearTimeout(timersRef.current.hide);
    }

    setTyped('');
    setTyping(true);
    let index = 0;
    const step = Math.max(20, Math.min(42, 2300 / Math.max(1, full.length)));
    timersRef.current.type = window.setInterval(() => {
      index += 1;
      setTyped(full.slice(0, index));
      if (index >= full.length) {
        window.clearInterval(timersRef.current.type);
        timersRef.current.type = 0;
        setTyping(false);
        scheduleHide();
      }
    }, step);

    return () => {
      window.clearInterval(timersRef.current.type);
      window.clearTimeout(timersRef.current.hide);
    };
  }, [bubble, lang, reduced]);

  useEffect(() => () => clearTimers(), []);

  /* ------------------------------- active section ------------------------------ */
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const visible = new Map();
    const elements = SECTIONS.map((id) => document.getElementById(id)).filter(Boolean);
    if (!elements.length) return undefined;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) visible.set(entry.target.id, entry.intersectionRatio || 1);
          else visible.delete(entry.target.id);
        });
        // Pick whichever observed section sits closest to the middle of the viewport.
        let best = null;
        let bestDistance = Infinity;
        visible.forEach((_ratio, id) => {
          const el = document.getElementById(id);
          if (!el) return;
          const rect = el.getBoundingClientRect();
          const distance = Math.abs(rect.top + rect.height / 2 - window.innerHeight / 2);
          if (distance < bestDistance) {
            bestDistance = distance;
            best = id;
          }
        });
        if (best) setActiveSection((current) => (current === best ? current : best));
      },
      { rootMargin: '-32% 0px -32% 0px', threshold: [0, 0.05, 0.25, 0.6] },
    );
    elements.forEach((el) => observer.observe(el));

    const initial = () => {
      const fromHash = window.location.hash.replace('#', '');
      if (SECTIONS.includes(fromHash)) setActiveSection(fromHash);
    };
    initial();
    window.addEventListener('hashchange', initial);
    return () => {
      observer.disconnect();
      window.removeEventListener('hashchange', initial);
    };
  }, []);

  // When the visitor moves to a section that has not been explained yet, retire the previous
  // section's bubble so the new guide can appear right away (the welcome bubble is never cut short).
  useEffect(() => {
    if (!ready) return;
    setBubble((current) => {
      if (!current || current.kind !== 'section') return current;
      if (current.section === activeSection) return current;
      if (seenRef.current.has(activeSection)) return current;
      return null;
    });
  }, [activeSection, ready]);

  // Show a section message once per section per visit, after the welcome bubble has finished.
  useEffect(() => {
    if (!ready || !welcomeShownRef.current || bubble) return;
    if (!SECTIONS.includes(activeSection)) return;
    if (seenRef.current.has(activeSection)) return;
    seenRef.current.add(activeSection);
    setBubble({ kind: 'section', section: activeSection });
  }, [activeSection, bubble, ready]);

  /* ------------------------------ eye + head tracking --------------------------- */
  useEffect(() => {
    const root = rootRef.current;
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (!root || !fine || reduced) return undefined;

    const head = headRef.current;
    const pupilL = pupilLRef.current;
    const pupilR = pupilRRef.current;
    if (!head || !pupilL || !pupilR) return undefined;

    const opts = { duration: 0.38, ease: 'power3.out' };
    const headX = gsap.quickTo(head, 'x', opts);
    const headRot = gsap.quickTo(head, 'rotation', opts);
    const headY = gsap.quickTo(head, 'y', { duration: 0.45, ease: 'power3.out' });
    const pLx = gsap.quickTo(pupilL, 'x', { duration: 0.25, ease: 'power3.out' });
    const pLy = gsap.quickTo(pupilL, 'y', { duration: 0.25, ease: 'power3.out' });
    const pRx = gsap.quickTo(pupilR, 'x', { duration: 0.25, ease: 'power3.out' });
    const pRy = gsap.quickTo(pupilR, 'y', { duration: 0.25, ease: 'power3.out' });

    let center = { x: 0, y: 0 };
    const measure = () => {
      const rect = root.getBoundingClientRect();
      // Eyes sit near the top of the robot stage.
      center = { x: rect.left + rect.width / 2, y: rect.bottom - 102 };
    };
    measure();

    const apply = (clientX, clientY) => {
      if (busyRef.current || draggingRef.current) return;
      const dx = clientX - center.x;
      const dy = clientY - center.y;
      const dist = Math.hypot(dx, dy);
      const nx = Math.max(-1, Math.min(1, dx / 320));
      const ny = Math.max(-1, Math.min(1, dy / 300));
      const near = dist < 170 ? 1 : 0;
      const eyeX = (near ? nx * 1.15 : nx) * 3.4;
      const eyeY = (near ? ny * 1.15 : ny) * 2.4;
      pLx(eyeX);
      pLy(eyeY);
      pRx(eyeX);
      pRy(eyeY);
      headX(nx * 2.4);
      headY(ny * 1.4);
      headRot(nx * 6);
    };

    let raf = 0;
    let pointer = { x: 0, y: 0 };
    const onMove = (event) => {
      pointer = { x: event.clientX, y: event.clientY };
      if (!raf) {
        raf = window.requestAnimationFrame(() => {
          raf = 0;
          apply(pointer.x, pointer.y);
        });
      }
    };
    const onResize = () => measure();
    const onScroll = () => measure();
    const onEnterRobot = () => {
      // Pointer is on the robot: look straight out at the visitor.
      if (busyRef.current || draggingRef.current) return;
      pLx(0);
      pLy(0);
      pRx(0);
      pRy(0);
      headX(0);
      headY(0);
      headRot(-4);
    };
    const onLeaveRobot = (event) => apply(event.clientX, event.clientY);

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, { passive: true });
    const stage = stageRef.current;
    stage?.addEventListener('pointerenter', onEnterRobot);
    stage?.addEventListener('pointerleave', onLeaveRobot);
    const remeasure = window.setInterval(measure, 900);

    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onScroll);
      stage?.removeEventListener('pointerenter', onEnterRobot);
      stage?.removeEventListener('pointerleave', onLeaveRobot);
      window.clearInterval(remeasure);
      gsap.killTweensOf([head, pupilL, pupilR]);
    };
  }, [reduced]);

  /* --------------------------------- blinking --------------------------------- */
  useEffect(() => {
    if (reduced) return undefined;
    let blinkTimer = 0;
    let lidTimer = 0;
    let alive = true;
    const schedule = () => {
      blinkTimer = window.setTimeout(
        () => {
          if (!alive) return;
          const root = rootRef.current;
          root?.classList.add('is-blinking');
          lidTimer = window.setTimeout(() => {
            root?.classList.remove('is-blinking');
            schedule();
          }, 170);
        },
        2300 + Math.random() * 3200,
      );
    };
    schedule();
    return () => {
      alive = false;
      window.clearTimeout(blinkTimer);
      window.clearTimeout(lidTimer);
      rootRef.current?.classList.remove('is-blinking');
    };
  }, [reduced]);

  /* ------------------------- smooth scroll lean/hop ---------------------------- */
  useEffect(() => {
    const svg = svgRef.current;
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (!svg || reduced || !fine) return undefined;
    const yTo = gsap.quickTo(svg, 'y', { duration: 0.55, ease: 'power3.out' });
    const rotTo = gsap.quickTo(svg, 'rotation', { duration: 0.7, ease: 'power3.out' });
    let last = window.scrollY;
    let raf = 0;
    const update = () => {
      raf = 0;
      const delta = window.scrollY - last;
      last = window.scrollY;
      const clamped = Math.max(-26, Math.min(26, delta));
      if (!busyRef.current && !draggingRef.current) {
        yTo(clamped * 0.22);
        rotTo(clamped * 0.1);
      }
    };
    const onScroll = () => {
      if (!raf) raf = window.requestAnimationFrame(update);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      gsap.killTweensOf(svg);
    };
  }, [reduced]);

  /* --------------------------- drag anywhere + jetpack -------------------------- */
  // The robot can be grabbed with mouse / touch / pen and flown to any spot inside the
  // viewport. Pointer events (not mouse/touch pairs) cover every input at once:
  //   • movement is eased toward the pointer (smooth acceleration + deceleration)
  //   • the body tilts toward the travel direction, the twin back jets fire up
  //   • particles are emitted at a throttled rate and removed when their CSS animation ends
  //   • releasing spools the engines down and gently settles without leaving the screen
  // Everything visual is transform/opacity only and pauses when the tab is hidden.
  useEffect(() => {
    const root = rootRef.current;
    const stage = stageRef.current;
    const particles = particlesLayerRef.current;
    if (!root || !stage) return undefined;

    const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
    const st = {
      dragging: false,
      moved: false,
      pointerId: null,
      startX: 0,
      startY: 0,
      originX: 0,
      originY: 0,
      targetX: 0,
      targetY: 0,
      x: 0,
      y: 0,
      tilt: 0,
      power: 0,
      raf: 0,
      lastParticle: 0,
      baseLeft: 0,
      baseTop: 0,
      w: 0,
      h: 0,
    };

    const viewportBounds = () => {
      const margin = 6;
      const minX = margin - st.baseLeft;
      const maxX = window.innerWidth - st.w - margin - st.baseLeft;
      const minY = margin - st.baseTop;
      const maxY = window.innerHeight - st.h - margin - st.baseTop;
      return {
        minX: minX > maxX ? (minX + maxX) / 2 : minX,
        maxX: minX > maxX ? (minX + maxX) / 2 : maxX,
        minY: minY > maxY ? (minY + maxY) / 2 : minY,
        maxY: minY > maxY ? (minY + maxY) / 2 : maxY,
      };
    };

    const measure = () => {
      const rect = stage.getBoundingClientRect();
      st.w = rect.width;
      st.h = rect.height;
      st.baseLeft = rect.left - st.x;
      st.baseTop = rect.top - st.y;
    };

    const spawnParticle = () => {
      if (!particles || reduced || particles.childElementCount >= 26) return;
      const smoke = Math.random() < 0.28;
      const dot = document.createElement('i');
      dot.className = `robot__particle${smoke ? ' robot__particle--smoke' : ''}`;
      const leftJet = Math.random() < 0.5;
      dot.style.left = `${(leftJet ? 27 : 73) + (Math.random() - 0.5) * 9}%`;
      dot.style.top = `${58 + Math.random() * 8}%`;
      const size = smoke ? 5 + Math.random() * 6 : 2 + Math.random() * 3.4;
      dot.style.setProperty('--psize', `${size.toFixed(1)}px`);
      dot.style.setProperty('--pdx', `${((Math.random() - 0.5) * 46).toFixed(1)}px`);
      dot.style.setProperty('--pdy', `${(26 + Math.random() * (smoke ? 64 : 44)).toFixed(1)}px`);
      dot.style.setProperty('--pdur', `${(smoke ? 620 : 360) + Math.random() * 300}ms`);
      dot.addEventListener('animationend', () => dot.remove(), { once: true });
      particles.appendChild(dot);
    };

    const stopEngineFx = () => {
      root.style.setProperty('--jet', '0');
      root.classList.remove('is-flying');
      root.classList.remove('is-dragging');
      root.style.zIndex = '';
    };

    let lastTick = 0;
    const tick = (now = performance.now()) => {
      st.raf = 0;
      // Time-based smoothing (seconds) so acceleration, leaning and engine spool-down feel the
      // same on 60 Hz, 120 Hz and throttled displays.
      const dt = lastTick ? Math.min(0.06, Math.max(0.001, (now - lastTick) / 1000)) : 1 / 60;
      lastTick = now;
      const dx = st.targetX - st.x;
      const dy = st.targetY - st.y;
      const ease = reduced ? 1 : 1 - Math.exp(-dt / 0.085);
      st.x += dx * ease;
      st.y += dy * ease;
      if (Math.abs(dx) < 0.04) st.x = st.targetX;
      if (Math.abs(dy) < 0.04) st.y = st.targetY;
      root.style.transform = `translate3d(${st.x.toFixed(2)}px, ${st.y.toFixed(2)}px, 0)`;

      // Direction-aware lean: tilts toward the side it is flying to.
      const wantTilt = reduced ? 0 : clamp(dx * 0.52, -18, 18);
      st.tilt += (wantTilt - st.tilt) * (reduced ? 1 : 1 - Math.exp(-dt / 0.11));

      // Engine thrust: full while held, spools down over ~1s after release.
      const wantPower = reduced ? 0 : st.dragging ? 1 : 0;
      const tau = wantPower > st.power ? 0.1 : 0.24;
      st.power += (wantPower - st.power) * (1 - Math.exp(-dt / tau));
      if (wantPower === 0 && st.power < 0.01) st.power = 0;

      const flying = st.power > 0.08;
      if (flying !== root.classList.contains('is-flying')) root.classList.toggle('is-flying', flying);
      if (st.tilt !== 0 || flying) stage.style.rotate = `${st.tilt.toFixed(2)}deg`;
      if (flying || st.power > 0) root.style.setProperty('--jet', st.power.toFixed(3));

      if (!reduced && st.power > 0.3 && particles) {
        const now = performance.now();
        const interval = 74 - st.power * 34;
        if (now - st.lastParticle > interval) {
          st.lastParticle = now;
          spawnParticle();
          if (st.power > 0.75 && Math.random() < 0.45) spawnParticle();
        }
      }

      // Keep the speech bubble inside the viewport: flip it below the robot near the top edge.
      if (bubbleRef.current) {
        const rect = stage.getBoundingClientRect();
        const below = rect.top < 196;
        const current = root.dataset.bubblePos === 'below';
        if (below !== current) root.dataset.bubblePos = below ? 'below' : 'above';
      }

      const settled =
        !st.dragging &&
        st.x === st.targetX &&
        st.y === st.targetY &&
        st.power === 0 &&
        Math.abs(st.tilt) < 0.03;
      if (settled) {
        lastTick = 0;
        stage.style.rotate = '';
        root.style.setProperty('--jet', '0');
        root.classList.remove('is-flying');
        return;
      }
      st.raf = window.requestAnimationFrame(tick);
    };

    const wake = () => {
      if (!st.raf) st.raf = window.requestAnimationFrame(tick);
    };

    const onPointerDown = (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (busyRef.current || st.dragging) return;
      measure();
      st.pointerId = event.pointerId;
      st.startX = event.clientX;
      st.startY = event.clientY;
      st.originX = st.targetX = st.x;
      st.originY = st.targetY = st.y;
      st.moved = false;
      try {
        stage.setPointerCapture(event.pointerId);
      } catch {
        /* older browsers: dragging still works inside the stage */
      }
    };

    const beginDrag = () => {
      st.dragging = true;
      st.moved = true;
      draggingRef.current = true;
      busyRef.current = true;
      root.classList.add('is-dragging');
      root.style.zIndex = '90';
      wake();
    };

    const onPointerMove = (event) => {
      if (st.pointerId === null || event.pointerId !== st.pointerId) return;
      const rawX = event.clientX - st.startX;
      const rawY = event.clientY - st.startY;
      if (!st.dragging) {
        if (Math.hypot(rawX, rawY) < 6) return;
        beginDrag();
      }
      const bounds = viewportBounds();
      st.targetX = clamp(st.originX + rawX, bounds.minX, bounds.maxX);
      st.targetY = clamp(st.originY + rawY, bounds.minY, bounds.maxY);
      wake();
    };

    const endDrag = (event) => {
      if (st.pointerId === null) return;
      if (event && event.pointerId !== st.pointerId) return;
      const wasDrag = st.dragging;
      st.pointerId = null;
      st.dragging = false;
      draggingRef.current = false;
      busyRef.current = false;
      root.classList.remove('is-dragging');
      try {
        stage.releasePointerCapture(event?.pointerId);
      } catch {
        /* ignore */
      }
      if (wasDrag) {
        // Swallow the click that follows a drag so the disassembly animation does not fire.
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 90);
        wake();
      } else {
        stage.style.rotate = '';
      }
    };

    const onResize = () => {
      if (st.pointerId !== null) return;
      measure();
      const bounds = viewportBounds();
      st.targetX = clamp(st.targetX, bounds.minX, bounds.maxX);
      st.targetY = clamp(st.targetY, bounds.minY, bounds.maxY);
      wake();
    };

    const onVisibility = () => {
      if (document.hidden && st.pointerId !== null) endDrag(null);
    };

    stage.addEventListener('pointerdown', onPointerDown);
    stage.addEventListener('pointermove', onPointerMove);
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);
    stage.addEventListener('lostpointercapture', endDrag);
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      stage.removeEventListener('pointerdown', onPointerDown);
      stage.removeEventListener('pointermove', onPointerMove);
      stage.removeEventListener('pointerup', endDrag);
      stage.removeEventListener('pointercancel', endDrag);
      stage.removeEventListener('lostpointercapture', endDrag);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
      if (st.raf) window.cancelAnimationFrame(st.raf);
      draggingRef.current = false;
      stopEngineFx();
    };
  }, [reduced]);

  /* --------------------------------- disassembly -------------------------------- */
  const handleRobotClick = useCallback(() => {
    // A drag just ended: swallow the trailing click and keep the robot where it landed.
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    if (busyRef.current) return;
    const stage = stageRef.current;
    const svg = svgRef.current;
    if (!stage || !svg) return;

    // Touch / reduced motion: no cinematic explosion — just a soft acknowledgement bounce
    // and make sure the current guide bubble is available.
    if (reduced) {
      gsap.fromTo(stage, { scale: 0.93 }, { scale: 1, duration: 0.3, ease: 'back.out(2)' });
      if (!bubbleRef.current) {
        seenRef.current.add(activeSection);
        setBubble({ kind: 'section', section: activeSection });
      }
      return;
    }

    const head = headRef.current;
    const armL = armLRef.current;
    const armR = armRRef.current;
    const foreL = foreLRef.current;
    const foreR = foreRRef.current;
    const torso = torsoRef.current;
    const hips = hipsRef.current;
    const legL = legLRef.current;
    const legR = legRRef.current;
    const inner = innerRef.current;
    const parts = [head, armL, armR, foreL, foreR, torso, hips, legL, legR, inner].filter(Boolean);
    gsap.killTweensOf(parts);
    gsap.set(parts, { transformOrigin: '50% 50%' });

    busyRef.current = true;
    setExploded(true);

    const tl = gsap.timeline({
      defaults: { overwrite: 'auto' },
      onComplete: () => {
        busyRef.current = false;
        setExploded(false);
        timelineRef.current = null;
      },
    });
    timelineRef.current = tl;

    // 1) Freeze for a beat — the robot "notices" the click.
    tl.to(armL, { rotation: -4, duration: 0.1 }, 0)
      .to(armR, { rotation: 4, duration: 0.1 }, 0)
      // 2) Parts float apart with springy easing (head, arms, forearms, torso, hips, legs).
      .to(head, { y: -46, rotation: -5, duration: 0.8, ease: 'back.out(1.7)' }, 0.12)
      .to(armL, { x: -38, y: -14, rotation: -26, duration: 0.75, ease: 'back.out(1.7)' }, 0.17)
      .to(armR, { x: 38, y: -14, rotation: 26, duration: 0.75, ease: 'back.out(1.7)' }, 0.17)
      .to(foreL, { x: -15, y: -16, rotation: -22, duration: 0.65, ease: 'back.out(1.8)' }, 0.25)
      .to(foreR, { x: 15, y: -16, rotation: 22, duration: 0.65, ease: 'back.out(1.8)' }, 0.25)
      .to(torso, { y: -5, scale: 1.025, duration: 0.55, ease: 'power2.out' }, 0.22)
      .to(hips, { y: 15, duration: 0.55, ease: 'back.out(1.6)' }, 0.32)
      .to(legL, { x: -15, y: 24, rotation: -6, duration: 0.65, ease: 'back.out(1.6)' }, 0.32)
      .to(legR, { x: 15, y: 24, rotation: 6, duration: 0.65, ease: 'back.out(1.6)' }, 0.32)
      // 3) Blue inner mechanics glow while the shell is open.
      .fromTo(inner, { opacity: 0, scale: 0.9 }, { opacity: 1, scale: 1, duration: 0.45, ease: 'power2.out' }, 0.38)
      // Hold the exploded, glowing state long enough to read before rebuilding.
      .to({}, { duration: 1.05 })
      // 4) Spring everything back together.
      .addLabel('rebuild')
      .to(inner, { opacity: 0, duration: 0.3 }, 'rebuild+=0.2')
      .to(
        [head, armL, armR, foreL, foreR, torso, hips, legL, legR],
        { x: 0, y: 0, rotation: 0, scale: 1, duration: 1, ease: 'elastic.out(1, 0.55)', stagger: 0.035 },
        'rebuild',
      );

    // Hide the bubble while exploded so the robot stays the focus.
    setBubble(null);
  }, [activeSection, reduced]);

  useEffect(
    () => () => {
      if (timelineRef.current) timelineRef.current.kill();
      if (svgRef.current) gsap.killTweensOf(svgRef.current.querySelectorAll('[data-part]'));
    },
    [],
  );

  const replayGuide = useCallback(() => {
    clearTimers();
    seenRef.current.add(activeSection);
    setBubble({ kind: 'section', section: activeSection });
  }, [activeSection]);

  const closeBubble = useCallback(() => {
    clearTimers();
    setBubble(null);
  }, []);

  const bubbleKey = bubble?.kind === 'welcome' ? 'robot.welcome' : `robot.sec.${bubble?.section || activeSection}`;
  const bubbleVisible = Boolean(bubble);

  return (
    <aside
      className={`robot ${ready ? 'is-ready' : ''} ${bubbleVisible ? 'has-bubble' : ''} ${exploded ? 'is-exploded' : ''}`}
      ref={rootRef}
      data-testid="robot"
      data-section={activeSection}
      data-bubble={bubble ? bubble.kind : 'none'}
    >
      <div
        className={`robot__bubble ${bubbleVisible ? 'is-open' : ''}`}
        role="status"
        aria-live="polite"
        aria-label={t('robot.guideAria')}
        aria-hidden={!bubbleVisible}
      >
        <div className="robot__bubble-head">
          <span className="robot__bubble-tag">
            <i aria-hidden="true" />
            OY Guide
          </span>
          <button
            type="button"
            className="robot__bubble-close"
            onClick={closeBubble}
            aria-label={t('robot.close')}
            tabIndex={bubbleVisible ? 0 : -1}
            data-testid="robot-bubble-close"
          >
            <X size={13} />
          </button>
        </div>
        <p className="robot__bubble-text" data-testid="robot-bubble-text" data-key={bubbleKey}>
          {bubbleVisible ? typed : ''}
          {bubbleVisible && typing && <span className="robot__caret" aria-hidden="true" />}
        </p>
        <div className="robot__bubble-foot">
          <button
            type="button"
            className="robot__bubble-replay"
            onClick={replayGuide}
            aria-label={t('robot.replay')}
            tabIndex={bubbleVisible ? 0 : -1}
            data-testid="robot-bubble-replay"
          >
            <RotateCcw size={11} aria-hidden="true" /> {t('robot.replay')}
          </button>
        </div>
      </div>

      <button
        type="button"
        ref={stageRef}
        className="robot__stage"
        onClick={handleRobotClick}
        aria-label={t('robot.aria')}
        title={t('robot.aria')}
        data-cursor="hover"
        data-testid="robot-body"
      >
        <span className="robot__aura" aria-hidden="true" />
        <span className="robot__jet-glow" aria-hidden="true" />
        <span className="robot__particles" ref={particlesLayerRef} aria-hidden="true" />
        <svg
          ref={svgRef}
          className="robot__svg"
          viewBox="0 0 200 264"
          role="img"
          aria-hidden="true"
          focusable="false"
        >
          <defs>
            <linearGradient id="rbChrome" x1="0.1" y1="0" x2="0.9" y2="1">
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="0.28" stopColor="#e3edf6" />
              <stop offset="0.55" stopColor="#9fb3c8" />
              <stop offset="0.74" stopColor="#d5e2ee" />
              <stop offset="1" stopColor="#6f839b" />
            </linearGradient>
            <linearGradient id="rbSilver" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#dbe6f1" />
              <stop offset="0.5" stopColor="#93a7bd" />
              <stop offset="1" stopColor="#4f6379" />
            </linearGradient>
            <linearGradient id="rbPlate" x1="0.2" y1="0" x2="0.8" y2="1">
              <stop offset="0" stopColor="#f6fafd" />
              <stop offset="0.4" stopColor="#c8d6e4" />
              <stop offset="0.72" stopColor="#8ba0b8" />
              <stop offset="1" stopColor="#5d7289" />
            </linearGradient>
            <linearGradient id="rbDark" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#1d3049" />
              <stop offset="0.55" stopColor="#0c1727" />
              <stop offset="1" stopColor="#03070e" />
            </linearGradient>
            <linearGradient id="rbVisor" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#122033" />
              <stop offset="1" stopColor="#04090f" />
            </linearGradient>
            <radialGradient id="rbEye" cx="50%" cy="42%" r="62%">
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="0.3" stopColor="#b8f3ff" />
              <stop offset="0.68" stopColor="#39abff" />
              <stop offset="1" stopColor="#0a3fa6" />
            </radialGradient>
            <radialGradient id="rbCore" cx="50%" cy="45%" r="60%">
              <stop offset="0" stopColor="#f0fdff" />
              <stop offset="0.45" stopColor="#56c8ff" />
              <stop offset="1" stopColor="#0b3a9c" />
            </radialGradient>
            <radialGradient id="rbHalo" cx="50%" cy="50%" r="50%">
              <stop offset="0" stopColor="#6fd6ff" stopOpacity="0.5" />
              <stop offset="1" stopColor="#6fd6ff" stopOpacity="0" />
            </radialGradient>
            <linearGradient id="rbFlame" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="0.18" stopColor="#b8f3ff" />
              <stop offset="0.48" stopColor="#3fb2ff" stopOpacity="0.9" />
              <stop offset="0.8" stopColor="#1a6bff" stopOpacity="0.45" />
              <stop offset="1" stopColor="#0b3a9c" stopOpacity="0" />
            </linearGradient>
            <filter id="rbGlow" x="-90%" y="-90%" width="280%" height="280%">
              <feGaussianBlur stdDeviation="2.2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <clipPath id="rbEyeClipL">
              <circle cx="88.5" cy="64" r="7.9" />
            </clipPath>
            <clipPath id="rbEyeClipR">
              <circle cx="111.5" cy="64" r="7.9" />
            </clipPath>
          </defs>

          {/* soft ground shadow */}
          <ellipse className="robot__shadow" cx="100" cy="257" rx="46" ry="6.5" />

          {/* energy aura behind the shell */}
          <circle className="robot__halo" cx="100" cy="130" r="98" fill="url(#rbHalo)" />

          {/* twin jetpack engines tucked behind the back — flames scale with the --jet thrust var */}
          <g ref={jetsRef} className="robot__jets" aria-hidden="true">
            <g className="robot__jet robot__jet--left" transform="rotate(-13 64 146)">
              <rect x="53" y="126" width="22" height="29" rx="9" fill="url(#rbDark)" stroke="#7fb8ff" strokeOpacity="0.55" strokeWidth="1" />
              <path d="M57 131 Q58.5 128 62 128" stroke="#e8f1f8" strokeWidth="1.6" strokeLinecap="round" opacity="0.6" fill="none" />
              <circle cx="64" cy="138" r="3.6" fill="url(#rbCore)" filter="url(#rbGlow)" />
              <rect x="56.5" y="151" width="15" height="7.5" rx="2.8" fill="url(#rbSilver)" stroke="#dbe6f1" strokeWidth="0.7" />
              <rect x="58.5" y="157.5" width="11" height="3" rx="1.5" fill="#04090f" />
              <g className="robot__flame">
                <path className="robot__flame-body" d="M56 160 Q57 188 64 213 Q71 188 72 160 Q64 166 56 160 Z" fill="url(#rbFlame)" />
                <path className="robot__flame-core" d="M60.2 161 Q60.8 181 64 198 Q67.2 181 67.8 161 Q64 164 60.2 161 Z" fill="#f2fdff" opacity="0.9" />
              </g>
            </g>
            <g className="robot__jet robot__jet--right" transform="rotate(13 136 146)">
              <rect x="125" y="126" width="22" height="29" rx="9" fill="url(#rbDark)" stroke="#7fb8ff" strokeOpacity="0.55" strokeWidth="1" />
              <path d="M143 131 Q141.5 128 138 128" stroke="#e8f1f8" strokeWidth="1.6" strokeLinecap="round" opacity="0.6" fill="none" />
              <circle cx="136" cy="138" r="3.6" fill="url(#rbCore)" filter="url(#rbGlow)" />
              <rect x="128.5" y="151" width="15" height="7.5" rx="2.8" fill="url(#rbSilver)" stroke="#dbe6f1" strokeWidth="0.7" />
              <rect x="130.5" y="157.5" width="11" height="3" rx="1.5" fill="#04090f" />
              <g className="robot__flame">
                <path className="robot__flame-body" d="M128 160 Q129 188 136 213 Q143 188 144 160 Q136 166 128 160 Z" fill="url(#rbFlame)" />
                <path className="robot__flame-core" d="M132.2 161 Q132.8 181 136 198 Q139.2 181 139.8 161 Q136 164 132.2 161 Z" fill="#f2fdff" opacity="0.9" />
              </g>
            </g>
          </g>

          {/* legs — chrome thigh, dark knee joint with silver cap, shin guard, boot */}
          <g ref={legLRef} data-part="legL" className="robot__part">
            <circle cx="83" cy="184" r="6.6" fill="url(#rbDark)" stroke="#8aa0b8" strokeWidth="0.8" />
            <path d="M74 184 Q72 196 75 208 L91 208 Q93 196 91 184 Z" fill="url(#rbChrome)" stroke="#dbe6f1" strokeWidth="0.8" />
            <path d="M78 188 L77 204" stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" opacity="0.55" />
            <path d="M88 188 L89 204" stroke="#41546a" strokeWidth="1.4" strokeLinecap="round" opacity="0.6" />
            <circle cx="83" cy="211" r="6.8" fill="url(#rbDark)" stroke="#7fb8ff" strokeOpacity="0.4" strokeWidth="0.9" />
            <rect x="76.5" y="206" width="13" height="9.5" rx="3.8" fill="url(#rbSilver)" stroke="#e2ecf5" strokeWidth="0.7" />
            <circle cx="83" cy="211" r="1.4" fill="#8fe3ff" />
            <path d="M76.5 216.5 L89.5 216.5 L88 238 L78 238 Z" fill="url(#rbChrome)" stroke="#dbe6f1" strokeWidth="0.8" />
            <path d="M83 219 L83 235" stroke="#ffffff" strokeWidth="1.4" strokeLinecap="round" opacity="0.5" />
            <path d="M79 224 L80.5 230" stroke="#7fdcff" strokeWidth="1.3" strokeLinecap="round" opacity="0.8" />
            <rect x="79" y="236" width="8" height="5.5" rx="2" fill="url(#rbDark)" />
            <path d="M72 247 Q72 240.5 80 240.5 L88 240.5 Q92 241.5 93 247 L93 250 Q84 252 72 250 Z" fill="url(#rbSilver)" stroke="#dbe6f1" strokeWidth="0.8" />
            <rect x="71" y="248.6" width="23" height="3.2" rx="1.6" fill="#050a12" />
            <circle cx="88" cy="243.5" r="1.2" fill="#8fe6ff" opacity="0.9" />
          </g>
          <g ref={legRRef} data-part="legR" className="robot__part">
            <circle cx="117" cy="184" r="6.6" fill="url(#rbDark)" stroke="#8aa0b8" strokeWidth="0.8" />
            <path d="M126 184 Q128 196 125 208 L109 208 Q107 196 109 184 Z" fill="url(#rbChrome)" stroke="#dbe6f1" strokeWidth="0.8" />
            <path d="M122 188 L123 204" stroke="#ffffff" strokeWidth="1.6" strokeLinecap="round" opacity="0.55" />
            <path d="M112 188 L111 204" stroke="#41546a" strokeWidth="1.4" strokeLinecap="round" opacity="0.6" />
            <circle cx="117" cy="211" r="6.8" fill="url(#rbDark)" stroke="#7fb8ff" strokeOpacity="0.4" strokeWidth="0.9" />
            <rect x="110.5" y="206" width="13" height="9.5" rx="3.8" fill="url(#rbSilver)" stroke="#e2ecf5" strokeWidth="0.7" />
            <circle cx="117" cy="211" r="1.4" fill="#8fe3ff" />
            <path d="M123.5 216.5 L110.5 216.5 L112 238 L122 238 Z" fill="url(#rbChrome)" stroke="#dbe6f1" strokeWidth="0.8" />
            <path d="M117 219 L117 235" stroke="#ffffff" strokeWidth="1.4" strokeLinecap="round" opacity="0.5" />
            <path d="M121 224 L119.5 230" stroke="#7fdcff" strokeWidth="1.3" strokeLinecap="round" opacity="0.8" />
            <rect x="113" y="236" width="8" height="5.5" rx="2" fill="url(#rbDark)" />
            <path d="M128 247 Q128 240.5 120 240.5 L112 240.5 Q108 241.5 107 247 L107 250 Q116 252 128 250 Z" fill="url(#rbSilver)" stroke="#dbe6f1" strokeWidth="0.8" />
            <rect x="106" y="248.6" width="23" height="3.2" rx="1.6" fill="#050a12" />
            <circle cx="112" cy="243.5" r="1.2" fill="#8fe6ff" opacity="0.9" />
          </g>

          {/* pelvis — silver armour plates with a dark belt and centre plate */}
          <g ref={hipsRef} data-part="hips" className="robot__part">
            <path d="M80 170 L120 170 L121 182 Q113 190 108 190 L92 190 Q87 190 79 182 Z" fill="url(#rbSilver)" stroke="#d6e2ee" strokeWidth="0.8" />
            <rect x="82" y="165.5" width="36" height="8" rx="4" fill="url(#rbDark)" stroke="#7fb8ff" strokeOpacity="0.35" strokeWidth="0.8" />
            <rect x="94" y="166" width="12" height="7" rx="2.2" fill="url(#rbSilver)" />
            <circle cx="100" cy="169.5" r="1.5" fill="#8fe6ff" />
            <path d="M96 177 L104 177 L103 190 L97 190 Z" fill="url(#rbDark)" />
            <circle cx="100" cy="183.5" r="1.5" fill="#8fe6ff" opacity="0.9" />
          </g>

          {/* torso — sculpted silver chest plate, dark centre panel, cyan core + side slashes */}
          <g ref={torsoRef} data-part="torso" className="robot__part">
            <path d="M84 90 L116 90 L120 102 L80 102 Z" fill="url(#rbDark)" />
            <rect x="86" y="152" width="28" height="18" rx="6" fill="url(#rbDark)" />
            <path d="M88 158 H112 M88 163 H112" stroke="#8ea4bb" strokeWidth="1" opacity="0.5" strokeLinecap="round" />
            <path d="M78 100 Q100 92 122 100 L129 116 Q131 136 122 152 L114 164 Q100 170 86 164 L78 152 Q69 136 71 116 Z" fill="url(#rbPlate)" stroke="#dbe6f1" strokeWidth="1" />
            <path d="M78 104 Q85 99 95 99 L92 114 Q83 114 75 117 Z" fill="#ffffff" opacity="0.55" />
            <path d="M122 104 Q115 99 105 99 L108 114 Q117 114 125 117 Z" fill="#ffffff" opacity="0.45" />
            <path d="M92 106 L108 106 Q111 106 111 109 L112 138 Q112 144 107 144 L93 144 Q88 144 88 138 L89 109 Q89 106 92 106 Z" fill="url(#rbVisor)" stroke="#6fb9ff" strokeOpacity="0.45" strokeWidth="1" />
            <rect className="robot__core-glow" x="89" y="116" width="22" height="12" rx="6" fill="#4fb8ff" opacity="0.4" filter="url(#rbGlow)" />
            {/* recessed chest slot with a horizontal cyan light (like the reference robot) */}
            <rect x="91.5" y="115.5" width="17" height="11" rx="3.2" fill="#04090f" stroke="#5aa9ff" strokeOpacity="0.6" strokeWidth="0.9" />
            <rect className="robot__core" x="94" y="119.8" width="12" height="3.4" rx="1.7" fill="url(#rbCore)" />
            <rect x="96.8" y="120.9" width="3.6" height="1.2" rx="0.6" fill="#ffffff" opacity="0.8" />
            <path d="M93 131.5 H107 M95 135.5 H105" stroke="#5fa9e8" strokeWidth="1.1" strokeLinecap="round" opacity="0.65" />
            <path d="M77 135 Q81 131 84 128" stroke="#66dcff" strokeWidth="2.2" strokeLinecap="round" fill="none" />
            <path d="M123 135 Q119 131 116 128" stroke="#66dcff" strokeWidth="2.2" strokeLinecap="round" fill="none" />
            <path d="M80 142 Q83 140 85 138" stroke="#66dcff" strokeWidth="1.2" strokeLinecap="round" fill="none" opacity="0.7" />
            <path d="M120 142 Q117 140 115 138" stroke="#66dcff" strokeWidth="1.2" strokeLinecap="round" fill="none" opacity="0.7" />
            <circle cx="84" cy="108" r="1.3" fill="#8fe6ff" />
            <circle cx="116" cy="108" r="1.3" fill="#8fe6ff" />
            <path d="M85 156 Q100 161 115 156" stroke="#9fb3c9" strokeWidth="1.3" strokeLinecap="round" opacity="0.6" fill="none" />
          </g>

          {/* arms — rounded shoulder pauldrons, dark joints, chrome upper-arm plates */}
          <g ref={armLRef} data-part="armL" className="robot__part">
            <path d="M52 99 Q62 91 74 97 Q78 105 74 115 Q66 120 58 116 Q50 108 52 99 Z" fill="url(#rbChrome)" stroke="#e3edf6" strokeWidth="0.9" />
            <path d="M55 101 Q62 96 70 99" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" opacity="0.7" fill="none" />
            <path d="M54 114 L66 118 L60 147 L48 143 Z" fill="url(#rbDark)" />
            <path d="M54 113 Q51 128 47.5 142 L53.5 144.5 Q57.5 130 60 116 Z" fill="url(#rbChrome)" stroke="#dbe6f1" strokeWidth="0.6" />
            <circle cx="62" cy="111" r="5.4" fill="url(#rbDark)" stroke="#8fd3ff" strokeOpacity="0.5" strokeWidth="1" />
            <circle cx="62" cy="111" r="1.6" fill="#8fe6ff" opacity="0.85" />
          </g>
          <g ref={armRRef} data-part="armR" className="robot__part">
            <path d="M148 99 Q138 91 126 97 Q122 105 126 115 Q134 120 142 116 Q150 108 148 99 Z" fill="url(#rbChrome)" stroke="#e3edf6" strokeWidth="0.9" />
            <path d="M145 101 Q138 96 130 99" stroke="#ffffff" strokeWidth="2" strokeLinecap="round" opacity="0.7" fill="none" />
            <path d="M146 114 L134 118 L140 147 L152 143 Z" fill="url(#rbDark)" />
            <path d="M146 113 Q149 128 152.5 142 L146.5 144.5 Q142.5 130 140 116 Z" fill="url(#rbChrome)" stroke="#dbe6f1" strokeWidth="0.6" />
            <circle cx="138" cy="111" r="5.4" fill="url(#rbDark)" stroke="#8fd3ff" strokeOpacity="0.5" strokeWidth="1" />
            <circle cx="138" cy="111" r="1.6" fill="#8fe6ff" opacity="0.85" />
          </g>

          {/* forearms + articulated hands (silver fingers, cyan fingertips) */}
          <g ref={foreLRef} data-part="foreL" className="robot__part">
            <circle cx="48" cy="146" r="6.2" fill="url(#rbDark)" stroke="#7fb8ff" strokeOpacity="0.45" strokeWidth="0.9" />
            <path d="M41 148 L55 151.5 L49 178 L37 175.5 Z" fill="url(#rbChrome)" stroke="#dbe6f1" strokeWidth="0.8" />
            <path d="M43.5 152 L40 174" stroke="#ffffff" strokeWidth="1.4" strokeLinecap="round" opacity="0.55" />
            <path d="M50.5 155 L47 172" stroke="#42566c" strokeWidth="1.2" strokeLinecap="round" opacity="0.6" />
            <circle cx="42.5" cy="177" r="4.2" fill="url(#rbDark)" stroke="#8aa0b8" strokeWidth="0.7" />
            <rect x="36.5" y="178" width="12.5" height="9.5" rx="3" fill="url(#rbDark)" stroke="#8aa0b8" strokeWidth="0.6" />
            <rect x="37.2" y="186.5" width="2.4" height="9.2" rx="1.2" fill="url(#rbSilver)" />
            <rect x="40.1" y="186.5" width="2.4" height="10.6" rx="1.2" fill="url(#rbSilver)" />
            <rect x="43" y="186.5" width="2.4" height="10.2" rx="1.2" fill="url(#rbSilver)" />
            <rect x="45.9" y="186.5" width="2.4" height="8.4" rx="1.2" fill="url(#rbSilver)" />
            <rect x="33.4" y="181" width="3" height="7.2" rx="1.5" fill="url(#rbSilver)" transform="rotate(-20 34.9 184.6)" />
            <circle cx="44.2" cy="195.2" r="1.1" fill="#8fe6ff" />
            <circle cx="47.1" cy="193.6" r="1.1" fill="#8fe6ff" />
          </g>
          <g ref={foreRRef} data-part="foreR" className="robot__part">
            <circle cx="152" cy="146" r="6.2" fill="url(#rbDark)" stroke="#7fb8ff" strokeOpacity="0.45" strokeWidth="0.9" />
            <path d="M159 148 L145 151.5 L151 178 L163 175.5 Z" fill="url(#rbChrome)" stroke="#dbe6f1" strokeWidth="0.8" />
            <path d="M156.5 152 L160 174" stroke="#ffffff" strokeWidth="1.4" strokeLinecap="round" opacity="0.55" />
            <path d="M149.5 155 L153 172" stroke="#42566c" strokeWidth="1.2" strokeLinecap="round" opacity="0.6" />
            <circle cx="157.5" cy="177" r="4.2" fill="url(#rbDark)" stroke="#8aa0b8" strokeWidth="0.7" />
            <rect x="151" y="178" width="12.5" height="9.5" rx="3" fill="url(#rbDark)" stroke="#8aa0b8" strokeWidth="0.6" />
            <rect x="152.2" y="186.5" width="2.4" height="8.4" rx="1.2" fill="url(#rbSilver)" />
            <rect x="155.1" y="186.5" width="2.4" height="10.2" rx="1.2" fill="url(#rbSilver)" />
            <rect x="158" y="186.5" width="2.4" height="10.6" rx="1.2" fill="url(#rbSilver)" />
            <rect x="160.9" y="186.5" width="2.4" height="9.2" rx="1.2" fill="url(#rbSilver)" />
            <rect x="163.6" y="181" width="3" height="7.2" rx="1.5" fill="url(#rbSilver)" transform="rotate(20 165.1 184.6)" />
            <circle cx="155.8" cy="195.2" r="1.1" fill="#8fe6ff" />
            <circle cx="158.7" cy="193.6" r="1.1" fill="#8fe6ff" />
          </g>

          {/* head — silver helmet, twin ball-tipped antennae, ear discs, dark face plate, big cyan eyes */}
          <g ref={headRef} data-part="head" className="robot__part">
            <path d="M79 56 L72.5 20" stroke="url(#rbSilver)" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <path d="M121 56 L127.5 20" stroke="url(#rbSilver)" strokeWidth="2.4" strokeLinecap="round" fill="none" />
            <circle cx="79" cy="56" r="2.6" fill="url(#rbDark)" stroke="#8aa0b8" strokeWidth="0.6" />
            <circle cx="121" cy="56" r="2.6" fill="url(#rbDark)" stroke="#8aa0b8" strokeWidth="0.6" />
            <circle className="robot__antenna" cx="72.3" cy="17.5" r="4" fill="url(#rbChrome)" stroke="#e8f1f8" strokeWidth="0.8" />
            <circle className="robot__antenna" cx="127.7" cy="17.5" r="4" fill="url(#rbChrome)" stroke="#e8f1f8" strokeWidth="0.8" />
            <circle cx="71.2" cy="16.3" r="1.2" fill="#9fe8ff" />
            <circle cx="126.6" cy="16.3" r="1.2" fill="#9fe8ff" />

            {/* neck */}
            <rect x="92" y="83" width="16" height="14" rx="5" fill="url(#rbDark)" />
            <path d="M93 88.5 H107 M93.5 93 H106.5" stroke="#8ea4bb" strokeWidth="0.9" opacity="0.55" strokeLinecap="round" />

            {/* ear discs */}
            <circle cx="73" cy="65" r="8.6" fill="url(#rbSilver)" stroke="#e8f1f8" strokeWidth="0.9" />
            <circle cx="73" cy="65" r="4.6" fill="url(#rbDark)" stroke="#6fd6ff" strokeOpacity="0.6" strokeWidth="0.9" />
            <circle cx="73" cy="65" r="1.5" fill="#8fe6ff" />
            <circle cx="127" cy="65" r="8.6" fill="url(#rbSilver)" stroke="#e8f1f8" strokeWidth="0.9" />
            <circle cx="127" cy="65" r="4.6" fill="url(#rbDark)" stroke="#6fd6ff" strokeOpacity="0.6" strokeWidth="0.9" />
            <circle cx="127" cy="65" r="1.5" fill="#8fe6ff" />

            {/* helmet dome */}
            <path d="M100 35.5 C116 35.5 127 46 128 61 C129 75 124.5 85 115 89.5 L85 89.5 C75.5 85 71 75 72 61 C73 46 84 35.5 100 35.5 Z" fill="url(#rbChrome)" stroke="#e8f1f8" strokeWidth="1" />
            <path d="M81 51 Q88 41.5 100 40" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" opacity="0.75" fill="none" />

            {/* dark face plate */}
            <path d="M83 53 Q86 48 100 48 Q114 48 117 53 Q121 60 120.5 71 Q120 81 115 86.5 Q109 89.5 100 89.5 Q91 89.5 85 86.5 Q80 81 79.5 71 Q79 60 83 53 Z" fill="url(#rbPlate)" stroke="#aebfd2" strokeOpacity="0.9" strokeWidth="0.9" />
            <path d="M84 56 Q88 50.5 100 50.5 Q112 50.5 116 56" stroke="#ffffff" strokeWidth="1.3" strokeLinecap="round" opacity="0.6" fill="none" />

            {/* forehead module with cyan light */}
            <rect x="91" y="39.5" width="18" height="6" rx="3" fill="url(#rbDark)" stroke="#6fc4ff" strokeOpacity="0.6" strokeWidth="0.8" />
            <rect x="95" y="41.4" width="10" height="2.2" rx="1.1" fill="#8fe6ff" filter="url(#rbGlow)" />

            {/* left eye */}
            <g className="robot__eye">
              <circle cx="88.5" cy="64" r="10" fill="#0a1526" stroke="#93a9c0" strokeWidth="0.9" />
              <circle cx="88.5" cy="64" r="7.9" fill="#030a14" />
              <circle cx="88.5" cy="64" r="6.4" fill="none" stroke="#35b6ff" strokeWidth="1.1" opacity="0.85" filter="url(#rbGlow)" />
              <g clipPath="url(#rbEyeClipL)">
                <g ref={pupilLRef} data-part="pupilL">
                  <circle cx="88.5" cy="64" r="5.4" fill="url(#rbEye)" filter="url(#rbGlow)" />
                  <circle cx="88.5" cy="64" r="2.1" fill="#ffffff" opacity="0.92" />
                </g>
              </g>
              <circle className="robot__eyelid" cx="88.5" cy="64" r="8" fill="#0a1728" />
            </g>
            {/* right eye */}
            <g className="robot__eye">
              <circle cx="111.5" cy="64" r="10" fill="#0a1526" stroke="#93a9c0" strokeWidth="0.9" />
              <circle cx="111.5" cy="64" r="7.9" fill="#030a14" />
              <circle cx="111.5" cy="64" r="6.4" fill="none" stroke="#35b6ff" strokeWidth="1.1" opacity="0.85" filter="url(#rbGlow)" />
              <g clipPath="url(#rbEyeClipR)">
                <g ref={pupilRRef} data-part="pupilR">
                  <circle cx="111.5" cy="64" r="5.4" fill="url(#rbEye)" filter="url(#rbGlow)" />
                  <circle cx="111.5" cy="64" r="2.1" fill="#ffffff" opacity="0.92" />
                </g>
              </g>
              <circle className="robot__eyelid" cx="111.5" cy="64" r="8" fill="#0a1728" />
            </g>

            {/* mouth slit + cheek lights + dark jaw shadow + chin guard */}
            <rect x="95.5" y="77.5" width="9" height="2.2" rx="1.1" fill="#08111d" stroke="#8fa4bb" strokeOpacity="0.5" strokeWidth="0.5" />
            <circle cx="91.5" cy="83" r="0.9" fill="#3a4d63" opacity="0.7" />
            <circle cx="108.5" cy="83" r="0.9" fill="#3a4d63" opacity="0.7" />
            <path d="M88 85.5 Q100 91 112 85.5 L110 89.5 L90 89.5 Z" fill="url(#rbDark)" opacity="0.92" />
            <path d="M92 89 L108 89 L105.5 92.5 L94.5 92.5 Z" fill="url(#rbSilver)" stroke="#dbe6f1" strokeWidth="0.6" />
          </g>

          {/* inner mechanics — revealed only while disassembled */}
          <g ref={innerRef} className="robot__inner" opacity="0">
            <line x1="100" y1="92" x2="100" y2="192" stroke="#69d2ff" strokeWidth="1.6" strokeDasharray="4 5" strokeLinecap="round" />
            <circle cx="100" cy="126" r="27" fill="none" stroke="#59c8ff" strokeWidth="1" strokeDasharray="3 6" opacity="0.85" />
            <circle cx="100" cy="126" r="17" fill="none" stroke="#59c8ff" strokeWidth="0.9" opacity="0.7" />
            <circle cx="100" cy="126" r="34" fill="none" stroke="#59c8ff" strokeWidth="0.6" opacity="0.35" />
            <path d="M100 99 L73 126 L100 153 L127 126 Z" stroke="#69d2ff" strokeWidth="1.1" fill="none" strokeLinecap="round" opacity="0.85" />
            <path d="M100 109 L117 126 L100 143 L83 126 Z" stroke="#69d2ff" strokeWidth="0.9" fill="none" strokeLinecap="round" opacity="0.7" />
            <path d="M62 111 L100 126 L138 111" stroke="#69d2ff" strokeWidth="1" fill="none" strokeLinecap="round" opacity="0.75" />
            <path d="M100 168 L83 184 M100 168 L117 184" stroke="#69d2ff" strokeWidth="1.2" fill="none" strokeLinecap="round" opacity="0.8" />
            <path d="M100 168 L83 211 M100 168 L117 211" stroke="#69d2ff" strokeWidth="0.8" fill="none" strokeLinecap="round" opacity="0.45" />
            <circle cx="100" cy="126" r="6" fill="url(#rbCore)" filter="url(#rbGlow)" />
            <circle cx="62" cy="111" r="2.6" fill="#bdefff" />
            <circle cx="138" cy="111" r="2.6" fill="#bdefff" />
            <circle cx="48" cy="146" r="2" fill="#7fd8ff" />
            <circle cx="152" cy="146" r="2" fill="#7fd8ff" />
            <circle cx="83" cy="184" r="2.2" fill="#bdefff" />
            <circle cx="117" cy="184" r="2.2" fill="#bdefff" />
            <circle cx="83" cy="211" r="1.8" fill="#7fd8ff" />
            <circle cx="117" cy="211" r="1.8" fill="#7fd8ff" />
            <circle cx="100" cy="92" r="3" fill="#e8fbff" filter="url(#rbGlow)" />
            <circle cx="100" cy="192" r="2.6" fill="#8fe3ff" filter="url(#rbGlow)" />
          </g>
        </svg>
      </button>

      <button
        type="button"
        className={`robot__replay ${bubbleVisible ? 'is-hidden' : ''}`}
        onClick={replayGuide}
        aria-label={t('robot.replay')}
        title={t('robot.replay')}
        data-cursor="hover"
        data-testid="robot-replay"
        tabIndex={bubbleVisible ? -1 : 0}
      >
        <MessageCircle size={14} aria-hidden="true" />
      </button>
    </aside>
  );
}
