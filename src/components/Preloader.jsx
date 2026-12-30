import { useEffect, useLayoutEffect, useRef } from 'react';
import { gsap } from '../lib/gsap';
import { useUi } from '../context/UiContext';

const BRAND = 'OMAR YASSER';

/** Cinematic loading curtain shown once per visit. Skipped for reduced-motion users. */
export default function Preloader({ onComplete }) {
  const { t } = useUi();
  const rootRef = useRef(null);
  const counterRef = useRef(null);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;
    document.documentElement.classList.add('is-loading');

    const ctx = gsap.context(() => {
      const chars = root.querySelectorAll('.preloader__char');
      const counter = { value: 0 };
      const tl = gsap.timeline({
        defaults: { ease: 'power3.out' },
        onComplete: () => {
          document.documentElement.classList.remove('is-loading');
          onCompleteRef.current?.();
        },
      });

      gsap.set(chars, { yPercent: 120, opacity: 0 });
      gsap.set('.preloader__meta, .preloader__foot', { opacity: 0, y: 14 });
      gsap.set('.preloader__line-fill', { scaleX: 0 });

      tl.to(chars, { yPercent: 0, opacity: 1, duration: 0.9, stagger: 0.032 }, 0.05)
        .to('.preloader__meta, .preloader__foot', { opacity: 1, y: 0, duration: 0.55, stagger: 0.08 }, 0.22)
        .to('.preloader__line-fill', { scaleX: 1, duration: 1.05, ease: 'power2.inOut' }, 0.12)
        .to(
          counter,
          {
            value: 100,
            duration: 1.05,
            ease: 'power2.inOut',
            onUpdate: () => {
              if (counterRef.current) {
                counterRef.current.textContent = String(Math.round(counter.value)).padStart(3, '0');
              }
            },
          },
          0.12,
        )
        .to(chars, { yPercent: -120, opacity: 0, duration: 0.5, stagger: 0.018, ease: 'power3.in' }, 1.24)
        .to('.preloader__meta, .preloader__foot', { opacity: 0, duration: 0.35, ease: 'power2.in' }, 1.24)
        .to(root, { yPercent: -100, duration: 0.82, ease: 'power4.inOut' }, 1.5);
    }, root);

    return () => {
      ctx.revert();
      document.documentElement.classList.remove('is-loading');
    };
  }, []);

  return (
    <div ref={rootRef} className="preloader" role="status" aria-label={t('preloader.aria')}>
      <div className="preloader__glow" aria-hidden="true" />
      <div className="preloader__inner">
        <p className="preloader__meta">
          <span>{t('preloader.portfolio')}</span>
          <span>{t('preloader.vol')}</span>
        </p>

        <div className="preloader__word" aria-hidden="true">
          {Array.from(BRAND).map((char, index) => (
            <span className="preloader__mask" key={`${char}-${index}`}>
              <span className="preloader__char">{char === ' ' ? '\u00A0' : char}</span>
            </span>
          ))}
        </div>

        <div className="preloader__line" aria-hidden="true">
          <span className="preloader__line-fill" />
        </div>

        <div className="preloader__foot">
          <span className="preloader__status">
            <i />
            {t('preloader.status')}
          </span>
          <span className="preloader__counter" ref={counterRef}>
            000
          </span>
        </div>
      </div>
    </div>
  );
}
