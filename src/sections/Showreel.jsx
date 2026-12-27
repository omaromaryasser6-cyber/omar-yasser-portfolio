import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpRight, Play } from 'lucide-react';
import SplitHeading from '../components/ui/SplitHeading';
import Reveal from '../components/ui/Reveal';
import SmartVideo from '../components/ui/SmartVideo';
import { SHOWREEL } from '../data/site';
import { usePlayer } from '../context/PlayerContext';
import usePrefersReducedMotion from '../hooks/usePrefersReducedMotion';
import { gsap } from '../lib/gsap';
import { resolveMediaUrl } from '../lib/media';

export default function Showreel() {
  const { openVideo } = usePlayer();
  const [hovered, setHovered] = useState(false);
  const frameRef = useRef(null);
  const reduced = usePrefersReducedMotion();

  // Cinematic mask reveal for the large video frame.
  useLayoutEffect(() => {
    if (reduced) return undefined;
    const el = frameRef.current;
    if (!el) return undefined;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        el,
        { clipPath: 'inset(10% 7% 10% 7% round 32px)', scale: 0.94 },
        {
          clipPath: 'inset(0% 0% 0% 0% round 32px)',
          scale: 1,
          duration: 1.35,
          ease: 'power3.out',
          scrollTrigger: { trigger: el, start: 'top 84%', once: true },
        },
      );
    }, el);
    return () => ctx.revert();
  }, [reduced]);

  const handleOpen = () => openVideo(SHOWREEL);

  const handleKeyDown = (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      handleOpen();
    }
  };

  const handlePointerEnter = (event) => {
    if (event.pointerType === 'mouse') setHovered(true);
  };
  const handlePointerLeave = (event) => {
    if (event.pointerType === 'mouse') setHovered(false);
  };

  return (
    <section id="showreel" className="section showreel" aria-labelledby="showreel-title">
      <div className="container">
        <div className="section-head showreel__head">
          <div className="section-head__left">
            <Reveal as="p" className="section-label">
              <span>01</span> Showreel
            </Reveal>
            <SplitHeading
              as="h2"
              id="showreel-title"
              className="section-title showreel__title"
              parts={[{ text: 'THE ' }, { text: 'reel.', className: 'serif gradient-text' }]}
              mode="chars"
              stagger={0.04}
            />
          </div>

          <Reveal className="section-head__right" delay={0.1}>
            <p className="section-copy">
              A cinematic collection of frames, rhythm and motion. Press play, turn the sound up and see how stories
              come together.
            </p>
            <div className="showreel__meta">
              <span>2026</span>
              <i aria-hidden="true" />
              <span>{SHOWREEL.isPlaceholder ? 'Placeholder reel' : 'Official showreel'}</span>
            </div>
          </Reveal>
        </div>

        <Reveal className="showreel__frame-wrap" y={46}>
          <div
            ref={frameRef}
            className={`showreel__frame ${hovered ? 'is-hovered' : ''}`}
            role="button"
            tabIndex={0}
            onClick={handleOpen}
            onKeyDown={handleKeyDown}
            onPointerEnter={handlePointerEnter}
            onPointerLeave={handlePointerLeave}
            aria-label="Play the Omar Yasser showreel"
            data-cursor="play"
            data-cursor-label="Play"
          >
            <SmartVideo
              src={resolveMediaUrl(SHOWREEL.preview || SHOWREEL.video)}
              poster={resolveMediaUrl(SHOWREEL.poster)}
              active={hovered}
              showBadge={false}
              className="showreel__video"
            />
            <span className="showreel__shade" aria-hidden="true" />

            <span className="showreel__corner showreel__corner--tl" aria-hidden="true" />
            <span className="showreel__corner showreel__corner--tr" aria-hidden="true" />
            <span className="showreel__corner showreel__corner--bl" aria-hidden="true" />
            <span className="showreel__corner showreel__corner--br" aria-hidden="true" />

            <div className="showreel__top">
              <span className="showreel__tag">
                <i aria-hidden="true" /> Showreel — 2026
              </span>
              {SHOWREEL.isPlaceholder && <span className="showreel__placeholder">Placeholder</span>}
            </div>

            <div className="showreel__center">
              <span className="showreel__play" aria-hidden="true">
                <Play size={30} fill="currentColor" strokeWidth={0} />
              </span>
              <span className="showreel__play-label">{hovered ? 'Click to watch the full reel' : 'Play showreel'}</span>
            </div>

            <div className="showreel__bottom">
              <div className="showreel__caption">
                <strong>Omar Yasser — Showreel</strong>
                <span>{SHOWREEL.isPlaceholder ? 'Official showreel coming soon' : SHOWREEL.title}</span>
              </div>
              <span className="showreel__fullscreen">
                Watch fullscreen <ArrowUpRight size={16} />
              </span>
            </div>
          </div>
        </Reveal>

        {SHOWREEL.isPlaceholder && (
          <Reveal as="p" className="showreel__note" delay={0.08}>
            The official showreel has not been supplied yet. This is a branded placeholder — replace{' '}
            <code>public/assets/videos/showreel.mp4</code> when it is ready.
          </Reveal>
        )}
      </div>
    </section>
  );
}
