import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Clapperboard } from 'lucide-react';
import SplitHeading from '../components/ui/SplitHeading';
import Reveal from '../components/ui/Reveal';
import VideoCard from '../components/ui/VideoCard';
import MagneticButton from '../components/ui/MagneticButton';
import { CATEGORIES } from '../data/projects';
import { usePlayer } from '../context/PlayerContext';
import { useProjects } from '../context/ProjectsContext';
import { useUi } from '../context/UiContext';
import usePrefersReducedMotion from '../hooks/usePrefersReducedMotion';
import { gsap, ScrollTrigger } from '../lib/gsap';

export default function Work() {
  const { openVideo } = usePlayer();
  const { projects, getCategoryCount } = useProjects();
  const { t, lang } = useUi();
  const [filter, setFilter] = useState('all');
  const gridRef = useRef(null);
  const interactedRef = useRef(false);
  const reduced = usePrefersReducedMotion();

  const filtered = useMemo(
    () => (filter === 'all' ? projects : projects.filter((project) => project.category === filter)),
    [filter, projects],
  );

  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid) return undefined;

    const cards = grid.querySelectorAll('.work__item');
    if (reduced) {
      gsap.set(cards, { clearProps: 'all' });
      return undefined;
    }

    if (!cards.length) {
      const empty = grid.querySelector('.work__empty');
      if (empty) gsap.fromTo(empty, { opacity: 0, y: 26 }, { opacity: 1, y: 0, duration: 0.7, ease: 'power3.out' });
      ScrollTrigger.refresh();
      return undefined;
    }

    // First visit: reveal cards as they scroll into view.
    if (!interactedRef.current) {
      interactedRef.current = true;
      gsap.set(cards, { opacity: 0, y: 42 });
      const triggers = ScrollTrigger.batch(cards, {
        start: 'top 88%',
        once: true,
        onEnter: (batch) =>
          gsap.to(batch, {
            opacity: 1,
            y: 0,
            duration: 0.85,
            stagger: 0.07,
            ease: 'power3.out',
            overwrite: true,
          }),
      });
      return () => triggers.forEach((trigger) => trigger.kill());
    }

    // Every filter change: a crisp staggered re-entry.
    const tween = gsap.fromTo(
      cards,
      { opacity: 0, y: 34, scale: 0.97 },
      {
        opacity: 1,
        y: 0,
        scale: 1,
        duration: 0.65,
        stagger: 0.045,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      },
    );
    ScrollTrigger.refresh();
    return () => tween.kill();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `projects` is a dependency so a live refresh re-reveals new cards
  }, [filter, reduced, projects]);

  return (
    <section id="work" className="section work" aria-labelledby="work-title">
      <div className="container">
        <div className="section-head work__head">
          <div className="section-head__left">
            <Reveal as="p" className="section-label">
              <span>04</span> {t('work.label')}
            </Reveal>
            <SplitHeading
              key={`work-title-${lang}`}
              as="h2"
              id="work-title"
              className="section-title"
              parts={[{ text: t('work.titleA') }, { text: t('work.titleB'), className: 'serif gradient-text' }]}
              mode="words"
              stagger={0.075}
            />
          </div>

          <Reveal className="section-head__right" delay={0.1}>
            <p className="section-copy">{t('work.copy')}</p>
            <div className="work__meta">
              <span>
                {String(projects.length).padStart(2, '0')} {t('work.projects')}
              </span>
              <i aria-hidden="true" />
              <span>{t('work.meta')}</span>
            </div>
          </Reveal>
        </div>

        <Reveal className="work__filter-wrap" delay={0.05}>
          <div className="work__filters" role="group" aria-label={t('work.filterAria')}>
            {CATEGORIES.map((category) => {
              const count = getCategoryCount(category.id);
              const isActive = filter === category.id;
              return (
                <button
                  key={category.id}
                  type="button"
                  className={`work__filter ${isActive ? 'is-active' : ''} ${count === 0 ? 'is-empty' : ''}`}
                  onClick={() => setFilter(category.id)}
                  aria-pressed={isActive}
                  data-cursor="hover"
                >
                  <span>{t(`cat.${category.id}`)}</span>
                  <sup>{String(count).padStart(2, '0')}</sup>
                </button>
              );
            })}
          </div>
        </Reveal>

        <div className="work__grid" ref={gridRef} aria-live="polite">
          {filtered.length > 0 ? (
            filtered.map((project, index) => (
              <div className="work__item" key={project.id}>
                <VideoCard project={project} index={index} variant="work" onOpen={openVideo} />
              </div>
            ))
          ) : (
            <div className="work__empty">
              <span className="work__empty-icon" aria-hidden="true">
                <Clapperboard size={28} />
              </span>
              <div>
                <h3>{filter === 'all' ? t('work.emptyAllTitle') : t('work.emptyCatTitle')}</h3>
                {filter === 'all' ? (
                  <p>{t('work.emptyAllText')}</p>
                ) : (
                  <p>
                    {t('work.emptyCatTextA')}
                    {t(`cat.${filter}`)}
                    {t('work.emptyCatTextB')}
                  </p>
                )}
              </div>
              <MagneticButton href="#contact" variant="primary" icon={<ArrowUpRight size={16} />}>
                {t('work.startProject')}
              </MagneticButton>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
