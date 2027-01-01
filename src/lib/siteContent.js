import { useEffect, useState } from 'react';
import { supabase } from './supabase';

/**
 * Public read-only access to admin-managed site content:
 *   - app_settings['hero_video']  → cinematic hero background video + poster
 *   - testimonials                → real client feedback screenshots
 *
 * Every call is safe for anonymous visitors (RLS only exposes public rows).
 * When Supabase is not configured or a request fails, callers receive null/[]
 * and render their designed fallback instead of breaking the page.
 */

export async function fetchHeroVideoSetting() {
  if (!supabase) return null;
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('value,updated_at')
      .eq('key', 'hero_video')
      .maybeSingle();
    if (error) throw error;
    const value = data?.value;
    if (!value || typeof value !== 'object') return null;
    const videoUrl = String(value.video_url || '').trim();
    if (!videoUrl) return null;
    return {
      videoUrl,
      posterUrl: String(value.poster_url || '').trim() || '',
      updatedAt: data.updated_at || value.updated_at || null,
    };
  } catch {
    return null;
  }
}

export async function fetchTestimonials() {
  if (!supabase) return [];
  try {
    const { data, error } = await supabase
      .from('testimonials')
      .select('id,image_url,caption,sort_order')
      .eq('is_visible', true)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });
    if (error) throw error;
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

/** Hero video setting, loaded once on mount. */
export function useHeroVideo() {
  const [hero, setHero] = useState(null);
  useEffect(() => {
    let alive = true;
    fetchHeroVideoSetting().then((value) => {
      if (alive) setHero(value);
    });
    return () => {
      alive = false;
    };
  }, []);
  return hero;
}

/** Visible testimonials, ordered by the admin's sort_order. */
export function useTestimonials() {
  const [testimonials, setTestimonials] = useState([]);
  useEffect(() => {
    let alive = true;
    fetchTestimonials().then((rows) => {
      if (alive) setTestimonials(rows);
    });
    return () => {
      alive = false;
    };
  }, []);
  return testimonials;
}
