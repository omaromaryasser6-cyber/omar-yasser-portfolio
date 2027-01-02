import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpRight, Play } from 'lucide-react';
import SplitHeading from '../components/ui/SplitHeading';
import Reveal from '../components/ui/Reveal';
import SmartVideo from '../components/ui/SmartVideo';
import { SHOWREEL } from '../data/site';
import { usePlayer } from '../context/PlayerContext';
import { useShowreelVideo } from '../lib/siteContent';
import { useUi } from '../context/UiContext';
import usePrefersReducedMotion from '../hooks/usePrefersReducedMotion';
import { gsap } from '../lib/gsap';
import { resolveMediaUrl } from '../lib/media';

export default function Showreel() {
  const { openVideo } = usePlayer();
  const { t, lang } = useUi();
  const [hovered, setHovered] = useState(false);
  const frameRef = useRef(null);
  const reduced = usePrefersReducedMotion();
  const adminReel = useShowreelVideo();
  // Admin-managed showreel (Showreel Manager) wins when published; otherwise the bundled
  // static file from src/data/site.js plays exactly as before. Same design either way.
  const reel = adminReel?.videoUrl
    ? {
        ...SHOWREEL,
        video: adminReel.videoUrl,
        preview: adminReel.videoUrl,
        poster: adminReel.posterUrl || SHOWREEL.poster,
        orientation: adminReel.orientation || SHOWREEL.orientation,
        isPlaceholder: false,
      }
    : SHOWREEL;
  const isPortrait = reel.orientation === 'portrait';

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

  const handleOpen = () => openVideo({ ...reel, categoryLabel: t('showreel.label') });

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
              <span>01</span> {t('showreel.label')}
            </Reveal>
            <SplitHeading
              key={`showreel-title-${lang}`}
              as="h2"
              id="showreel-title"
              className="section-title showreel__title"
              parts={[{ text: t('showreel.titleA') }, { text: t('showreel.titleB'), className: 'serif gradient-text' }]}
              mode="chars"
              stagger={0.04}
            />
          </div>

          <Reveal className="section-head__right" delay={0.1}>
            <p className="section-copy">{t('showreel.copy')}</p>
            <div className="showreel__meta">
              <span>{t('showreel.year')}</span>
              <i aria-hidden="true" />
              <span>{reel.isPlaceholder ? t('showreel.placeholderReel') : t('showreel.official')}</span>
            </div>
          </Reveal>
        </div>

        <Reveal className="showreel__frame-wrap" y={46}>
          <div
            ref={frameRef}
            className={`showreel__frame ${isPortrait ? 'showreel__frame--portrait' : ''} ${hovered ? 'is-hovered' : ''}`}
            role="button"
            tabIndex={0}
            onClick={handleOpen}
            onKeyDown={handleKeyDown}
            onPointerEnter={handlePointerEnter}
            onPointerLeave={handlePointerLeave}
            aria-label={t('showreel.frameAria')}
            data-cursor="play"
            data-cursor-label={t('common.play')}
          >
            <SmartVideo
              src={resolveMediaUrl(reel.preview || reel.video)}
              poster={resolveMediaUrl(reel.poster)}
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
                <i aria-hidden="true" /> {t('showreel.tag')}
              </span>
              {reel.isPlaceholder && <span className="showreel__placeholder">{t('showreel.placeholder')}</span>}
            </div>

            <div className="showreel__center">
              <span className="showreel__play" aria-hidden="true">
                <Play size={30} fill="currentColor" strokeWidth={0} />
              </span>
              <span className="showreel__play-label">{hovered ? t('showreel.clickWatch') : t('showreel.play')}</span>
            </div>

            <div className="showreel__bottom">
              <div className="showreel__caption">
                <strong>{t('showreel.caption')}</strong>
                <span>{reel.isPlaceholder ? t('showreel.comingSoon') : reel.title}</span>
              </div>
              <span className="showreel__fullscreen">
                {t('showreel.watchFullscreen')} <ArrowUpRight size={16} />
              </span>
            </div>
          </div>
        </Reveal>

        {reel.isPlaceholder && (
          <Reveal as="p" className="showreel__note" delay={0.08}>
            {t('showreel.notePrefix')}
            <code>public/assets/videos/showreel.mp4</code>
            {t('showreel.noteSuffix')}
          </Reveal>
        )}
      </div>
    </section>
  );
}
