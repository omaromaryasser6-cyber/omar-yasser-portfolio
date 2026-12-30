import { useLayoutEffect, useRef } from 'react';
import {
  ArrowUpRight,
  AudioLines,
  Clapperboard,
  Film,
  Megaphone,
  Palette,
  Rocket,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import SplitHeading from '../components/ui/SplitHeading';
import Reveal from '../components/ui/Reveal';
import MagneticButton from '../components/ui/MagneticButton';
import { SERVICES } from '../data/site';
import { useUi } from '../context/UiContext';
import usePrefersReducedMotion from '../hooks/usePrefersReducedMotion';
import { gsap } from '../lib/gsap';

const ICONS = { Film, Sparkles, Smartphone, Megaphone, Clapperboard, Palette, AudioLines, Rocket };

export default function Services() {
  const gridRef = useRef(null);
  const reduced = usePrefersReducedMotion();
  const { t, lang } = useUi();

  useLayoutEffect(() => {
    if (reduced) return undefined;
    const grid = gridRef.current;
    if (!grid) return undefined;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        grid.querySelectorAll('.service-card'),
        { y: 48, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.85,
          stagger: 0.07,
          ease: 'power3.out',
          scrollTrigger: { trigger: grid, start: 'top 82%', once: true },
        },
      );
    }, grid);
    return () => ctx.revert();
  }, [reduced]);

  const handlePointerMove = (event) => {
    const card = event.currentTarget;
    const rect = card.getBoundingClientRect();
    card.style.setProperty('--mx', `${event.clientX - rect.left}px`);
    card.style.setProperty('--my', `${event.clientY - rect.top}px`);
  };

  return (
    <section id="services" className="section services" aria-labelledby="services-title">
      <div className="container">
        <div className="section-head services__head">
          <div className="section-head__left">
            <Reveal as="p" className="section-label">
              <span>06</span> {t('services.label')}
            </Reveal>
            <SplitHeading
              key={`services-title-${lang}`}
              as="h2"
              id="services-title"
              className="section-title"
              parts={[{ text: t('services.titleA') }, { text: t('services.titleB'), className: 'serif gradient-text' }]}
              mode="words"
              stagger={0.07}
            />
          </div>

          <Reveal className="section-head__right" delay={0.1}>
            <p className="section-copy">{t('services.copy')}</p>
          </Reveal>
        </div>

        <div className="services__grid" ref={gridRef}>
          {SERVICES.map((service, index) => {
            const Icon = ICONS[service.icon] || Film;
            return (
              <article
                key={service.id}
                className="service-card"
                onPointerMove={handlePointerMove}
                data-cursor="hover"
              >
                <div className="service-card__top">
                  <span className="service-card__num">{String(index + 1).padStart(2, '0')}</span>
                  <span className="service-card__icon" aria-hidden="true">
                    <Icon size={24} strokeWidth={1.5} />
                  </span>
                </div>
                <h3 className="service-card__title">{t(service.titleKey)}</h3>
                <p className="service-card__desc">{t(service.descKey)}</p>
                <span className="service-card__arrow" aria-hidden="true">
                  <ArrowUpRight size={16} />
                </span>
              </article>
            );
          })}
        </div>

        <Reveal className="services__foot" delay={0.05}>
          <p>
            {t('services.footA')}
            <span className="serif">{t('services.footB')}</span>
          </p>
          <MagneticButton href="#contact" variant="ghost" icon={<ArrowUpRight size={16} />}>
            {t('services.cta')}
          </MagneticButton>
        </Reveal>
      </div>
    </section>
  );
}
