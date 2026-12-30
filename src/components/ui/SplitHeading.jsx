import { useLayoutEffect, useMemo, useRef } from 'react';
import { gsap } from '../../lib/gsap';
import usePrefersReducedMotion from '../../hooks/usePrefersReducedMotion';

/**
 * Editorial heading with masked word/character reveals.
 *
 * parts: array of strings or { text, className } objects; use { br: true } for a line break.
 * mode:  'words' | 'chars'
 * play:  undefined -> animate when scrolled into view
 *        false     -> stay hidden (waiting for the intro)
 *        true      -> animate immediately
 */
export default function SplitHeading({
  as: Tag = 'h2',
  parts = [],
  mode = 'words',
  className = '',
  delay = 0,
  stagger = 0.045,
  play,
  id,
}) {
  const ref = useRef(null);
  const reduced = usePrefersReducedMotion();

  const normalized = useMemo(
    () => parts.map((part) => (typeof part === 'string' ? { text: part } : part)),
    [parts],
  );

  const ariaLabel = useMemo(
    () => normalized.map((part) => (part.br ? ' ' : part.text)).join('').replace(/\s+/g, ' ').trim(),
    [normalized],
  );

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const units = el.querySelectorAll('.split-unit');
    if (!units.length) return undefined;

    if (reduced) {
      gsap.set(units, { yPercent: 0, opacity: 1, rotate: 0 });
      return undefined;
    }

    if (play === false) {
      gsap.set(units, { yPercent: 118, opacity: 0, rotate: 3 });
      return undefined;
    }

    const ctx = gsap.context(() => {
      const vars = {
        yPercent: 0,
        opacity: 1,
        rotate: 0,
        duration: 1.05,
        ease: 'power4.out',
        stagger,
        delay,
      };
      if (play === undefined) {
        gsap.fromTo(
          units,
          { yPercent: 118, opacity: 0, rotate: 3 },
          {
            ...vars,
            scrollTrigger: { trigger: el, start: 'top 86%', once: true },
          },
        );
      } else {
        gsap.fromTo(units, { yPercent: 118, opacity: 0, rotate: 3 }, vars);
      }
    }, el);

    return () => ctx.revert();
  }, [reduced, play, delay, stagger]);

  return (
    <Tag ref={ref} id={id} className={`split-heading ${className}`} aria-label={ariaLabel}>
      {normalized.map((part, partIndex) => {
        if (part.br) {
          return <br key={`br-${partIndex}`} aria-hidden="true" />;
        }
        const words = part.text.split(/(\s+)/).filter(Boolean);
        // Arabic is a joined script: splitting it per character would break letter connections,
        // so Arabic parts always reveal word-by-word even when the heading asks for chars.
        const partMode = mode === 'chars' && !/[\u0600-\u06FF]/.test(part.text) ? 'chars' : 'words';
        // Gradient text must live on each transformed unit: background-clip:text on an
        // ancestor does not paint through transformed (stacking-context) children.
        const unitClass = part.className?.includes('gradient-text') ? ' gradient-text' : '';
        return (
          <span key={`part-${partIndex}`} className={`split-part ${part.className || ''}`} aria-hidden="true">
            {words.map((word, wordIndex) => {
              if (/^\s+$/.test(word)) return ' ';
              if (partMode === 'chars') {
                return (
                  <span className="split-word" key={`w-${wordIndex}`}>
                    {Array.from(word).map((char, charIndex) => (
                      <span className="split-mask" key={`c-${charIndex}`}>
                        <span className={`split-unit${unitClass}`}>{char}</span>
                      </span>
                    ))}
                  </span>
                );
              }
              return (
                <span className="split-mask" key={`w-${wordIndex}`}>
                  <span className={`split-unit${unitClass}`}>{word}</span>
                </span>
              );
            })}
          </span>
        );
      })}
    </Tag>
  );
}
