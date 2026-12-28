import SplitHeading from '../components/ui/SplitHeading';
import Reveal from '../components/ui/Reveal';
import { resolveMediaUrl } from '../lib/media';

const FOCUS = ['Storytelling', 'Creative editing', 'Motion design', 'Sound & cinematic presentation'];

export default function About() {
  return (
    <section id="about" className="section about" aria-labelledby="about-title">
      <div className="container about__inner">
        <Reveal className="about__visual" y={44}>
          <div className="about__frame">
            <span className="about__frame-glow" aria-hidden="true" />
            <span className="about__ring about__ring--one" aria-hidden="true" />
            <span className="about__ring about__ring--two" aria-hidden="true" />

            <div className="about__portrait">
              <img
                src={resolveMediaUrl('/assets/images/profile/omar.webp')}
                alt="Omar Yasser standing outdoors among greenery"
                width="288"
                height="288"
                loading="lazy"
                decoding="async"
              />
              <span className="about__portrait-tint" aria-hidden="true" />
            </div>

            <span className="about__badge">
              <i aria-hidden="true" />
              <span>
                <strong>Omar Yasser</strong>
                <small>Video Editor &amp; Motion Designer</small>
              </span>
            </span>

            <span className="about__stamp" aria-hidden="true">
              OY<span>.</span>
            </span>
          </div>
        </Reveal>

        <div className="about__copy">
          <Reveal as="p" className="section-label">
            <span>05</span> About Me
          </Reveal>

          <SplitHeading
            as="h2"
            id="about-title"
            className="section-title about__title"
            parts={[
              { text: 'THE CREATIVE MIND' },
              { br: true },
              { text: 'BEHIND THE ' },
              { text: 'frames.', className: 'serif gradient-text' },
            ]}
            mode="words"
            stagger={0.065}
          />

          <Reveal as="p" className="about__lead" delay={0.08}>
            I&apos;m Omar Yasser, a Video Editor and Motion Graphics Designer passionate about transforming raw
            footage into engaging visual experiences.
          </Reveal>

          <Reveal as="p" className="about__text" delay={0.14}>
            I focus on storytelling, creative editing, motion design, sound design, and cinematic presentation. My
            portfolio brings together commercial edits, social media reels, promotional videos and motion graphics —
            each built around a clear idea, deliberate pacing and a rhythm that keeps viewers watching.
          </Reveal>

          <Reveal className="about__focus" delay={0.2}>
            {FOCUS.map((item, index) => (
              <span key={item}>
                <i aria-hidden="true">{String(index + 1).padStart(2, '0')}</i>
                {item}
              </span>
            ))}
          </Reveal>

          <Reveal className="about__signature" delay={0.26}>
            <span className="serif">Omar Yasser</span>
            <small>Video Editor &amp; Motion Graphics Designer</small>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
