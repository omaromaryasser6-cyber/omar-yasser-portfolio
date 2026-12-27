import Lenis from 'lenis';
import { gsap, ScrollTrigger } from './gsap';

let lenis = null;
let rafHandler = null;

export function initSmoothScroll() {
  if (lenis) return lenis;

  lenis = new Lenis({
    duration: 1.1,
    easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    smoothWheel: true,
    wheelMultiplier: 0.95,
    touchMultiplier: 1.4,
    syncTouch: false,
  });

  // Dev-only handle so automated checks and console debugging can drive the smooth scroller.
  if (import.meta.env.DEV) window.__lenis = lenis;

  lenis.on('scroll', ScrollTrigger.update);
  rafHandler = (time) => lenis?.raf(time * 1000);
  gsap.ticker.add(rafHandler);
  gsap.ticker.lagSmoothing(0);

  return lenis;
}

export function destroySmoothScroll() {
  if (!lenis) return;
  if (rafHandler) gsap.ticker.remove(rafHandler);
  lenis.destroy();
  lenis = null;
  rafHandler = null;
  if (import.meta.env.DEV) delete window.__lenis;
}

export function getLenis() {
  return lenis;
}

export function scrollToHash(hash, options = {}) {
  const target = hash === '#home' ? document.body : document.querySelector(hash);
  if (!target) return;

  const offset = options.offset ?? -72;
  if (lenis) {
    lenis.start();
    lenis.scrollTo(hash === '#home' ? 0 : target, {
      offset: hash === '#home' ? 0 : offset,
      duration: options.immediate ? 0 : options.duration ?? 1.25,
      immediate: Boolean(options.immediate),
      force: true,
    });
  } else {
    const top = hash === '#home' ? 0 : target.getBoundingClientRect().top + window.scrollY + offset;
    window.scrollTo({ top, behavior: options.immediate ? 'auto' : 'smooth' });
  }
}

export function setScrollLock(locked) {
  if (locked) {
    lenis?.stop();
  } else {
    lenis?.start();
  }
  document.documentElement.classList.toggle('scroll-locked', locked);
}
