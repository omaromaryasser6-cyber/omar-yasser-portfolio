import { useLayoutEffect, useMemo, useRef } from 'react';
import SplitHeading from '../components/ui/SplitHeading';
import Reveal from '../components/ui/Reveal';
import VideoCard from '../components/ui/VideoCard';
import { usePlayer } from '../context/PlayerContext';
import { useProjects } from '../context/ProjectsContext';
import usePrefersReducedMotion from '../hooks/usePrefersReducedMotion';
import { gsap } from '../lib/gsap';

export default function Motion() {
  const { openVideo } = usePlayer();
  const { motion: motionProjects } = useProjects();
  const gridRef = useRef(null);
  const reduced = usePrefersReducedMotion();

  // Landscape pieces lead the editorial grid; portrait pieces follow in their portfolio order.
  const orderedMotion = useMemo(
    () =>
      [...motionProjects].sort((a, b) => {
        if (a.orientation === b.orientation) return 0;
        return a.orientation === 'landscape' ? -1 : 1;
      }),
    [motionProjects],
  );

  useLayoutEffect(() => {
    if (reduced) return undefined;
    const grid = gridRef.current;
    if (!grid) return undefined;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        grid.querySelectorAll('.motion__item'),
        { y: 64, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: 1,
          stagger: 0.085,
          ease: 'power3.out',
          scrollTrigger: { trigger: grid, start: 'top 82%', once: true },
        },
      );
    }, grid);
    return () => ctx.revert();
  }, [reduced, orderedMotion]);

  return (
    <section id="motion" className="section motion" aria-labelledby="motion-title">
      <div className="container">
        <div className="section-head motion__head">
          <div className="section-head__left">
            <Reveal as="p" className="section-label">
              <span>03</span> Motion Graphics
            </Reveal>
            <SplitHeading
              as="h2"
              id="motion-title"
              className="section-title"
              parts={[{ text: 'FRAMES IN ' }, { text: 'motion.', className: 'serif gradient-text' }]}
              mode="words"
              stagger={0.075}
            />
          </div>

          <Reveal className="section-head__right" delay={0.1}>
            <p className="section-copy">
              Animated stories, kinetic type and illustrated worlds — each piece built frame by frame with a clear
              idea and a deliberate rhythm.
            </p>
            <div className="motion__meta">
              <span>{String(motionProjects.length).padStart(2, '0')} pieces</span>
              <i aria-hidden="true" />
              <span>2D animation · Kinetic typography</span>
            </div>
          </Reveal>
        </div>

        <div className="motion__grid" ref={gridRef}>
          {orderedMotion.map((project, index) => (
            <VideoCard
              key={project.id}
              project={project}
              index={index}
              variant="motion"
              onOpen={openVideo}
              className={`motion__item motion__item--${project.orientation === 'landscape' ? 'wide' : 'tall'}`}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
