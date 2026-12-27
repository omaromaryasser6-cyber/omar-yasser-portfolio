import { useLayoutEffect, useRef } from 'react';
import { gsap } from '../../lib/gsap';
import usePrefersReducedMotion from '../../hooks/usePrefersReducedMotion';

/** Scroll-triggered fade/slide reveal. Content stays fully visible with reduced motion. */
export default function Reveal({
  as: Tag = 'div',
  children,
  className = '',
  delay = 0,
  y = 36,
  start = 'top 87%',
  once = true,
  ...rest
}) {
  const ref = useRef(null);
  const reduced = usePrefersReducedMotion();

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || reduced) return undefined;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        el,
        { y, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.95,
          ease: 'power3.out',
          delay,
          scrollTrigger: { trigger: el, start, once },
        },
      );
    }, el);
    return () => ctx.revert();
  }, [reduced, delay, y, start, once]);

  return (
    <Tag ref={ref} className={className} {...rest}>
      {children}
    </Tag>
  );
}
