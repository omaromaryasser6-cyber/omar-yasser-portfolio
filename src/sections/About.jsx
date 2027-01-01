import { useEffect, useRef, useState } from 'react';
import { Award, Clapperboard, Sparkles } from 'lucide-react';
import Reveal from '../components/ui/Reveal';
import { SOFTWARE } from '../components/ui/SoftwareIcons';
import usePrefersReducedMotion from '../hooks/usePrefersReducedMotion';
import { resolveMediaUrl } from '../lib/media';

const PROFILE_IMG = '/assets/images/profile/omar.webp';

/** Count-up that starts when the number scrolls into view. */
function CountUp({ to = 3, suffix = '+' }) {
  const ref = useRef(null);
  const reduced = usePrefersReducedMotion();
  const [value, setValue] = useState(reduced ? to : 0);

  useEffect(() => {
    if (reduced) {
      setValue(to);
      return undefined;
    }
    const node = ref.current;
    if (!node) return undefined;
    let raf = 0;
    let started = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting || started) return;
        started = true;
        const duration = 1100;
        const t0 = performance.now();
        const tick = (now) => {
          const p = Math.min(1, (now - t0) / duration);
          const eased = 1 - Math.pow(1 - p, 3);
          setValue(Math.round(eased * to));
          if (p < 1) raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      },
      { threshold: 0.5 },
    );
    observer.observe(node);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [to, reduced]);

  return (
    <strong ref={ref} className="ab2__years-num">
      {value}
      <span>{suffix}</span>
    </strong>
  );
}

export default function About() {
  return (
    <section id="about" className="section about ab2" aria-labelledby="about-title">
      <div className="container ab2__inner">
        {/* ---------------- Visual ---------------- */}
        <Reveal className="ab2__visual" y={44}>
          <div className="ab2__frame">
            <span className="ab2__glow" aria-hidden="true" />
            <span className="ab2__ring ab2__ring--one" aria-hidden="true" />
            <span className="ab2__ring ab2__ring--two" aria-hidden="true" />

            <div className="ab2__portrait">
              <img
                src={resolveMediaUrl(PROFILE_IMG)}
                alt="Omar Yasser — Video Editor & Motion Graphics Designer"
                width="560"
                height="560"
                loading="lazy"
                decoding="async"
              />
              <span className="ab2__portrait-tint" aria-hidden="true" />
            </div>

            <div className="ab2__years">
              <CountUp to={3} suffix="+" />
              <span className="ab2__years-label">
                Years of
                <br />
                Experience
              </span>
            </div>

            <span className="ab2__stamp" aria-hidden="true">
              OY<span>.</span>
            </span>
          </div>
        </Reveal>

        {/* ---------------- Copy ---------------- */}
        <div className="ab2__copy">
          <Reveal as="p" className="section-label">
            <span>05</span> About Me
          </Reveal>

          <Reveal as="h2" id="about-title" className="section-title ab2__title" delay={0.05}>
            Omar <span className="serif gradient-text">Yasser</span>
          </Reveal>

          <Reveal className="ab2__role" delay={0.1}>
            <Clapperboard size={16} aria-hidden="true" />
            Video Editor &amp; Motion Graphics Designer
          </Reveal>

          <Reveal as="p" className="ab2__text" delay={0.14}>
            I&apos;m Omar Yasser, a passionate Video Editor and Motion Graphics Designer with{' '}
            <strong>3 years of experience</strong> creating engaging visual content.
          </Reveal>

          <Reveal as="p" className="ab2__text" delay={0.18}>
            I specialize in transforming ideas into professional videos through creative editing,
            motion graphics, storytelling, and attention to detail.
          </Reveal>

          <Reveal as="p" className="ab2__text ab2__text--muted" delay={0.22}>
            My goal is to deliver high-quality visual content that captures attention and
            communicates the intended message.
          </Reveal>

          {/* Software skills */}
          <Reveal className="ab2__skills-head" delay={0.26}>
            <Sparkles size={15} aria-hidden="true" />
            <span>Software I use every day</span>
          </Reveal>

          <div className="ab2__skills">
            {SOFTWARE.map(({ id, name, note, Icon }, index) => (
              <Reveal key={id} className="ab2__skill" delay={0.3 + index * 0.08} y={18}>
                <Icon size={34} />
                <span className="ab2__skill-meta">
                  <strong>{name}</strong>
                  <small>{note}</small>
                </span>
              </Reveal>
            ))}
          </div>

          <Reveal className="ab2__badges" delay={0.5}>
            <span className="ab2__badge">
              <Award size={14} aria-hidden="true" /> Story-first editing
            </span>
            <span className="ab2__badge">Motion graphics</span>
            <span className="ab2__badge">Sound &amp; pacing</span>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
