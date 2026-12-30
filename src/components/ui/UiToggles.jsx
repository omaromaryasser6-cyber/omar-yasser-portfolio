import { Languages, MoonStar, Sun } from 'lucide-react';
import { useUi } from '../../context/UiContext';

/** Compact language switch (AR ⇄ EN). The label shows the language it switches to. */
export function LanguageToggle({ className = '' }) {
  const { lang, toggleLang, t } = useUi();
  const next = lang === 'ar' ? 'EN' : 'AR';
  return (
    <button
      type="button"
      className={`ui-toggle ui-toggle--lang ${className}`}
      onClick={toggleLang}
      aria-label={t('ui.langSwitch')}
      title={`${t('ui.lang')}: ${lang === 'ar' ? t('ui.toEnglish') : t('ui.toArabic')}`}
      data-cursor="hover"
      data-testid="lang-toggle"
      data-next-lang={next.toLowerCase()}
    >
      <Languages size={14} aria-hidden="true" />
      <span className="ui-toggle__text">{next}</span>
    </button>
  );
}

/** Colour theme switch: original warm theme ⇄ Blue & Black. */
export function ThemeToggle({ className = '' }) {
  const { isBlue, toggleTheme, t } = useUi();
  return (
    <button
      type="button"
      className={`ui-toggle ui-toggle--theme ${isBlue ? 'is-blue' : ''} ${className}`}
      onClick={toggleTheme}
      aria-label={t('ui.themeSwitch')}
      aria-pressed={isBlue}
      title={`${t('ui.theme')}: ${isBlue ? t('ui.themeBlue') : t('ui.themeWarm')}`}
      data-cursor="hover"
      data-testid="theme-toggle"
      data-next-theme={isBlue ? 'warm' : 'blue'}
    >
      <span className="ui-toggle__icons" aria-hidden="true">
        <Sun size={14} className="ui-toggle__icon ui-toggle__icon--sun" />
        <MoonStar size={14} className="ui-toggle__icon ui-toggle__icon--moon" />
      </span>
    </button>
  );
}
