import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUpRight, Play } from 'lucide-react';
import MagneticButton from '../components/ui/MagneticButton';
import usePrefersReducedMotion from '../hooks/usePrefersReducedMotion';
import { gsap } from '../lib/gsap';
import { scrollToHash } from '../lib/smoothScroll';
import { resolveMediaUrl } from '../lib/media';
import { useHeroVideo } from '../lib/siteContent';

const PROFILE_IMG = '/assets/images/profile/omar.webp';

/**
 * Cinematic first screen.
 *
 * The background video is admin-managed (Admin → Hero Video Management → app_settings
 * key "hero_video"). Until the owner uploads one, the hero renders a designed cinematic
 * fallback with the profile portrait — never a fake/stock video.
 *
 * The video is muted + playsInline + autoplay (browsers only allow autoplay muted),
 * uses preload="metadata" so it never blocks first paint, and exposes a poster image.
 */
export default function Hero({ ready }) {
  const heroRef = useRef(null);
  const reduced = usePrefersReducedMotion();
  const heroVideo = useHeroVideo();
  const [videoFailed, setVideoFailed] = useState(false);
  const [videoReady, setVideoReady] = useState(false);

  const hasVideo = Boolean(heroVideo?.videoUrl) && !videoFailed;
  const poster = heroVideo?.posterUrl ? resolveMediaUrl(heroVideo.posterUrl) : '';

  // Entrance choreography for the new cinematic layout.
  useLayoutEffect(() => {
    const root = heroRef.current;
    if (!root) return undefined;
    const items = root.querySelectorAll('[data-chero]');

    if (reduced) {
      gsap.set(items, { opacity: 1, y: 0 });
      return undefined;
    }
    if (!ready) {
      gsap.set(items, { opacity: 0, y: 28 });
      return undefined;
    }
    const ctx = gsap.context(() => {
      gsap.to(items, {
        opacity: 1,
        y: 0,
        duration: 0.95,
        ease: 'power3.out',
        stagger: 0.11,
        delay: 0.15,
      });
    }, root);
    return () => ctx.revert();
  }, [ready, reduced]);

  // Gentle scroll parallax on the background media (desktop + motion only).
  useEffect(() => {
    if (reduced) return undefined;
    const mm = gsap.matchMedia();
    mm.add('(min-width: 901px) and (prefers-reduced-motion: no-preference)', () => {
      const media = heroRef.current?.querySelector('.chero__media-inner');
      if (!media) return undefined;
      const tween = gsap.to(media, {
        yPercent: 12,
        scale: 1.06,
        ease: 'none',
        scrollTrigger: { trigger: heroRef.current, start: 'top top', end: 'bottom top', scrub: true },
      });
      return () => tween.kill();
    });
    return () => mm.revert();
  }, [reduced, hasVideo]);

  const handleScrollCue = (event) => {
    event.preventDefault();
    scrollToHash('#showreel');
  };

  return (
    <section
      id="home"
      className={`hero chero ${hasVideo ? 'chero--video' : 'chero--fallback'}`}
      ref={heroRef}
      aria-labelledby="hero-title"
    >
      {/* ---------- Cinematic background ---------- */}
      <div className="chero__media" aria-hidden={hasVideo ? undefined : 'true'}>
        <div className="chero__media-inner">
          {hasVideo ? (
            <video
              className={`chero__video ${videoReady ? 'is-ready' : ''}`}
              src={resolveMediaUrl(heroVideo.videoUrl)}
              poster={poster || undefined}
              autoPlay={!reduced}
              muted
              loop
              playsInline
              preload="metadata"
              // The owner's hero clip is the priority media once configured.
              fetchPriority="high"
              decoding="async"
              onLoadedData={() => setVideoReady(true)}
              onCanPlay={() => setVideoReady(true)}
              onError={() => setVideoFailed(true)}
            />
          ) : poster ? (
            <img className="chero__video chero__video--img" src={poster} alt="" decoding="async" />
          ) : (
            <div className="chero__fallback-bg">
              <img
                className="chero__fallback-img"
                src={resolveMediaUrl(PROFILE_IMG)}
                alt=""
                width="720"
                height="720"
                fetchPriority="high"
                decoding="async"
              />
            </div>
          )}
        </div>

        {/* Cinematic colour + legibility overlays */}
        <span className="chero__scrim" aria-hidden="true" />
        <span className="chero__scrim chero__scrim--left" aria-hidden="true" />
        <span className="chero__scrim chero__scrim--bottom" aria-hidden="true" />
        <span className="chero__grain" aria-hidden="true" />
      </div>

      {/* ---------- Ambient decor (kept from the brand language) ---------- */}
      <div className="chero__decor" aria-hidden="true">
        <span className="chero__glow chero__glow--one" />
        <span className="chero__glow chero__glow--two" />
        <span className="chero__grid" />
        <span className="chero__watermark">OY</span>
      </div>

      <div className="container chero__inner">
        <div className="chero__content">
          <p className="chero__eyebrow" data-chero>
            <span className="chero__pulse" aria-hidden="true" />
            VIDEO EDITOR
            <i aria-hidden="true" />
            MOTION GRAPHICS DESIGNER
          </p>

          <h1 id="hero-title" className="chero__title" data-chero>
            Turning Ideas Into{' '}
            <span className="chero__title-accent">Visual Stories</span>
          </h1>

          <p className="chero__desc" data-chero>
            I&apos;m Omar Yasser, a Video Editor &amp; Motion Graphics Designer. I create engaging
            visual experiences that turn ordinary footage into compelling stories.
          </p>

          <div className="chero__actions" data-chero>
            <MagneticButton href="#work" variant="primary" icon={<ArrowDown size={17} />}>
              View My Work
            </MagneticButton>
            <MagneticButton href="#contact" variant="ghost" icon={<ArrowUpRight size={17} />}>
              Let&apos;s Work Together
            </MagneticButton>
          </div>

          <a href="#showreel" className="chero__cue" onClick={handleScrollCue} data-cursor="hover" data-chero>
            <span className="chero__cue-icon" aria-hidden="true">
              <Play size={11} fill="currentColor" />
            </span>
            <span>Watch the showreel</span>
            <span className="chero__cue-line" aria-hidden="true" />
          </a>
        </div>

        {/* Portrait card only in the designed fallback (no hero video yet) */}
        {!hasVideo && (
          <div className="chero__portrait" data-chero>
            <span className="chero__portrait-halo" aria-hidden="true" />
            <span className="chero__orbit chero__orbit--one" aria-hidden="true" />
            <span className="chero__orbit chero__orbit--two" aria-hidden="true" />
            <div className="chero__portrait-frame">
              <img
                src={resolveMediaUrl(PROFILE_IMG)}
                alt="Omar Yasser — Video Editor & Motion Graphics Designer"
                width="420"
                height="420"
                fetchPriority="high"
                decoding="async"
              />
              <span className="chero__portrait-tint" aria-hidden="true" />
            </div>
            <span className="chero__chip chero__chip--top">
              <i aria-hidden="true" /> Available for projects
            </span>
            <span className="chero__chip chero__chip--bottom">
              Edit <i /> Motion <i /> Story
            </span>
          </div>
        )}
      </div>

      <div className="chero__scrollbar" aria-hidden="true">
        <span />
      </div>
    </section>
  );
}
