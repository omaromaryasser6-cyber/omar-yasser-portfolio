import { ArrowUpRight, Phone } from 'lucide-react';
import SplitHeading from '../components/ui/SplitHeading';
import Reveal from '../components/ui/Reveal';
import MagneticButton from '../components/ui/MagneticButton';
import { WhatsAppIcon, SOCIAL_ICONS } from '../components/ui/BrandIcons';
import { CONTACT } from '../data/site';
import { useUi } from '../context/UiContext';

export default function Contact() {
  const { t, lang } = useUi();
  return (
    <section id="contact" className="section contact" aria-labelledby="contact-title">
      <div className="contact__bg" aria-hidden="true">
        <span className="contact__glow contact__glow--one" />
        <span className="contact__glow contact__glow--two" />
        <span className="contact__watermark">{t('contact.watermark')}</span>
      </div>

      <div className="container contact__inner">
        <Reveal as="p" className="section-label">
          <span>07</span> {t('contact.label')}
        </Reveal>

        <div className="contact__headline">
          <SplitHeading
            key={`contact-title-${lang}`}
            as="h2"
            id="contact-title"
            className="contact__title"
            parts={[{ text: t('contact.title1') }, { br: true }, { text: t('contact.title2') }]}
            mode="words"
            stagger={0.075}
          />
          <SplitHeading
            key={`contact-accent-${lang}`}
            as="p"
            className="contact__title contact__title--accent"
            parts={[
              { text: t('contact.accent1') },
              { br: true },
              { text: t('contact.accent2') },
              { br: true },
              { text: t('contact.accent3'), className: 'serif gradient-text' },
            ]}
            mode="words"
            stagger={0.07}
            delay={0.12}
          />
        </div>

        <div className="contact__grid">
          <Reveal className="contact__intro" delay={0.08}>
            <p className="contact__lead">{t('contact.lead')}</p>

            <div className="contact__actions">
              <MagneticButton
                href={CONTACT.whatsapp.url}
                variant="primary"
                icon={<WhatsAppIcon size={18} />}
                iconPosition="left"
                strength={0.18}
              >
                {t('contact.whatsapp')}
              </MagneticButton>
              <MagneticButton
                href={`tel:${CONTACT.phones[0].tel}`}
                variant="ghost"
                icon={<Phone size={16} />}
                iconPosition="left"
                strength={0.18}
              >
                {t('contact.call')}
              </MagneticButton>
            </div>

            <div className="contact__socials" aria-label={t('contact.socialsAria')}>
              {CONTACT.socials.map((social) => {
                const Icon = SOCIAL_ICONS[social.id];
                return (
                  <a
                    key={social.id}
                    className="contact__social"
                    href={social.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-cursor="hover"
                  >
                    <span className="contact__social-icon" aria-hidden="true">
                      <Icon size={18} />
                    </span>
                    <span className="contact__social-text">
                      <small>{t('contact.follow')}</small>
                      <strong>{social.label}</strong>
                    </span>
                    <ArrowUpRight size={16} className="contact__social-arrow" aria-hidden="true" />
                  </a>
                );
              })}
            </div>
          </Reveal>

          <Reveal className="contact__board" delay={0.16}>
            <div className="contact__board-head">
              <span>{t('contact.direct')}</span>
              <span className="contact__open">
                <i aria-hidden="true" /> {t('contact.open')}
              </span>
            </div>

            {CONTACT.phones.map((phone, index) => (
              <div className="contact__row" key={phone.tel}>
                <span className="contact__row-icon" aria-hidden="true">
                  <Phone size={18} />
                </span>
                <div className="contact__row-text">
                  <small>
                    {t('contact.phone')} {String(index + 1).padStart(2, '0')}
                  </small>
                  <a href={`tel:${phone.tel}`}>{phone.display}</a>
                </div>
                <a className="contact__call" href={`tel:${phone.tel}`} data-cursor="hover">
                  {t('contact.callNow')} <ArrowUpRight size={15} />
                </a>
              </div>
            ))}

            <div className="contact__row contact__row--whatsapp">
              <span className="contact__row-icon" aria-hidden="true">
                <WhatsAppIcon size={18} />
              </span>
              <div className="contact__row-text">
                <small>{t('contact.whatsappLabel')}</small>
                <a href={CONTACT.whatsapp.url} target="_blank" rel="noopener noreferrer">
                  {CONTACT.whatsapp.display}
                </a>
              </div>
              <a
                className="contact__call contact__call--whatsapp"
                href={CONTACT.whatsapp.url}
                target="_blank"
                rel="noopener noreferrer"
                data-cursor="hover"
              >
                {t('contact.message')} <ArrowUpRight size={15} />
              </a>
            </div>

            <p className="contact__board-note">{t('contact.note')}</p>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
