import { useEffect, useRef, useState } from 'react';
import { gsap } from '../lib/gsap';
import WaterRipple from './WaterRipple';

const TEXT_SELECTOR = 'p, h1, h2, h3, h4, h5, h6, blockquote, .serif, .section-copy, .vcard__desc, .about__text';
const MAGNET_SELECTOR = '.nav__link, .footer__nav a, .work__filter, .contact__social, .reels__arrow, .modal__ctrl, .footer__top';

/**
 * Desktop-only custom cursor:
 *   small dot + smooth-follow ring (GSAP quickTo), contextual modes
 *   (text / button / link / drag / play / view), magnetic pull on interactive elements,
 *   click scale + ripple burst, and a water-ripple canvas trail behind the pointer.
 * Touch devices and prefers-reduced-motion users keep the native cursor.
 */
export default function CustomCursor() {
  const dotRef = useRef(null);
  const ringRef = useRef(null);
  const clickRef = useRef(null);
  const rippleRef = useRef(null);
  const [enabled, setEnabled] = useState(false);
  const [visible, setVisible] = useState(false);
  const [mode, setMode] = useState('default');
  const [label, setLabel] = useState('');

  useEffect(() => {
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!finePointer || reduced) return undefined;

    const dot = dotRef.current;
    const ring = ringRef.current;
    const click = clickRef.current;
    if (!dot || !ring) return undefined;

    setEnabled(true);
    document.documentElement.classList.add('has-custom-cursor');

    gsap.set([dot, ring, ...(click ? [click] : [])], {
      xPercent: -50,
      yPercent: -50,
      x: window.innerWidth / 2,
      y: window.innerHeight / 2,
    });

    const dotX = gsap.quickTo(dot, 'x', { duration: 0.1, ease: 'power3.out' });
    const dotY = gsap.quickTo(dot, 'y', { duration: 0.1, ease: 'power3.out' });
    const ringX = gsap.quickTo(ring, 'x', { duration: 0.48, ease: 'power3.out' });
    const ringY = gsap.quickTo(ring, 'y', { duration: 0.48, ease: 'power3.out' });

    let magnetEl = null;
    let magnetRect = null;

    const releaseMagnet = () => {
      if (magnetEl) gsap.to(magnetEl, { x: 0, y: 0, duration: 0.45, ease: 'power3.out', overwrite: 'auto' });
      magnetEl = null;
      magnetRect = null;
    };

    const onMove = (event) => {
      const x = event.clientX;
      const y = event.clientY;
      setVisible(true);
      dotX(x);
      dotY(y);

      if (magnetEl && magnetRect) {
        const dx = x - (magnetRect.left + magnetRect.width / 2);
        const dy = y - (magnetRect.top + magnetRect.height / 2);
        gsap.to(magnetEl, {
          x: Math.max(-10, Math.min(10, dx * 0.16)),
          y: Math.max(-7, Math.min(7, dy * 0.16)),
          duration: 0.45,
          ease: 'power3.out',
          overwrite: 'auto',
        });
      }
      ringX(x);
      ringY(y);
      rippleRef.current?.spawn(x, y);
    };

    const classify = (target) => {
      const play = target.closest('[data-cursor="play"], [data-cursor="view"]');
      if (play) {
        const requested = play.getAttribute('data-cursor');
        const custom = play.getAttribute('data-cursor-label');
        return { nextMode: requested === 'view' ? 'view' : 'play', nextLabel: custom || (requested === 'view' ? 'View' : 'Play') };
      }
      if (target.closest('[data-cursor="drag"], [draggable="true"]')) return { nextMode: 'drag', nextLabel: '' };
      if (target.closest('a[href]')) return { nextMode: 'link', nextLabel: '' };
      if (target.closest('button, [role="button"], input, select, textarea, label, [data-cursor="hover"]')) {
        return { nextMode: 'button', nextLabel: '' };
      }
      if (target.closest(TEXT_SELECTOR)) return { nextMode: 'text', nextLabel: '' };
      return { nextMode: 'default', nextLabel: '' };
    };

    const onOver = (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      const { nextMode, nextLabel } = classify(target);
      setMode(nextMode);
      setLabel(nextLabel);

      const nextMagnet = target.closest(MAGNET_SELECTOR);
      if (nextMagnet !== magnetEl) {
        releaseMagnet();
        if (nextMagnet) {
          magnetEl = nextMagnet;
          magnetRect = nextMagnet.getBoundingClientRect();
        }
      }
    };

    const onLeave = () => setVisible(false);
    const onEnter = () => setVisible(true);

    const onDown = (event) => {
      ring.classList.add('is-down');
      dot.classList.add('is-down');
      rippleRef.current?.burst(event.clientX, event.clientY);
      if (click) {
        gsap.killTweensOf(click);
        gsap.fromTo(
          click,
          { x: event.clientX, y: event.clientY, scale: 0.35, opacity: 0.85 },
          { scale: 2.8, opacity: 0, duration: 0.55, ease: 'power2.out', overwrite: true },
        );
      }
    };
    const onUp = () => {
      ring.classList.remove('is-down');
      dot.classList.remove('is-down');
    };
    const onBlur = () => {
      setVisible(false);
      releaseMagnet();
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerover', onOver, { passive: true });
    document.addEventListener('pointerdown', onDown, { passive: true });
    document.addEventListener('pointerup', onUp, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    document.documentElement.addEventListener('pointerenter', onEnter);
    window.addEventListener('blur', onBlur);

    return () => {
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerover', onOver);
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('pointerup', onUp);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      document.documentElement.removeEventListener('pointerenter', onEnter);
      window.removeEventListener('blur', onBlur);
      releaseMagnet();
      document.documentElement.classList.remove('has-custom-cursor');
      gsap.killTweensOf([dot, ring, ...(click ? [click] : [])]);
    };
  }, []);

  // The cursor markup must exist on first render so the effect can attach refs to it;
  // it stays `display:none` (via CSS) until the effect confirms a fine pointer + no reduced motion.
  return (
    <>
      {enabled && <WaterRipple ref={rippleRef} />}
      <div
        className={`cursor cursor--${mode} ${enabled ? 'is-enabled' : ''} ${visible ? 'is-visible' : ''}`}
        aria-hidden="true"
        data-testid="custom-cursor"
        data-mode={mode}
      >
        <span ref={ringRef} className="cursor__ring">
          <span className="cursor__label">{label}</span>
        </span>
        <span ref={dotRef} className="cursor__dot" />
        <span ref={clickRef} className="cursor__click" />
      </div>
    </>
  );
}
