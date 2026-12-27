import { ArrowUpRight, Phone } from 'lucide-react';
import SplitHeading from '../components/ui/SplitHeading';
import Reveal from '../components/ui/Reveal';
import MagneticButton from '../components/ui/MagneticButton';
import { WhatsAppIcon, SOCIAL_ICONS } from '../components/ui/BrandIcons';
import { CONTACT } from '../data/site';

export default function Contact() {
  return (
    <section id="contact" className="section contact" aria-labelledby="contact-title">
      <div className="contact__bg" aria-hidden="true">
        <span className="contact__glow contact__glow--one" />
        <span className="contact__glow contact__glow--two" />
        <span className="contact__watermark">LET&apos;S TALK</span>
      </div>

      <div className="container contact__inner">
        <Reveal as="p" className="section-label">
          <span>07</span> Contact
        </Reveal>

        <div className="contact__headline">
          <SplitHeading
            as="h2"
            id="contact-title"
            className="contact__title"
            parts={[{ text: 'HAVE A PROJECT' }, { br: true }, { text: 'IN MIND?' }]}
            mode="words"
            stagger={0.075}
          />
          <SplitHeading
            as="p"
            className="contact__title contact__title--accent"
            parts={[
              { text: "LET'S CREATE" },
              { br: true },
              { text: 'SOMETHING' },
              { br: true },
              { text: 'unforgettable.', className: 'serif gradient-text' },
            ]}
            mode="words"
            stagger={0.07}
            delay={0.12}
          />
        </div>

        <div className="contact__grid">
          <Reveal className="contact__intro" delay={0.08}>
            <p className="contact__lead">
              Tell me what you&apos;re imagining. Whether it&apos;s a reel, a commercial, a promo or a story that needs
              the right rhythm — let&apos;s make it land.
            </p>

            <div className="contact__actions">
              <MagneticButton
                href={CONTACT.whatsapp.url}
                variant="primary"
                icon={<WhatsAppIcon size={18} />}
                iconPosition="left"
                strength={0.18}
              >
                Chat on WhatsApp
              </MagneticButton>
              <MagneticButton
                href={`tel:${CONTACT.phones[0].tel}`}
                variant="ghost"
                icon={<Phone size={16} />}
                iconPosition="left"
                strength={0.18}
              >
                Call 0114 095 2597
              </MagneticButton>
            </div>

            <div className="contact__socials" aria-label="Social media">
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
                      <small>Follow on</small>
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
              <span>Direct lines</span>
              <span className="contact__open">
                <i aria-hidden="true" /> Open for projects
              </span>
            </div>

            {CONTACT.phones.map((phone, index) => (
              <div className="contact__row" key={phone.tel}>
                <span className="contact__row-icon" aria-hidden="true">
                  <Phone size={18} />
                </span>
                <div className="contact__row-text">
                  <small>Phone {String(index + 1).padStart(2, '0')}</small>
                  <a href={`tel:${phone.tel}`}>{phone.display}</a>
                </div>
                <a className="contact__call" href={`tel:${phone.tel}`} data-cursor="hover">
                  Call now <ArrowUpRight size={15} />
                </a>
              </div>
            ))}

            <div className="contact__row contact__row--whatsapp">
              <span className="contact__row-icon" aria-hidden="true">
                <WhatsAppIcon size={18} />
              </span>
              <div className="contact__row-text">
                <small>WhatsApp</small>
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
                Message <ArrowUpRight size={15} />
              </a>
            </div>

            <p className="contact__board-note">
              Tap a number to call directly, or send a message on WhatsApp with a quick idea of your project, your
              timeline and where the video will live.
            </p>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
