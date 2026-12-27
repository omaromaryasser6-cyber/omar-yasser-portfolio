import { supabase } from '../../lib/supabase';

/**
 * Data-access helpers for the admin dashboard.
 * Every call here goes straight to Supabase and is enforced by Row Level Security —
 * the UI never assumes it has rights the database has not granted.
 */

/** Turn Postgres / PostgREST / network errors into actionable sentences. */
export function describeError(error, fallback = 'Something went wrong.') {
  if (!error) return fallback;
  const code = error.code || '';
  const message = error.message || '';

  if (code === '42P01' || code === 'PGRST205' || /relation .* does not exist|Could not find the table/i.test(message)) {
    return 'The database tables are missing. Run supabase/schema.sql and supabase/seed.sql in the Supabase SQL Editor first.';
  }
  if (code === '42501' || /row-level security|permission denied|not authorized/i.test(message)) {
    return 'Your account is not allowed to perform this action. Make sure it is listed in public.admin_users.';
  }
  if (code === '23505') return 'A project with this ID already exists.';
  if (code === '23514') return 'Some of the values are not valid (check the category, title and orientation).';
  if (/Failed to fetch|NetworkError|Load failed|fetch failed/i.test(message)) {
    return 'Could not reach Supabase. Check your internet connection and the VITE_SUPABASE_URL value.';
  }
  if (/Invalid login credentials/i.test(message)) return 'Incorrect email or password.';
  if (/Email not confirmed/i.test(message)) return 'This email is not confirmed yet. Confirm the user in Supabase → Authentication → Users.';
  if (/rate limit|too many/i.test(message)) return 'Too many attempts. Please wait a minute and try again.';
  return message || fallback;
}

/** True only when the signed-in user has a row in public.admin_users. */
export async function checkIsAdmin(userId) {
  const { data, error } = await supabase.from('admin_users').select('user_id').eq('user_id', userId).limit(1);
  if (error) throw new Error(describeError(error, 'Could not verify admin access.'));
  return Array.isArray(data) && data.length > 0;
}

/** Every project, drafts included (RLS returns all rows to admins only). */
export async function listAllProjects() {
  const { data, error } = await supabase
    .from('projects')
    .select('*')
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) throw new Error(describeError(error, 'Could not load projects.'));
  return data || [];
}

export async function insertProject(row) {
  const { data, error } = await supabase.from('projects').insert(row).select('*').single();
  if (error) throw new Error(describeError(error, 'Could not save the project.'));
  return data;
}

export async function updateProjectRow(id, patch) {
  const { data, error } = await supabase.from('projects').update(patch).eq('id', id).select('*').single();
  if (error) throw new Error(describeError(error, 'Could not update the project.'));
  return data;
}

export async function deleteProjectRow(id) {
  const { error } = await supabase.from('projects').delete().eq('id', id);
  if (error) throw new Error(describeError(error, 'Could not delete the project.'));
}

/** Atomic reorder — p_mode: 'portfolio' (sort_order) or 'reels' (reels_order). */
export async function reorderProjects(ids, mode) {
  const { error } = await supabase.rpc('reorder_projects', { p_ids: ids, p_mode: mode });
  if (error) throw new Error(describeError(error, 'Could not save the new order.'));
}

/** Best-effort removal of uploaded files from a Storage bucket. */
export async function removeStorageObjects(bucket, paths) {
  const list = (paths || []).filter(Boolean);
  if (!list.length) return;
  const { error } = await supabase.storage.from(bucket).remove(list);
  if (error) throw new Error(describeError(error, 'Could not delete the uploaded files.'));
}
