import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowUpRight, Phone } from 'lucide-react';
import { NAV_LINKS, CONTACT } from '../data/site';
import { useUi } from '../context/UiContext';
import { gsap } from '../lib/gsap';
import { scrollToHash, setScrollLock } from '../lib/smoothScroll';
import usePrefersReducedMotion from '../hooks/usePrefersReducedMotion';
import MagneticButton from './ui/MagneticButton';
import { LanguageToggle, ThemeToggle } from './ui/UiToggles';
import { WhatsAppIcon, SOCIAL_ICONS } from './ui/BrandIcons';

export default function Navbar({ introDone }) {
  const [scrolled, setScrolled] = useState(false);
  const [active, setActive] = useState('#home');
  const [menuOpen, setMenuOpen] = useState(false);
  const { t } = useUi();
  const reduced = usePrefersReducedMotion();
  const navRef = useRef(null);
  const progressRef = useRef(null);

  // Entrance after the preloader curtain lifts.
  useLayoutEffect(() => {
    if (!introDone || reduced) return undefined;
    const ctx = gsap.context(() => {
      gsap.fromTo(
        navRef.current,
        { y: -28, opacity: 0 },
        { y: 0, opacity: 1, duration: 0.9, ease: 'power3.out', clearProps: 'transform,opacity' },
      );
    }, navRef);
    return () => ctx.revert();
  }, [introDone, reduced]);

  // Scroll state + top progress bar, batched with requestAnimationFrame.
  useEffect(() => {
    let raf = 0;
    const update = () => {
      raf = 0;
      setScrolled(window.scrollY > 36);
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const progress = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      if (progressRef.current) progressRef.current.style.transform = `scaleX(${progress})`;
    };
    const onScroll = () => {
      if (!raf) raf = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
    };
  }, []);

  // Scroll-spy for the active nav link.
  useEffect(() => {
    const sections = NAV_LINKS.map((link) => document.querySelector(link.href)).filter(Boolean);
    if (!sections.length) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) setActive(`#${entry.target.id}`);
        });
      },
      { rootMargin: '-42% 0px -52% 0px', threshold: 0 },
    );
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  // Lock page scroll while the mobile menu is open, and close on Escape.
  useEffect(() => {
    if (!menuOpen) return undefined;
    setScrollLock(true);
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      setScrollLock(false);
    };
  }, [menuOpen]);

  // Close the mobile menu if the viewport grows into desktop.
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1025px)');
    const onChange = (event) => {
      if (event.matches) setMenuOpen(false);
    };
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  const handleNavClick = (event, href) => {
    event.preventDefault();
    if (menuOpen) {
      setMenuOpen(false);
      setScrollLock(false);
    }
    scrollToHash(href);
  };

  return (
    <>
      <div className="nav-wrap">
        <header ref={navRef} className={`nav ${scrolled ? 'is-scrolled' : ''} ${menuOpen ? 'is-menu-open' : ''}`}>
          <div className="nav__inner">
            <a
              href="#home"
              className="nav__logo"
              onClick={(event) => handleNavClick(event, '#home')}
              aria-label={t('nav.backTop')}
            >
              <span className="nav__logo-mark">
                OY<span>.</span>
              </span>
              <span className="nav__logo-text">
                <strong>OMAR YASSER</strong>
                <small>{t('nav.brandRole')}</small>
              </span>
            </a>

            <nav className="nav__links" aria-label={t('nav.primary')}>
              {NAV_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  className={`nav__link ${active === link.href ? 'is-active' : ''}`}
                  onClick={(event) => handleNavClick(event, link.href)}
                  aria-current={active === link.href ? 'true' : undefined}
                >
                  {t(link.labelKey)}
                </a>
              ))}
            </nav>

            <div className="nav__actions">
              <div className="nav__tools" role="group" aria-label={`${t('ui.lang')} / ${t('ui.theme')}`}>
                <LanguageToggle />
                <ThemeToggle />
              </div>

              <MagneticButton
                href="#contact"
                variant="primary"
                className="nav__cta"
                icon={<ArrowUpRight size={14} />}
                strength={0.14}
              >
                {t('nav.cta')}
              </MagneticButton>

              <button
                type="button"
                className={`nav__burger ${menuOpen ? 'is-open' : ''}`}
                onClick={() => setMenuOpen((value) => !value)}
                aria-label={menuOpen ? t('nav.closeMenu') : t('nav.openMenu')}
                aria-expanded={menuOpen}
                aria-controls="mobile-menu"
                data-cursor="hover"
              >
                <span />
                <span />
              </button>
            </div>
          </div>
          <span className="nav__progress" aria-hidden="true">
            <i ref={progressRef} />
          </span>
        </header>
      </div>

      <div id="mobile-menu" className={`mobile-menu ${menuOpen ? 'is-open' : ''}`} aria-hidden={!menuOpen}>
        <div className="mobile-menu__glow" aria-hidden="true" />
        <nav className="mobile-menu__nav" aria-label={t('nav.mobile')}>
          {NAV_LINKS.map((link, index) => (
            <a
              key={link.href}
              href={link.href}
              className={`mobile-menu__link ${active === link.href ? 'is-active' : ''}`}
              style={{ '--i': index }}
              onClick={(event) => handleNavClick(event, link.href)}
              tabIndex={menuOpen ? 0 : -1}
            >
              <span className="mobile-menu__num">{String(index + 1).padStart(2, '0')}</span>
              <span className="mobile-menu__label">{t(link.labelKey)}</span>
              <ArrowUpRight size={22} aria-hidden="true" />
            </a>
          ))}
        </nav>

        <div className="mobile-menu__foot">
          <div className="mobile-menu__contact">
            <a href={`tel:${CONTACT.phones[0].tel}`} tabIndex={menuOpen ? 0 : -1}>
              <Phone size={15} /> {CONTACT.phones[0].display}
            </a>
            <a href={CONTACT.whatsapp.url} target="_blank" rel="noopener noreferrer" tabIndex={menuOpen ? 0 : -1}>
              <WhatsAppIcon size={15} /> WhatsApp
            </a>
          </div>
          <div className="mobile-menu__socials">
            {CONTACT.socials.map((social) => {
              const Icon = SOCIAL_ICONS[social.id];
              return (
                <a
                  key={social.id}
                  href={social.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={social.label}
                  tabIndex={menuOpen ? 0 : -1}
                >
                  <Icon size={17} />
                </a>
              );
            })}
          </div>
        </div>
      </div>
    </>
  );
}
