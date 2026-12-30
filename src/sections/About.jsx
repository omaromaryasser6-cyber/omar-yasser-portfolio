import SplitHeading from '../components/ui/SplitHeading';
import Reveal from '../components/ui/Reveal';
import { useUi } from '../context/UiContext';
import { resolveMediaUrl } from '../lib/media';

export default function About() {
  const { t, lang } = useUi();
  const focus = [t('about.focus1'), t('about.focus2'), t('about.focus3'), t('about.focus4')];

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
                alt={t('about.portraitAlt')}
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
                <small>{t('about.badgeRole')}</small>
              </span>
            </span>

            <span className="about__stamp" aria-hidden="true">
              OY<span>.</span>
            </span>
          </div>
        </Reveal>

        <div className="about__copy">
          <Reveal as="p" className="section-label">
            <span>05</span> {t('about.label')}
          </Reveal>

          <SplitHeading
            key={`about-title-${lang}`}
            as="h2"
            id="about-title"
            className="section-title about__title"
            parts={[
              { text: t('about.title1') },
              { br: true },
              { text: t('about.title2') },
              { text: t('about.title3'), className: 'serif gradient-text' },
            ]}
            mode="words"
            stagger={0.065}
          />

          <Reveal as="p" className="about__lead" delay={0.08}>
            {t('about.lead')}
          </Reveal>

          <Reveal as="p" className="about__text" delay={0.14}>
            {t('about.text')}
          </Reveal>

          <Reveal className="about__focus" delay={0.2}>
            {focus.map((item, index) => (
              <span key={item}>
                <i aria-hidden="true">{String(index + 1).padStart(2, '0')}</i>
                {item}
              </span>
            ))}
          </Reveal>

          <Reveal className="about__signature" delay={0.26}>
            <span className="serif">Omar Yasser</span>
            <small>{t('about.role')}</small>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
