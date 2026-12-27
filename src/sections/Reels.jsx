import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import SplitHeading from '../components/ui/SplitHeading';
import Reveal from '../components/ui/Reveal';
import VideoCard from '../components/ui/VideoCard';
import { usePlayer } from '../context/PlayerContext';
import { useProjects } from '../context/ProjectsContext';
import usePrefersReducedMotion from '../hooks/usePrefersReducedMotion';
import { gsap } from '../lib/gsap';

export default function Reels() {
  const { openVideo } = usePlayer();
  const { reels: selectedReels } = useProjects();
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
    setProgress(max > 0 ? Math.min(1, Math.max(0, el.scrollLeft / max)) : 0);
    setAtStart(el.scrollLeft <= 4);
    setAtEnd(el.scrollLeft >= max - 4);

    const first = el.querySelector('.reel-slide');
    if (first) {
      const styles = window.getComputedStyle(el);
      const gap = parseFloat(styles.columnGap) || parseFloat(styles.gap) || 24;
      const step = first.getBoundingClientRect().width + gap;
      if (step > 0) setCurrentIndex(Math.round(el.scrollLeft / step));
    }
  }, []);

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
      el.scrollBy({ left: direction * step, behavior: reduced ? 'auto' : 'smooth' });
    },
    [reduced],
  );

  const handleKeyDown = (event) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      scrollByCard(1);
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      scrollByCard(-1);
    }
  };

  return (
    <section id="reels" className="section reels" aria-labelledby="reels-title">
      <div className="container">
        <div className="section-head reels__head">
          <div className="section-head__left">
            <Reveal as="p" className="section-label">
              <span>02</span> Selected Reels
            </Reveal>
            <SplitHeading
              as="h2"
              id="reels-title"
              className="section-title"
              parts={[{ text: 'VERTICAL ' }, { text: 'stories.', className: 'serif gradient-text' }]}
              mode="words"
              stagger={0.075}
            />
          </div>

          <div className="section-head__right">
            <Reveal as="p" className="section-copy">
              Short-form edits built for the scroll — hooks, pacing, captions and motion working together in 9:16.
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
                aria-label="Previous reels"
                data-cursor="hover"
              >
                <ArrowLeft size={20} />
              </button>
              <button
                type="button"
                className="reels__arrow"
                onClick={() => scrollByCard(1)}
                disabled={atEnd}
                aria-label="Next reels"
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
        aria-label="Selected vertical reels carousel. Use left and right arrow keys to navigate."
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
            Hover to preview <i aria-hidden="true" /> Tap to open the player
          </p>
        </div>
      </div>
    </section>
  );
}
