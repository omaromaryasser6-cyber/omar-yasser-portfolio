import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { STATIC_NORMALISED, mapDbProject, pickMotion, pickReels } from '../lib/projectMapper';
import { ScrollTrigger } from '../lib/gsap';

/**
 * Live projects context.
 *
 * - When Supabase is configured, published projects are loaded from the database (RLS only
 *   exposes rows where published = true) so anything published from /admin/ shows up here.
 * - When Supabase is not configured, or the very first request fails, the bundled project list
 *   is used so the portfolio keeps working as a purely static site.
 */

const CONFIGURED = Boolean(
  (import.meta.env.VITE_SUPABASE_URL || '').trim() && (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim(),
);

const INITIAL_STATE = CONFIGURED
  ? { phase: 'loading', projects: [], source: 'pending' }
  : { phase: 'ready', projects: STATIC_NORMALISED, source: 'bundled' };

const ProjectsContext = createContext(null);

async function fetchPublishedProjects() {
  // Lazy import: unconfigured builds of the public site never download the Supabase SDK.
  const { supabase } = await import('../lib/supabase');
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 7000);
  try {
    const { data, error } = await supabase
      .from('projects')
      .select('*')
      .eq('published', true)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true })
      .abortSignal(controller.signal);
    if (error) throw error;
    return data ?? [];
  } finally {
    window.clearTimeout(timer);
  }
}

export function ProjectsProvider({ children }) {
  const [state, setState] = useState(INITIAL_STATE);
  const fingerprintRef = useRef('');

  const load = useCallback(async () => {
    if (!CONFIGURED) return;
    try {
      const rows = await fetchPublishedProjects();
      const fingerprint = JSON.stringify(rows);
      if (fingerprint === fingerprintRef.current) return; // nothing changed → keep state identity
      fingerprintRef.current = fingerprint;
      setState({ phase: 'ready', projects: rows.map(mapDbProject), source: 'supabase' });
    } catch (error) {
      if (import.meta.env.DEV) {
        console.warn('[projects] Live projects unavailable — using the bundled list.', error?.message || error);
      }
      // Fall back only when we have nothing live yet; keep live data on transient refresh errors.
      setState((prev) => (prev.source === 'supabase' ? prev : { phase: 'ready', projects: STATIC_NORMALISED, source: 'bundled' }));
    }
  }, []);

  useEffect(() => {
    if (!CONFIGURED) return undefined;
    load();
    // Refresh when the visitor comes back to the tab, so newly published work appears without a hard reload.
    const onVisibility = () => {
      if (document.visibilityState === 'visible') load();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [load]);

  // Re-measure scroll-triggered animations once the live list has rendered.
  useEffect(() => {
    if (state.phase !== 'ready') return undefined;
    const id = window.setTimeout(() => ScrollTrigger.refresh(), 140);
    return () => window.clearTimeout(id);
  }, [state.phase, state.projects]);

  const value = useMemo(() => {
    const projects = state.projects;
    return {
      projects,
      reels: pickReels(projects),
      motion: pickMotion(projects),
      ready: state.phase === 'ready',
      source: state.source,
      getCategoryCount: (categoryId) =>
        categoryId === 'all' ? projects.length : projects.filter((project) => project.category === categoryId).length,
    };
  }, [state]);

  return <ProjectsContext.Provider value={value}>{children}</ProjectsContext.Provider>;
}

export function useProjects() {
  const context = useContext(ProjectsContext);
  if (!context) throw new Error('useProjects must be used inside a ProjectsProvider');
  return context;
}
