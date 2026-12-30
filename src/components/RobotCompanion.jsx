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

    return undefined;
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
      if (busyRef.current) return;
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
      if (busyRef.current) return;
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
      if (!busyRef.current) {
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

  /* --------------------------------- disassembly -------------------------------- */
  const handleRobotClick = useCallback(() => {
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
        <svg
          ref={svgRef}
          className="robot__svg"
          viewBox="0 0 200 264"
          role="img"
          aria-hidden="true"
          focusable="false"
        >
          <defs>
            <linearGradient id="rbShell" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="0.5" stopColor="#e6edf5" />
              <stop offset="1" stopColor="#a9b8ca" />
            </linearGradient>
            <linearGradient id="rbSilver" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#d3deea" />
              <stop offset="0.55" stopColor="#9aaabd" />
              <stop offset="1" stopColor="#63738a" />
            </linearGradient>
            <linearGradient id="rbDark" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#12233c" />
              <stop offset="1" stopColor="#040912" />
            </linearGradient>
            <linearGradient id="rbVisor" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#0d2038" />
              <stop offset="1" stopColor="#03070f" />
            </linearGradient>
            <radialGradient id="rbEye" cx="50%" cy="45%" r="60%">
              <stop offset="0" stopColor="#ffffff" />
              <stop offset="0.35" stopColor="#9fe8ff" />
              <stop offset="0.75" stopColor="#3a9bff" />
              <stop offset="1" stopColor="#0b3c9c" />
            </radialGradient>
            <radialGradient id="rbCore" cx="50%" cy="45%" r="60%">
              <stop offset="0" stopColor="#e8fbff" />
              <stop offset="0.45" stopColor="#4fc0ff" />
              <stop offset="1" stopColor="#0b3a9c" />
            </radialGradient>
            <radialGradient id="rbHalo" cx="50%" cy="50%" r="50%">
              <stop offset="0" stopColor="#6fd6ff" stopOpacity="0.55" />
              <stop offset="1" stopColor="#6fd6ff" stopOpacity="0" />
            </radialGradient>
            <filter id="rbGlow" x="-80%" y="-80%" width="260%" height="260%">
              <feGaussianBlur stdDeviation="2.2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* soft ground shadow */}
          <ellipse className="robot__shadow" cx="100" cy="253" rx="52" ry="8" />

          {/* energy aura behind the shell */}
          <circle className="robot__halo" cx="100" cy="132" r="96" fill="url(#rbHalo)" />

          {/* legs */}
          <g ref={legLRef} data-part="legL" className="robot__part">
            <rect x="75" y="176" width="18" height="31" rx="8" fill="url(#rbSilver)" />
            <circle cx="84" cy="206" r="6.4" fill="url(#rbDark)" stroke="#7fb8ff" strokeOpacity="0.45" strokeWidth="1" />
            <circle cx="84" cy="206" r="2" fill="#8fe3ff" opacity="0.8" />
            <rect x="76" y="207" width="16" height="29" rx="7" fill="url(#rbShell)" />
            <rect x="68" y="231" width="34" height="14" rx="6.5" fill="url(#rbShell)" stroke="#b9c8da" strokeWidth="0.8" />
            <rect x="72" y="241" width="26" height="2.4" rx="1.2" fill="#132339" opacity="0.45" />
          </g>
          <g ref={legRRef} data-part="legR" className="robot__part">
            <rect x="107" y="176" width="18" height="31" rx="8" fill="url(#rbSilver)" />
            <circle cx="116" cy="206" r="6.4" fill="url(#rbDark)" stroke="#7fb8ff" strokeOpacity="0.45" strokeWidth="1" />
            <circle cx="116" cy="206" r="2" fill="#8fe3ff" opacity="0.8" />
            <rect x="108" y="207" width="16" height="29" rx="7" fill="url(#rbShell)" />
            <rect x="98" y="231" width="34" height="14" rx="6.5" fill="url(#rbShell)" stroke="#b9c8da" strokeWidth="0.8" />
            <rect x="102" y="241" width="26" height="2.4" rx="1.2" fill="#132339" opacity="0.45" />
          </g>

          {/* hips */}
          <g ref={hipsRef} data-part="hips" className="robot__part">
            <rect x="78" y="163" width="44" height="18" rx="9" fill="url(#rbSilver)" />
            <rect x="94" y="167" width="12" height="10" rx="4" fill="url(#rbDark)" />
            <circle cx="100" cy="172" r="2.2" fill="#7fd8ff" opacity="0.9" />
          </g>

          {/* arms (upper) */}
          <g ref={armLRef} data-part="armL" className="robot__part">
            <circle cx="68" cy="103" r="11.5" fill="url(#rbSilver)" />
            <circle cx="68" cy="103" r="5" fill="url(#rbDark)" stroke="#8fd3ff" strokeOpacity="0.5" strokeWidth="1" />
            <rect x="57" y="104" width="19" height="37" rx="9" fill="url(#rbShell)" stroke="#b8c7d8" strokeWidth="0.8" />
            <rect x="60" y="112" width="4" height="18" rx="2" fill="#ffffff" opacity="0.45" />
          </g>
          <g ref={armRRef} data-part="armR" className="robot__part">
            <circle cx="132" cy="103" r="11.5" fill="url(#rbSilver)" />
            <circle cx="132" cy="103" r="5" fill="url(#rbDark)" stroke="#8fd3ff" strokeOpacity="0.5" strokeWidth="1" />
            <rect x="124" y="104" width="19" height="37" rx="9" fill="url(#rbShell)" stroke="#b8c7d8" strokeWidth="0.8" />
            <rect x="136" y="112" width="4" height="18" rx="2" fill="#ffffff" opacity="0.45" />
          </g>
          <g ref={foreLRef} data-part="foreL" className="robot__part">
            <rect x="59" y="133" width="15" height="31" rx="7.5" fill="url(#rbSilver)" />
            <circle cx="66.5" cy="168" r="9" fill="url(#rbShell)" stroke="#b8c7d8" strokeWidth="0.8" />
            <rect x="62" y="141" width="3" height="14" rx="1.5" fill="#e9f7ff" opacity="0.55" />
          </g>
          <g ref={foreRRef} data-part="foreR" className="robot__part">
            <rect x="126" y="133" width="15" height="31" rx="7.5" fill="url(#rbSilver)" />
            <circle cx="133.5" cy="168" r="9" fill="url(#rbShell)" stroke="#b8c7d8" strokeWidth="0.8" />
            <rect x="135" y="141" width="3" height="14" rx="1.5" fill="#e9f7ff" opacity="0.55" />
          </g>

          {/* torso */}
          <g ref={torsoRef} data-part="torso" className="robot__part">
            <rect x="94" y="83" width="12" height="13" rx="4" fill="url(#rbDark)" />
            <path
              d="M80 93 Q100 86 120 93 L128 112 Q130 148 119 165 Q100 172 81 165 Q70 148 72 112 Z"
              fill="url(#rbShell)"
              stroke="#c2d0df"
              strokeWidth="0.9"
            />
            <path d="M79 95 Q90 91 96 90 L88 100 L77 103 Z" fill="#ffffff" opacity="0.55" />
            <rect x="83" y="105" width="34" height="36" rx="13" fill="url(#rbDark)" stroke="#7fb8ff" strokeOpacity="0.35" strokeWidth="1" />
            <circle className="robot__core-glow" cx="100" cy="123" r="16" fill="#4fb8ff" opacity="0.28" filter="url(#rbGlow)" />
            <circle className="robot__core" cx="100" cy="123" r="10.5" fill="url(#rbCore)" stroke="#aee9ff" strokeWidth="1" />
            <circle cx="100" cy="123" r="4" fill="#ffffff" opacity="0.7" />
            <path d="M86 153 H114" stroke="#9fb3c9" strokeWidth="1.6" strokeLinecap="round" opacity="0.6" />
            <circle cx="79" cy="113" r="1.5" fill="#7fd8ff" />
            <circle cx="121" cy="113" r="1.5" fill="#7fd8ff" />
          </g>

          {/* head */}
          <g ref={headRef} data-part="head" className="robot__part">
            <line x1="100" y1="47" x2="100" y2="35" stroke="#9fb3c9" strokeWidth="2.4" strokeLinecap="round" />
            <circle className="robot__antenna" cx="100" cy="31" r="5" fill="url(#rbEye)" filter="url(#rbGlow)" />
            <rect x="51" y="55" width="11" height="25" rx="5.5" fill="url(#rbSilver)" />
            <rect x="138" y="55" width="11" height="25" rx="5.5" fill="url(#rbSilver)" />
            <rect x="56" y="40" width="88" height="68" rx="31" fill="url(#rbShell)" stroke="#c8d5e4" strokeWidth="1" />
            <path d="M66 52 Q84 42 108 43" stroke="#ffffff" strokeWidth="4" strokeLinecap="round" opacity="0.65" fill="none" />
            <rect x="67" y="51" width="66" height="37" rx="18.5" fill="url(#rbVisor)" stroke="#7db7ff" strokeOpacity="0.4" strokeWidth="1.2" />
            <path d="M76 57 Q90 53 106 54" stroke="#bfe9ff" strokeOpacity="0.35" strokeWidth="2" strokeLinecap="round" fill="none" />

            {/* left eye */}
            <g className="robot__eye">
              <ellipse cx="87" cy="68.5" rx="9.6" ry="8.6" fill="#061424" stroke="#5fb4ff" strokeOpacity="0.55" strokeWidth="0.9" />
              <g ref={pupilLRef} data-part="pupilL">
                <circle cx="87" cy="68.5" r="4.6" fill="url(#rbEye)" filter="url(#rbGlow)" />
                <circle cx="85.4" cy="66.8" r="1.3" fill="#ffffff" />
              </g>
              <rect className="robot__eyelid" x="77" y="60" width="20" height="17" rx="8.5" fill="#061424" />
            </g>
            {/* right eye */}
            <g className="robot__eye">
              <ellipse cx="113" cy="68.5" rx="9.6" ry="8.6" fill="#061424" stroke="#5fb4ff" strokeOpacity="0.55" strokeWidth="0.9" />
              <g ref={pupilRRef} data-part="pupilR">
                <circle cx="113" cy="68.5" r="4.6" fill="url(#rbEye)" filter="url(#rbGlow)" />
                <circle cx="111.4" cy="66.8" r="1.3" fill="#ffffff" />
              </g>
              <rect className="robot__eyelid" x="103" y="60" width="20" height="17" rx="8.5" fill="#061424" />
            </g>

            {/* smile line + cheek lights */}
            <path d="M92 80 Q100 84.5 108 80" stroke="#8fd8ff" strokeWidth="1.6" strokeLinecap="round" fill="none" opacity="0.85" />
            <circle cx="66" cy="77" r="1.6" fill="#7fd8ff" opacity="0.8" />
            <circle cx="134" cy="77" r="1.6" fill="#7fd8ff" opacity="0.8" />
          </g>

          {/* inner mechanics — revealed only while disassembled */}
          <g ref={innerRef} className="robot__inner" opacity="0">
            <line x1="100" y1="88" x2="100" y2="178" stroke="#69d2ff" strokeWidth="1.6" strokeDasharray="4 5" strokeLinecap="round" />
            <circle cx="100" cy="147" r="22" fill="none" stroke="#59c8ff" strokeWidth="1" strokeDasharray="3 6" opacity="0.85" />
            <circle cx="100" cy="118" r="31" fill="none" stroke="#59c8ff" strokeWidth="0.8" opacity="0.55" />
            <path d="M100 100 L84 112 L84 128" stroke="#69d2ff" strokeWidth="1.3" fill="none" strokeLinecap="round" />
            <path d="M100 100 L116 112 L116 128" stroke="#69d2ff" strokeWidth="1.3" fill="none" strokeLinecap="round" />
            <path d="M100 168 L86 176 L86 192" stroke="#69d2ff" strokeWidth="1.3" fill="none" strokeLinecap="round" />
            <path d="M100 168 L114 176 L114 192" stroke="#69d2ff" strokeWidth="1.3" fill="none" strokeLinecap="round" />
            <circle cx="84" cy="112" r="2.4" fill="#bdefff" />
            <circle cx="116" cy="112" r="2.4" fill="#bdefff" />
            <circle cx="84" cy="128" r="2" fill="#7fd8ff" />
            <circle cx="116" cy="128" r="2" fill="#7fd8ff" />
            <circle cx="100" cy="100" r="3.2" fill="#e8fbff" filter="url(#rbGlow)" />
            <circle cx="100" cy="147" r="6" fill="url(#rbCore)" filter="url(#rbGlow)" />
            <circle cx="100" cy="192" r="2.6" fill="#8fe3ff" filter="url(#rbGlow)" />
            <circle cx="68" cy="103" r="2.2" fill="#bdefff" />
            <circle cx="132" cy="103" r="2.2" fill="#bdefff" />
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
