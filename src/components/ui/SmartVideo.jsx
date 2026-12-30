import { useCallback, useEffect, useRef, useState } from 'react';
import { pauseOtherVideos, registerVideo, unregisterVideo } from '../../lib/videoManager';
import { resolveMediaUrl } from '../../lib/media';
import { useUi } from '../../context/UiContext';

/**
 * Performance-first hover preview.
 * - No src attribute in the DOM until the card is in the viewport AND hovered.
 * - preload="none" so the browser never fetches the clip on page load.
 * - Poster is always shown first.
 * - Pauses when it leaves the viewport and whenever another video starts.
 * - Touch devices never auto-load previews; tapping opens the full player.
 */
export default function SmartVideo({ src, poster, className = '', showBadge = true, onPlayingChange, active }) {
  const { t } = useUi();
  const wrapRef = useRef(null);
  const videoRef = useRef(null);
  const inViewRef = useRef(false);
  const [inView, setInView] = useState(false);
  // Posters are lazy-loaded just before a card scrolls into view (saves ~1 MB of image requests on first load).
  const [posterShown, setPosterShown] = useState(false);
  const [status, setStatus] = useState('idle');
  const resolvedSrc = resolveMediaUrl(src);
  const resolvedPoster = resolveMediaUrl(poster);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return undefined;
    const observer = new IntersectionObserver(
      ([entry]) => {
        inViewRef.current = entry.isIntersecting;
        setInView(entry.isIntersecting);
        if (entry.isIntersecting) {
          setPosterShown(true);
        } else {
          const video = videoRef.current;
          if (video && !video.paused) video.pause();
          setStatus('idle');
        }
      },
      // Start loading the poster a little before the card enters the viewport (vertically and inside the
      // horizontal reels carousel) so it never pops in visibly.
      { rootMargin: '320px', threshold: 0.01 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return undefined;
    registerVideo(video);

    const handlePlaying = () => {
      pauseOtherVideos(video);
      setStatus('playing');
      onPlayingChange?.(true);
    };
    const handlePause = () => {
      setStatus('idle');
      onPlayingChange?.(false);
    };
    const handleError = () => setStatus('idle');

    video.addEventListener('playing', handlePlaying);
    video.addEventListener('pause', handlePause);
    video.addEventListener('error', handleError);
    return () => {
      video.removeEventListener('playing', handlePlaying);
      video.removeEventListener('pause', handlePause);
      video.removeEventListener('error', handleError);
      unregisterVideo(video);
    };
  }, [onPlayingChange]);

  const startPreview = useCallback(() => {
    const video = videoRef.current;
    if (!video || !inViewRef.current) return;
    if (!window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

    if (!resolvedSrc) return;
    if (video.getAttribute('src') !== resolvedSrc) {
      video.setAttribute('src', resolvedSrc);
      video.load();
    }
    setStatus('loading');
    video.muted = true;
    const playPromise = video.play();
    if (playPromise && typeof playPromise.catch === 'function') {
      playPromise.catch(() => setStatus('idle'));
    }
  }, [resolvedSrc]);

  const stopPreview = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (!video.paused) video.pause();
    if (video.readyState > 0) {
      try {
        video.currentTime = 0;
      } catch {
        /* seeking can throw before metadata is ready — safe to ignore */
      }
    }
    setStatus('idle');
  }, []);

  // If the project's video URL changes (live refresh), drop any stale source so the next hover loads the new file.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const current = video.getAttribute('src');
    if (current && current !== resolvedSrc) {
      video.pause();
      video.removeAttribute('src');
      video.load();
      setStatus('idle');
    }
  }, [resolvedSrc]);

  // Optional externally-controlled hover (used by the large showreel frame, where
  // overlay buttons sit above the video and would otherwise interrupt hover).
  useEffect(() => {
    if (typeof active !== 'boolean') return;
    if (active && inView) {
      startPreview();
    } else {
      stopPreview();
    }
  }, [active, inView, startPreview, stopPreview]);

  const handlePointerEnter = (event) => {
    if (typeof active === 'boolean') return;
    if (event.pointerType === 'mouse') startPreview();
  };
  const handlePointerLeave = (event) => {
    if (typeof active === 'boolean') return;
    if (event.pointerType === 'mouse') stopPreview();
  };

  const badgeText =
    status === 'playing'
      ? t('common.previewBadge')
      : status === 'loading'
        ? t('common.loading')
        : t('common.preview');

  return (
    <div
      ref={wrapRef}
      className={`smart-video smart-video--${status} ${inView ? 'is-inview' : ''} ${className}`}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
    >
      <video
        ref={videoRef}
        className="smart-video__el"
        poster={posterShown ? resolvedPoster : undefined}
        preload="none"
        muted
        loop
        playsInline
        tabIndex={-1}
        aria-hidden="true"
        disablePictureInPicture
      />
      {showBadge && (
        <span className="smart-video__badge" aria-hidden="true">
          <i />
          {badgeText}
        </span>
      )}
    </div>
  );
}
