import { useEffect, useRef, useState } from 'react';
import { gsap } from '../lib/gsap';

/**
 * Desktop-only custom cursor: a small dot + trailing ring that reacts to
 * links, buttons and video cards (PLAY / VIEW labels).
 */
export default function CustomCursor() {
  const dotRef = useRef(null);
  const ringRef = useRef(null);
  const labelRef = useRef(null);
  const [enabled, setEnabled] = useState(false);
  const [visible, setVisible] = useState(false);
  const [mode, setMode] = useState('default');
  const [label, setLabel] = useState('');

  useEffect(() => {
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (!finePointer) return undefined;
    setEnabled(true);
    document.documentElement.classList.add('has-custom-cursor');

    const dot = dotRef.current;
    const ring = ringRef.current;
    if (!dot || !ring) return undefined;

    gsap.set([dot, ring], { xPercent: -50, yPercent: -50, x: window.innerWidth / 2, y: window.innerHeight / 2 });

    const dotX = gsap.quickTo(dot, 'x', { duration: 0.12, ease: 'power3.out' });
    const dotY = gsap.quickTo(dot, 'y', { duration: 0.12, ease: 'power3.out' });
    const ringX = gsap.quickTo(ring, 'x', { duration: 0.5, ease: 'power3.out' });
    const ringY = gsap.quickTo(ring, 'y', { duration: 0.5, ease: 'power3.out' });

    const onMove = (event) => {
      setVisible(true);
      dotX(event.clientX);
      dotY(event.clientY);
      ringX(event.clientX);
      ringY(event.clientY);
    };

    const onOver = (event) => {
      const target = event.target instanceof Element ? event.target.closest('[data-cursor], a, button') : null;
      if (!target) {
        setMode('default');
        setLabel('');
        return;
      }
      const requested = target.getAttribute('data-cursor');
      if (requested === 'play' || requested === 'view') {
        setMode(requested);
        setLabel(target.getAttribute('data-cursor-label') || (requested === 'play' ? 'Play' : 'View'));
      } else {
        setMode('hover');
        setLabel('');
      }
    };

    const onLeave = () => setVisible(false);
    const onEnter = () => setVisible(true);
    const onDown = () => ring.classList.add('is-down');
    const onUp = () => ring.classList.remove('is-down');

    window.addEventListener('pointermove', onMove, { passive: true });
    document.addEventListener('pointerover', onOver, { passive: true });
    document.documentElement.addEventListener('pointerleave', onLeave);
    document.documentElement.addEventListener('pointerenter', onEnter);
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('pointerup', onUp);

    return () => {
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerover', onOver);
      document.documentElement.removeEventListener('pointerleave', onLeave);
      document.documentElement.removeEventListener('pointerenter', onEnter);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      document.documentElement.classList.remove('has-custom-cursor');
      gsap.killTweensOf([dot, ring]);
    };
  }, []);

  if (!enabled) return null;

  return (
    <div className={`cursor cursor--${mode} ${visible ? 'is-visible' : ''}`} aria-hidden="true">
      <span ref={ringRef} className="cursor__ring">
        <span ref={labelRef} className="cursor__label">
          {label}
        </span>
      </span>
      <span ref={dotRef} className="cursor__dot" />
    </div>
  );
}
