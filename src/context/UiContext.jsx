import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import en from '../i18n/en';
import ar from '../i18n/ar';

/**
 * Small, dependency-free UI context that owns:
 *   - language (en / ar) with RTL/LTR + persistence
 *   - colour theme ('warm' = original, 'blue' = Blue & Black) + persistence
 * The initial values are mirrored by a tiny inline script in index.html so the page never
 * flashes the wrong theme or direction before React mounts.
 */

const DICTS = { en, ar };
const LANG_KEY = 'oy-lang';
const THEME_KEY = 'oy-theme';
const LANGS = ['en', 'ar'];
const THEMES = ['warm', 'blue'];

const UiContext = createContext(null);

function readStorage(key) {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* private mode / storage disabled - the UI still switches for this visit */
  }
}

function initialLang() {
  if (typeof document === 'undefined') return 'en';
  const fromDom = document.documentElement.lang === 'ar' ? 'ar' : null;
  const stored = readStorage(LANG_KEY);
  if (LANGS.includes(stored)) return stored;
  if (fromDom) return fromDom;
  return 'en';
}

function initialTheme() {
  if (typeof document === 'undefined') return 'warm';
  const fromDom = document.documentElement.getAttribute('data-theme');
  const stored = readStorage(THEME_KEY);
  if (THEMES.includes(stored)) return stored;
  return fromDom === 'blue' ? 'blue' : 'warm';
}

function interpolate(template, vars) {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name) => (name in vars ? String(vars[name]) : match));
}

export function UiProvider({ children }) {
  const [lang, setLangState] = useState(initialLang);
  const [theme, setThemeState] = useState(initialTheme);
  const themeTimer = useRef(0);

  const applyLang = useCallback((next) => {
    const root = document.documentElement;
    root.lang = next;
    root.dir = next === 'ar' ? 'rtl' : 'ltr';
    root.setAttribute('data-lang', next);
    writeStorage(LANG_KEY, next);
  }, []);

  useEffect(() => {
    applyLang(lang);
  }, [lang, applyLang]);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    writeStorage(THEME_KEY, theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'blue' ? '#03060d' : '#0b0608');
  }, [theme]);

  const setLang = useCallback((next) => {
    if (!LANGS.includes(next)) return;
    setLangState(next);
  }, []);

  const toggleLang = useCallback(() => {
    setLangState((current) => (current === 'ar' ? 'en' : 'ar'));
  }, []);

  const setTheme = useCallback((next) => {
    if (!THEMES.includes(next)) return;
    const root = document.documentElement;
    // Briefly enable colour transitions only while switching (not on first paint).
    root.classList.add('theme-switching');
    window.clearTimeout(themeTimer.current);
    themeTimer.current = window.setTimeout(() => root.classList.remove('theme-switching'), 700);
    setThemeState(next);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((current) => {
      const next = current === 'blue' ? 'warm' : 'blue';
      const root = document.documentElement;
      root.classList.add('theme-switching');
      window.clearTimeout(themeTimer.current);
      themeTimer.current = window.setTimeout(() => root.classList.remove('theme-switching'), 700);
      return next;
    });
  }, []);

  useEffect(
    () => () => {
      window.clearTimeout(themeTimer.current);
    },
    [],
  );

  const value = useMemo(() => {
    const dict = DICTS[lang] || DICTS.en;
    const t = (key, vars) => {
      const raw = dict[key];
      if (raw === undefined) return typeof en[key] === 'string' ? interpolate(en[key], vars) : key;
      return interpolate(raw, vars);
    };
    return {
      lang,
      isRtl: lang === 'ar',
      theme,
      isBlue: theme === 'blue',
      setLang,
      toggleLang,
      setTheme,
      toggleTheme,
      t,
    };
  }, [lang, theme, setLang, toggleLang, setTheme, toggleTheme]);

  return <UiContext.Provider value={value}>{children}</UiContext.Provider>;
}

export function useUi() {
  const context = useContext(UiContext);
  if (!context) throw new Error('useUi must be used inside a UiProvider');
  return context;
}
