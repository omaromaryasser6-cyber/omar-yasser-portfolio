import { useLayoutEffect, useRef } from 'react';
import { ArrowDown, ArrowUpRight } from 'lucide-react';
import SplitHeading from '../components/ui/SplitHeading';
import MagneticButton from '../components/ui/MagneticButton';
import usePrefersReducedMotion from '../hooks/usePrefersReducedMotion';
import { useUi } from '../context/UiContext';
import { gsap } from '../lib/gsap';
import { scrollToHash } from '../lib/smoothScroll';
import { resolveMediaUrl } from '../lib/media';

const RING_TEXT =
  'VIDEO EDITOR  \u2022  MOTION GRAPHICS  \u2022  STORYTELLER  \u2022  VIDEO EDITOR  \u2022  MOTION GRAPHICS  \u2022  STORYTELLER  \u2022  ';

export default function Hero({ ready }) {
  const heroRef = useRef(null);
  const reduced = usePrefersReducedMotion();
  const { t, lang } = useUi();

  // Entrance choreography, triggered the moment the preloader curtain lifts.
  useLayoutEffect(() => {
    const root = heroRef.current;
    if (!root) return undefined;

    const ctx = gsap.context(() => {
      const textEls = root.querySelectorAll('[data-hero]:not([data-hero="portrait"])');
      const portrait = root.querySelector('.hero__portrait');
      const mask = root.querySelector('.hero__portrait-mask');
      const image = root.querySelector('.hero__portrait-mask img');
      const ring = root.querySelector('.hero__portrait-ring');
      const chips = root.querySelectorAll('.hero__chip');

      if (reduced) {
        gsap.set([...textEls, portrait, mask, image, ring, ...chips], { clearProps: 'all' });
        return;
      }

      if (!ready) {
        gsap.set(textEls, { opacity: 0, y: 24 });
        gsap.set(portrait, { opacity: 0 });
        gsap.set(mask, { clipPath: 'inset(100% 0% 0% 0% round 50%)' });
        gsap.set(image, { scale: 1.25 });
        gsap.set(ring, { opacity: 0, scale: 0.86 });
        gsap.set(chips, { opacity: 0, y: 14 });
        return;
      }

      const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
      tl.to(portrait, { opacity: 1, duration: 0.01 }, 0)
        .to(mask, { clipPath: 'inset(0% 0% 0% 0% round 50%)', duration: 1.25, ease: 'power4.inOut' }, 0.08)
        .to(image, { scale: 1, duration: 1.7, ease: 'power3.out' }, 0.08)
        .to(ring, { opacity: 1, scale: 1, duration: 1.15, ease: 'power3.out' }, 0.42)
        .to(chips, { opacity: 1, y: 0, duration: 0.8, stagger: 0.12 }, 0.72)
        .to(textEls, { opacity: 1, y: 0, duration: 0.85, stagger: 0.1 }, 0.55);
    }, root);

    return () => ctx.revert();
  }, [ready, reduced]);

  // Desktop-only scroll parallax. Mobile keeps the hero calm and fast.
  useLayoutEffect(() => {
    if (reduced) return undefined;
    const mm = gsap.matchMedia();
    mm.add('(min-width: 901px) and (prefers-reduced-motion: no-preference)', () => {
      const trigger = { trigger: heroRef.current, start: 'top top', end: 'bottom top', scrub: true };
      const glow = gsap.to('.hero__glow--one', { yPercent: 24, xPercent: -8, ease: 'none', scrollTrigger: trigger });
      const glowTwo = gsap.to('.hero__glow--two', { yPercent: -16, ease: 'none', scrollTrigger: trigger });
      const portrait = gsap.to('.hero__portrait', { yPercent: 9, ease: 'none', scrollTrigger: trigger });
      const watermark = gsap.to('.hero__watermark', { yPercent: -20, ease: 'none', scrollTrigger: trigger });
      return () => {
        glow.kill();
        glowTwo.kill();
        portrait.kill();
        watermark.kill();
      };
    });
    return () => mm.revert();
  }, [reduced]);

  const handleScrollCue = (event) => {
    event.preventDefault();
    scrollToHash('#showreel');
  };

  return (
    <section id="home" className="hero" ref={heroRef} aria-labelledby="hero-title">
      <div className="hero__bg" aria-hidden="true">
        <span className="hero__glow hero__glow--one" />
        <span className="hero__glow hero__glow--two" />
        <span className="hero__grid" />
        <span className="hero__watermark">OY</span>
        <span className="hero__side-label">{t('hero.sideLabel')}</span>
      </div>

      <div className="container hero__inner">
        <div className="hero__eyebrow" data-hero="eyebrow">
          <span className="hero__pulse" aria-hidden="true" />
          <span>{t('hero.role1')}</span>
          <i aria-hidden="true" />
          <span>{t('hero.role2')}</span>
        </div>

        <h1 id="hero-title" className="hero__title" aria-label={t('hero.ariaTitle')} key={`title-${lang}`}>
          <span className="hero__line hero__line--one">
            <SplitHeading as="span" parts={[{ text: t('hero.title1') }]} mode="chars" play={ready} delay={0.06} stagger={0.026} />
          </span>
          <span className="hero__line hero__line--two">
            <SplitHeading as="span" parts={[{ text: t('hero.title2') }]} mode="chars" play={ready} delay={0.3} stagger={0.026} />
          </span>
          <span className="hero__line hero__line--three">
            <SplitHeading as="span" parts={[{ text: t('hero.title3') }]} mode="words" play={ready} delay={0.62} stagger={0.09} />
          </span>
          <span className="hero__line hero__line--four">
            <SplitHeading
              as="span"
              parts={[{ text: t('hero.title4'), className: 'serif gradient-text' }]}
              mode="chars"
              play={ready}
              delay={0.8}
              stagger={0.036}
            />
          </span>
        </h1>

        <div className="hero__portrait" data-hero="portrait">
          <span className="hero__portrait-halo" aria-hidden="true" />
          <span className="hero__orbit hero__orbit--one" aria-hidden="true" />
          <span className="hero__orbit hero__orbit--two" aria-hidden="true" />

          <div className="hero__portrait-ring" aria-hidden="true">
            <svg viewBox="0 0 400 400">
              <defs>
                <path id="hero-ring-path" d="M200,200 m-177,0 a177,177 0 1,1 354,0 a177,177 0 1,1 -354,0" />
              </defs>
              <text>
                <textPath href="#hero-ring-path" startOffset="0%">
                  {RING_TEXT}
                </textPath>
              </text>
            </svg>
          </div>

          <div className="hero__portrait-mask">
            <img
              src={resolveMediaUrl('/assets/images/profile/omar.webp')}
              alt={t('hero.portraitAlt')}
              width="288"
              height="288"
              fetchPriority="high"
              decoding="async"
            />
            <span className="hero__portrait-tint" aria-hidden="true" />
          </div>

          <span className="hero__chip hero__chip--top">
            <i aria-hidden="true" /> {t('hero.open')}
          </span>
          <span className="hero__chip hero__chip--bottom" aria-hidden="true">
            {t('hero.cut')} <i /> {t('hero.motion')} <i /> {t('hero.grade')}
          </span>
        </div>

        <div className="hero__sub" data-hero="sub">
          <p>{t('hero.sub')}</p>
        </div>

        <div className="hero__actions" data-hero="actions">
          <MagneticButton href="#work" variant="primary" icon={<ArrowDown size={16} />}>
            {t('hero.viewWork')}
          </MagneticButton>
          <MagneticButton href="#contact" variant="ghost" icon={<ArrowUpRight size={16} />}>
            {t('hero.workTogether')}
          </MagneticButton>
        </div>

        <div className="hero__meta" data-hero="meta">
          <a href="#showreel" className="hero__scroll" onClick={handleScrollCue} data-cursor="hover">
            <span className="hero__scroll-dot" aria-hidden="true" />
            <span>{t('hero.scroll')}</span>
          </a>
          <span className="hero__meta-right">
            {t('hero.vol')} <i aria-hidden="true" /> {t('hero.available')}
          </span>
        </div>
      </div>
    </section>
  );
}
