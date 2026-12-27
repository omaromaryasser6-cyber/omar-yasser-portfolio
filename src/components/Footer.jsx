import { ArrowUp } from 'lucide-react';
import { NAV_LINKS, CONTACT } from '../data/site';
import { scrollToHash } from '../lib/smoothScroll';
import { SOCIAL_ICONS } from './ui/BrandIcons';

export default function Footer() {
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
            Video Editor &amp; Motion Graphics Designer
          </p>
        </div>

        <nav className="footer__nav" aria-label="Footer">
          {NAV_LINKS.map((link) => (
            <a key={link.href} href={link.href} onClick={(event) => handleClick(event, link.href)}>
              {link.label}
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
            aria-label="Back to top"
            data-cursor="hover"
          >
            Back to top <ArrowUp size={15} />
          </button>
        </div>
      </div>

      <div className="container footer__bottom">
        <span>© {new Date().getFullYear()} Omar Yasser. All rights reserved.</span>
        <span>Every frame has a reason.</span>
      </div>
    </footer>
  );
}
