import { ArrowUp } from 'lucide-react';
import { NAV_LINKS, CONTACT } from '../data/site';
import { useUi } from '../context/UiContext';
import { scrollToHash } from '../lib/smoothScroll';
import { SOCIAL_ICONS } from './ui/BrandIcons';

export default function Footer() {
  const { t } = useUi();
  const handleClick = (event, href) => {
    event.preventDefault();
    scrollToHash(href);
  };

  return (
    <footer className="footer">
      <div className="container footer__inner">
        <div className="footer__brand">
          <a href="#home" className="footer__logo" onClick={(event) => handleClick(event, '#home')}>
            OY<span>.</span>
          </a>
          <p>
            Omar Yasser
            <br />
            {t('footer.role')}
          </p>
        </div>

        <nav className="footer__nav" aria-label={t('footer.navAria')}>
          {NAV_LINKS.map((link) => (
            <a key={link.href} href={link.href} onClick={(event) => handleClick(event, link.href)}>
              {t(link.labelKey)}
            </a>
          ))}
        </nav>

        <div className="footer__side">
          <div className="footer__socials">
            {CONTACT.socials.map((social) => {
              const Icon = SOCIAL_ICONS[social.id];
              return (
                <a
                  key={social.id}
                  href={social.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={social.label}
                  data-cursor="hover"
                >
                  <Icon size={17} />
                </a>
              );
            })}
          </div>
          <button
            type="button"
            className="footer__top"
            onClick={() => scrollToHash('#home')}
            aria-label={t('footer.backTop')}
            data-cursor="hover"
          >
            {t('footer.backTop')} <ArrowUp size={15} />
          </button>
        </div>
      </div>

      <div className="container footer__bottom">
        <span>© {new Date().getFullYear()} {t('footer.rights')}</span>
        <span>{t('footer.tagline')}</span>
      </div>
    </footer>
  );
}
