import { MoonStar, Sun } from 'lucide-react';
import { useUi } from '../../context/UiContext';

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
