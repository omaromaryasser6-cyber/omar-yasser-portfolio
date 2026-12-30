import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, Pause, Play, Volume2, VolumeX, X } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { gsap } from '../lib/gsap';
import { setScrollLock } from '../lib/smoothScroll';
import { pauseAllVideos, pauseOtherVideos, registerVideo, unregisterVideo } from '../lib/videoManager';
import usePrefersReducedMotion from '../hooks/usePrefersReducedMotion';
import { formatTime } from '../lib/format';
import { resolveMediaUrl } from '../lib/media';
import { useUi } from '../context/UiContext';

export default function VideoModal() {
  const { active, closeVideo } = usePlayer();
  const { t } = useUi();
  const [item, setItem] = useState(null);
  const [open, setOpen] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [canFullscreen, setCanFullscreen] = useState(false);
  const reduced = usePrefersReducedMotion();

  const rootRef = useRef(null);
  const backdropRef = useRef(null);
  const shellRef = useRef(null);
  const stageRef = useRef(null);
  const videoRef = useRef(null);
  const closeRef = useRef(null);
  const previousFocusRef = useRef(null);
  const autoplayAttempted = useRef(false);

  // Open with the new item; when the context clears, play the exit animation first.
  useEffect(() => {
    if (active) {
      setItem(active);
      setOpen(true);
      setCurrentTime(0);
      setDuration(active.durationSeconds || 0);
      setPlaying(false);
      setMuted(false);
      autoplayAttempted.current = false;
    } else {
      setOpen(false);
    }
  }, [active]);

  // Unmount only after the closing transition has finished.
  useEffect(() => {
    if (open || !item) return undefined;
    const timer = window.setTimeout(() => setItem(null), 380);
    return () => window.clearTimeout(timer);
  }, [open, item]);

  // Lock page scroll, pause previews, move focus into the dialog, restore it on close.
  useEffect(() => {
    if (!open) return undefined;
    previousFocusRef.current = document.activeElement;
    setScrollLock(true);
    pauseAllVideos();
    const focusTimer = window.setTimeout(() => closeRef.current?.focus({ preventScroll: true }), 80);

    return () => {
      window.clearTimeout(focusTimer);
      setScrollLock(false);
      const previous = previousFocusRef.current;
      if (previous && typeof previous.focus === 'function') {
        previous.focus({ preventScroll: true });
      }
    };
  }, [open]);

  // Register the modal video in the single-playback manager.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !item) return undefined;
    registerVideo(video);
    return () => unregisterVideo(video);
  }, [item]);

  useEffect(() => {
    setCanFullscreen(
      Boolean(document.fullscreenEnabled || 'webkitEnterFullscreen' in HTMLVideoElement.prototype),
    );
    const onFullscreenChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  // Start playback as soon as the dialog opens. If sound is blocked, fall back to muted.
  useEffect(() => {
    if (!open || !item) return undefined;
    const video = videoRef.current;
    if (!video) return undefined;
    autoplayAttempted.current = false;

    const attempt = async () => {
      if (autoplayAttempted.current) return;
      autoplayAttempted.current = true;
      try {
        video.muted = false;
        await video.play();
      } catch {
        try {
          video.muted = true;
          setMuted(true);
          await video.play();
        } catch {
          setPlaying(false);
        }
      }
    };

    const raf = window.requestAnimationFrame(attempt);
    return () => window.cancelAnimationFrame(raf);
  }, [open, item]);

  // Stop sound immediately when the dialog starts closing.
  useEffect(() => {
    if (!active && videoRef.current) videoRef.current.pause();
  }, [active]);

  // Smooth opening and closing transitions.
  useLayoutEffect(() => {
    if (!item) return undefined;
    const root = rootRef.current;
    const backdrop = backdropRef.current;
    const shell = shellRef.current;
    if (!root || !backdrop || !shell) return undefined;

    const ctx = gsap.context(() => {
      if (reduced) {
        gsap.set([backdrop, shell], { opacity: open ? 1 : 0, y: 0, scale: 1 });
        return;
      }
      if (open) {
        gsap.fromTo(backdrop, { opacity: 0 }, { opacity: 1, duration: 0.45, ease: 'power2.out' });
        gsap.fromTo(
          shell,
          { opacity: 0, y: 44, scale: 0.96 },
          { opacity: 1, y: 0, scale: 1, duration: 0.7, ease: 'power3.out' },
        );
      } else {
        gsap.to(backdrop, { opacity: 0, duration: 0.32, ease: 'power2.in' });
        gsap.to(shell, { opacity: 0, y: 26, scale: 0.97, duration: 0.32, ease: 'power2.in' });
      }
    }, root);

    return () => ctx.revert();
  }, [open, item, reduced]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => {});
    } else {
      video.pause();
    }
  }, []);

  const seekBy = useCallback((delta) => {
    const video = videoRef.current;
    if (!video) return;
    const max = Number.isFinite(video.duration) ? video.duration : 0;
    video.currentTime = Math.min(max, Math.max(0, video.currentTime + delta));
  }, []);

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setMuted(video.muted);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const stage = stageRef.current;
    const video = videoRef.current;
    if (!stage) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (stage.requestFullscreen) {
        await stage.requestFullscreen();
      } else if (video && typeof video.webkitEnterFullscreen === 'function') {
        video.webkitEnterFullscreen();
      }
    } catch {
      /* Fullscreen can be rejected by the browser; the inline player still works. */
    }
  }, []);

  // Keyboard controls: Esc, Space, arrows, M, F and a simple Tab focus trap.
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      const target = event.target;
      const onRoot = target === rootRef.current || target === stageRef.current || target === videoRef.current;

      if (event.key === 'Escape') {
        event.preventDefault();
        closeVideo();
        return;
      }
      if (event.key === ' ' && onRoot) {
        event.preventDefault();
        togglePlay();
        return;
      }
      // Arrow keys seek anywhere in the dialog except on the slider itself,
      // which already handles arrow keys natively.
      const onRange = target instanceof HTMLInputElement && target.type === 'range';
      if ((event.key === 'ArrowRight' || event.key === 'ArrowLeft') && !onRange) {
        event.preventDefault();
        seekBy(event.key === 'ArrowRight' ? 5 : -5);
        return;
      }
      if ((event.key === 'm' || event.key === 'M') && !event.ctrlKey && !event.metaKey) {
        toggleMute();
        return;
      }
      if ((event.key === 'f' || event.key === 'F') && !event.ctrlKey && !event.metaKey) {
        toggleFullscreen();
        return;
      }
      if (event.key === 'Tab' && shellRef.current) {
        const focusable = Array.from(
          shellRef.current.querySelectorAll(
            'button:not([disabled]), input:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => el.offsetParent !== null);
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, closeVideo, togglePlay, seekBy, toggleMute, toggleFullscreen]);

  if (!item) return null;

  const progress = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const isPortrait = item.orientation === 'portrait';

  const handleSeek = (event) => {
    const video = videoRef.current;
    const value = Number(event.target.value);
    if (video) video.currentTime = value;
    setCurrentTime(value);
  };

  const handleBackdropPointerDown = (event) => {
    if (event.target === event.currentTarget || event.target === backdropRef.current) {
      closeVideo();
    }
  };

  return (
    <div
      ref={rootRef}
      className={`modal ${open ? 'is-open' : ''} modal--${item.orientation}`}
      role="dialog"
      aria-modal="true"
      aria-label={`${item.title} ${t('modal.playerAria')}`}
      onPointerDown={handleBackdropPointerDown}
    >
      <div ref={backdropRef} className="modal__backdrop" aria-hidden="true" />

      <div ref={shellRef} className="modal__shell">
        <button
          ref={closeRef}
          type="button"
          className="modal__close"
          onClick={closeVideo}
          aria-label={t('modal.close')}
          data-cursor="hover"
        >
          <X size={20} />
        </button>

        <div
          ref={stageRef}
          className={`modal__stage ${isPortrait ? 'modal__stage--portrait' : 'modal__stage--landscape'}`}
          tabIndex={-1}
        >
          <video
            ref={videoRef}
            className="modal__video"
            src={resolveMediaUrl(item.video)}
            poster={resolveMediaUrl(item.poster)}
            preload="auto"
            playsInline
            onClick={togglePlay}
            onLoadedMetadata={(event) => {
              const value = event.currentTarget.duration;
              setDuration(Number.isFinite(value) && value > 0 ? value : item.durationSeconds || 0);
            }}
            onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
            onPlay={(event) => {
              pauseOtherVideos(event.currentTarget);
              setPlaying(true);
            }}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onVolumeChange={(event) => setMuted(event.currentTarget.muted)}
          />

          <div className="modal__controls" onPointerDown={(event) => event.stopPropagation()}>
            <button
              type="button"
              className="modal__ctrl modal__ctrl--play"
              onClick={togglePlay}
              aria-label={playing ? t('modal.pause') : t('modal.play')}
              data-cursor="hover"
            >
              {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
            </button>

            <span className="modal__time" aria-hidden="true">
              {formatTime(currentTime)}
            </span>

            <input
              className="modal__range"
              type="range"
              min="0"
              max={duration || 0}
              step="0.01"
              value={Math.min(currentTime, duration || 0)}
              onChange={handleSeek}
              aria-label={t('modal.seek')}
              style={{ '--progress': `${progress}%` }}
            />

            <span className="modal__time modal__time--total" aria-hidden="true">
              {formatTime(duration)}
            </span>

            <button
              type="button"
              className="modal__ctrl"
              onClick={toggleMute}
              aria-label={muted ? t('modal.unmute') : t('modal.mute')}
              data-cursor="hover"
            >
              {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
            </button>

            {canFullscreen && (
              <button
                type="button"
                className="modal__ctrl"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? t('modal.exitFullscreen') : t('modal.fullscreen')}
                data-cursor="hover"
              >
                {isFullscreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
              </button>
            )}
          </div>
        </div>

        <aside className="modal__info">
          <span className="modal__eyebrow">
            {item.category && t(`cat.${item.category}`) !== `cat.${item.category}` ? t(`cat.${item.category}`) : item.categoryLabel}
          </span>
          <h2 className="modal__title">{item.title}</h2>
          <p className="modal__desc">{item.description}</p>

          <div className="modal__tags">
            {item.tags?.map((tag) => (
              <span key={tag}>{tag}</span>
            ))}
          </div>

          {item.isPlaceholder && (
            <p className="modal__note">
              <strong>{t('modal.placeholderStrong')}</strong> {t('modal.placeholderBody')}
            </p>
          )}

          <p className="modal__hint">
            <span>{t('modal.hintSpace')}</span> {t('modal.hintPlay')} <span>← →</span> {t('modal.hintArrows')}{' '}
            <span>{t('modal.hintM')}</span> {t('modal.mute')} <span>Esc</span> {t('modal.hintEsc')}
          </p>
        </aside>
      </div>
    </div>
  );
}
