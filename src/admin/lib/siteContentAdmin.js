import { supabase } from '../../lib/supabase';
import { describeError } from './adminApi';

/**
 * Admin data-access for site content managed outside the projects table:
 *   • app_settings['hero_video']  → Hero Video Management
 *   • testimonials                → Testimonials Management
 *
 * Every write is additionally enforced by RLS (public.is_admin()) in Postgres.
 */

export const HERO_SETTING_KEY = 'hero_video';
export const SHOWREEL_SETTING_KEY = 'showreel_video';

/* --------------------------------- hero video --------------------------------- */

export async function getHeroVideoSetting() {
  const { data, error } = await supabase
    .from('app_settings')
    .select('key,value,updated_at')
    .eq('key', HERO_SETTING_KEY)
    .maybeSingle();
  if (error) throw new Error(describeError(error, 'Could not load the hero video setting.'));
  const value = data?.value && typeof data.value === 'object' ? data.value : {};
  return { ...value, updated_at: data?.updated_at || value.updated_at || null };
}

export async function saveHeroVideoSetting(value) {
  const { data, error } = await supabase
    .from('app_settings')
    .upsert({ key: HERO_SETTING_KEY, value }, { onConflict: 'key' })
    .select('key,value,updated_at')
    .single();
  if (error) throw new Error(describeError(error, 'Could not publish the hero video.'));
  return data;
}

export async function clearHeroVideoSetting() {
  const { error } = await supabase.from('app_settings').delete().eq('key', HERO_SETTING_KEY);
  if (error) throw new Error(describeError(error, 'Could not reset the hero video.'));
}

/* -------------------------------- showreel video -------------------------------- */

export async function getShowreelSetting() {
  const { data, error } = await supabase
    .from('app_settings')
    .select('key,value,updated_at')
    .eq('key', SHOWREEL_SETTING_KEY)
    .maybeSingle();
  if (error) throw new Error(describeError(error, 'Could not load the showreel setting.'));
  const value = data?.value && typeof data.value === 'object' ? data.value : {};
  return { ...value, updated_at: data?.updated_at || value.updated_at || null };
}

export async function saveShowreelSetting(value) {
  const { data, error } = await supabase
    .from('app_settings')
    .upsert({ key: SHOWREEL_SETTING_KEY, value }, { onConflict: 'key' })
    .select('key,value,updated_at')
    .single();
  if (error) throw new Error(describeError(error, 'Could not publish the showreel video.'));
  return data;
}

export async function clearShowreelSetting() {
  const { error } = await supabase.from('app_settings').delete().eq('key', SHOWREEL_SETTING_KEY);
  if (error) throw new Error(describeError(error, 'Could not reset the showreel video.'));
}

/* -------------------------------- testimonials -------------------------------- */

const TESTIMONIAL_COLUMNS = 'id,image_url,image_path,image_storage,caption,sort_order,is_visible,created_at';

export async function listTestimonialsAdmin() {
  const { data, error } = await supabase
    .from('testimonials')
    .select(TESTIMONIAL_COLUMNS)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) throw new Error(describeError(error, 'Could not load testimonials.'));
  return Array.isArray(data) ? data : [];
}

export async function insertTestimonial(row) {
  const { data, error } = await supabase.from('testimonials').insert(row).select(TESTIMONIAL_COLUMNS).single();
  if (error) throw new Error(describeError(error, 'Could not save the testimonial.'));
  return data;
}

export async function updateTestimonial(id, patch) {
  const { data, error } = await supabase
    .from('testimonials')
    .update(patch)
    .eq('id', id)
    .select(TESTIMONIAL_COLUMNS)
    .single();
  if (error) throw new Error(describeError(error, 'Could not update the testimonial.'));
  return data;
}

export async function deleteTestimonialRow(id) {
  const { error } = await supabase.from('testimonials').delete().eq('id', id);
  if (error) throw new Error(describeError(error, 'Could not delete the testimonial.'));
}

/** Persist a new display order (array of testimonial ids, first = shown first). */
export async function persistTestimonialOrder(orderedIds) {
  const results = await Promise.all(
    orderedIds.map((id, index) => supabase.from('testimonials').update({ sort_order: index }).eq('id', id).select('id')),
  );
  const failed = results.find((result) => result.error);
  if (failed) throw new Error(describeError(failed.error, 'Could not save the new order.'));
}

/** Next free sort_order value (appended at the end of the public list). */
export function nextTestimonialOrder(rows = []) {
  return rows.reduce((max, row) => Math.max(max, Number(row?.sort_order) || 0), -1) + 1;
}
