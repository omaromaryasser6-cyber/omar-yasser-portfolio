import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Quote, X, ZoomIn } from 'lucide-react';
import Reveal from '../components/ui/Reveal';
import { resolveMediaUrl } from '../lib/media';
import { useTestimonials } from '../lib/siteContent';

/**
 * Client feedback screenshots ("What Clients Say").
 *
 * Content is 100% admin-managed (Admin → Testimonials Management). The section renders
 * nothing until at least one real, visible screenshot exists — no placeholder/fake reviews.
 * Every screenshot is shown in FULL inside its card (natural aspect ratio, never cropped, no
 * click required to read it). Clicking a card is optional and opens the larger lightbox with
 * keyboard + swipe-friendly navigation.
 */
export default function Testimonials() {
  const testimonials = useTestimonials();
  const [activeIndex, setActiveIndex] = useState(null);

  const close = useCallback(() => setActiveIndex(null), []);
  const showPrev = useCallback(
    () => setActiveIndex((i) => (i === null ? i : (i - 1 + testimonials.length) % testimonials.length)),
    [testimonials.length],
  );
  const showNext = useCallback(
    () => setActiveIndex((i) => (i === null ? i : (i + 1) % testimonials.length)),
    [testimonials.length],
  );

  // Keyboard controls + scroll lock while the lightbox is open.
  useEffect(() => {
    if (activeIndex === null) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') close();
      if (event.key === 'ArrowLeft') showPrev();
      if (event.key === 'ArrowRight') showNext();
    };
    window.addEventListener('keydown', onKey);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previousOverflow;
    };
  }, [activeIndex, close, showPrev, showNext]);

  if (!testimonials.length) return null;

  const active = activeIndex !== null ? testimonials[activeIndex] : null;

  return (
    <section id="testimonials" className="section tst" aria-labelledby="tst-title">
      <div className="container">
        <Reveal as="p" className="section-label tst__label">
          <span aria-hidden="true">★</span> Client Love
        </Reveal>

        <div className="tst__head">
          <Reveal as="h2" id="tst-title" className="section-title tst__title" delay={0.05}>
            What Clients <span className="serif gradient-text">Say</span>
          </Reveal>
          <Reveal as="p" className="tst__sub" delay={0.12}>
            Real messages from clients and collaborators — screenshots shared with permission.
          </Reveal>
        </div>

        <div className="tst__grid">
          {testimonials.map((item, index) => (
            <Reveal key={item.id} className="tst__cell" delay={0.08 + (index % 3) * 0.08} y={26}>
              <button
                type="button"
                className="tst__card"
                onClick={() => setActiveIndex(index)}
                aria-label={`Open client feedback screenshot${item.caption ? `: ${item.caption}` : ''}`}
                data-cursor="hover"
              >
                <span className="tst__quote" aria-hidden="true">
                  <Quote size={18} />
                </span>
                <span className="tst__media">
                  <img
                    src={resolveMediaUrl(item.image_url)}
                    alt={item.caption || 'Client feedback screenshot'}
                    loading="lazy"
                    decoding="async"
                  />
                  <span className="tst__zoom" aria-hidden="true">
                    <ZoomIn size={16} />
                  </span>
                </span>
                {item.caption ? <span className="tst__caption">{item.caption}</span> : null}
              </button>
            </Reveal>
          ))}
        </div>
      </div>

      {/* ---------------- Lightbox ---------------- */}
      {active && (
        <div
          className="tst-lightbox"
          role="dialog"
          aria-modal="true"
          aria-label="Client feedback image viewer"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) close();
          }}
        >
          <button type="button" className="tst-lightbox__close" onClick={close} aria-label="Close image">
            <X size={22} />
          </button>

          {testimonials.length > 1 && (
            <>
              <button
                type="button"
                className="tst-lightbox__nav tst-lightbox__nav--prev"
                onClick={showPrev}
                aria-label="Previous screenshot"
              >
                <ChevronLeft size={26} />
              </button>
              <button
                type="button"
                className="tst-lightbox__nav tst-lightbox__nav--next"
                onClick={showNext}
                aria-label="Next screenshot"
              >
                <ChevronRight size={26} />
              </button>
            </>
          )}

          <figure className="tst-lightbox__figure">
            <img
              className="tst-lightbox__img"
              src={resolveMediaUrl(active.image_url)}
              alt={active.caption || 'Client feedback screenshot'}
              decoding="async"
            />
            {active.caption ? <figcaption>{active.caption}</figcaption> : null}
            {testimonials.length > 1 && (
              <p className="tst-lightbox__count" aria-live="polite">
                {(activeIndex ?? 0) + 1} / {testimonials.length}
              </p>
            )}
          </figure>
        </div>
      )}
    </section>
  );
}
