import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import SplitHeading from '../components/ui/SplitHeading';
import Reveal from '../components/ui/Reveal';
import VideoCard from '../components/ui/VideoCard';
import { usePlayer } from '../context/PlayerContext';
import { useProjects } from '../context/ProjectsContext';
import { useUi } from '../context/UiContext';
import usePrefersReducedMotion from '../hooks/usePrefersReducedMotion';
import { gsap } from '../lib/gsap';

export default function Reels() {
  const { openVideo } = usePlayer();
  const { reels: selectedReels } = useProjects();
  const { t, lang } = useUi();
  const scrollerRef = useRef(null);
  const [progress, setProgress] = useState(0);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const reduced = usePrefersReducedMotion();
  const count = selectedReels.length;

  const update = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    // In RTL the browser reports scrollLeft as a negative offset from the inline start.
    const rtl = window.getComputedStyle(el).direction === 'rtl';
    const offset = rtl ? Math.abs(el.scrollLeft) : el.scrollLeft;
    setProgress(max > 0 ? Math.min(1, Math.max(0, offset / max)) : 0);
    setAtStart(offset <= 4);
    setAtEnd(offset >= max - 4);

    const first = el.querySelector('.reel-slide');
    if (first) {
      const styles = window.getComputedStyle(el);
      const gap = parseFloat(styles.columnGap) || parseFloat(styles.gap) || 24;
      const step = first.getBoundingClientRect().width + gap;
      if (step > 0) setCurrentIndex(Math.min(Math.max(0, count - 1), Math.round(offset / step)));
    }
  }, [count]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return undefined;
    const raf = window.requestAnimationFrame(update);
    window.addEventListener('resize', update);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', update);
    };
  }, [update]);

  // Recompute the counter/arrow states if the admin reorders reels while the page is open.
  useEffect(() => {
    const raf = window.requestAnimationFrame(update);
    return () => window.cancelAnimationFrame(raf);
  }, [selectedReels, update]);

  // Staggered entrance for the reel cards.
  useLayoutEffect(() => {
    if (reduced) return undefined;
    const scroller = scrollerRef.current;
    if (!scroller) return undefined;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        scroller.querySelectorAll('.reel-slide'),
        { y: 70, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 0.95,
          stagger: 0.08,
          ease: 'power3.out',
          scrollTrigger: { trigger: scroller, start: 'top 84%', once: true },
        },
      );
    }, scroller);
    return () => ctx.revert();
  }, [reduced, selectedReels]);

  const scrollByCard = useCallback(
    (direction) => {
      const el = scrollerRef.current;
      if (!el) return;
      const first = el.querySelector('.reel-slide');
      if (!first) return;
      const styles = window.getComputedStyle(el);
      const gap = parseFloat(styles.columnGap) || parseFloat(styles.gap) || 24;
      const step = first.getBoundingClientRect().width + gap;
      const rtl = styles.direction === 'rtl';
      el.scrollBy({ left: (rtl ? -direction : direction) * step, behavior: reduced ? 'auto' : 'smooth' });
    },
    [reduced],
  );

  const handleKeyDown = (event) => {
    const rtl = window.getComputedStyle(event.currentTarget).direction === 'rtl';
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      scrollByCard(rtl ? -1 : 1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      scrollByCard(rtl ? 1 : -1);
    }
  };

  return (
    <section id="reels" className="section reels" aria-labelledby="reels-title">
      <div className="container">
        <div className="section-head reels__head">
          <div className="section-head__left">
            <Reveal as="p" className="section-label">
              <span>02</span> {t('reels.label')}
            </Reveal>
            <SplitHeading
              key={`reels-title-${lang}`}
              as="h2"
              id="reels-title"
              className="section-title"
              parts={[{ text: t('reels.titleA') }, { text: t('reels.titleB'), className: 'serif gradient-text' }]}
              mode="words"
              stagger={0.075}
            />
          </div>

          <div className="section-head__right">
            <Reveal as="p" className="section-copy">
              {t('reels.copy')}
            </Reveal>

            <Reveal className="reels__controls" delay={0.1}>
              <div className="reels__count" aria-live="polite">
                <strong>{String(Math.min(currentIndex + 1, count)).padStart(2, '0')}</strong>
                <span>/ {String(count).padStart(2, '0')}</span>
              </div>
              <button
                type="button"
                className="reels__arrow"
                onClick={() => scrollByCard(-1)}
                disabled={atStart}
                aria-label={t('reels.prev')}
                data-cursor="hover"
              >
                <ArrowLeft size={20} />
              </button>
              <button
                type="button"
                className="reels__arrow"
                onClick={() => scrollByCard(1)}
                disabled={atEnd}
                aria-label={t('reels.next')}
                data-cursor="hover"
              >
                <ArrowRight size={20} />
              </button>
            </Reveal>
          </div>
        </div>
      </div>

      <div
        ref={scrollerRef}
        className="reels__scroller"
        onScroll={update}
        onKeyDown={handleKeyDown}
        tabIndex={0}
        role="region"
        aria-label={t('reels.region')}
      >
        {selectedReels.map((project, index) => (
          <div className="reel-slide" key={project.id}>
            <VideoCard project={project} index={index} variant="reel" onOpen={openVideo} />
          </div>
        ))}
      </div>

      <div className="container">
        <div className="reels__footer">
          <div className="reels__progress" aria-hidden="true">
            <span style={{ transform: `scaleX(${Math.max(0.08, progress)})` }} />
          </div>
          <p className="reels__hint">
            {t('reels.hintA')} <i aria-hidden="true" /> {t('reels.hintB')}
          </p>
        </div>
      </div>
    </section>
  );
}
