import { supabase } from '../../lib/supabase';
import { describeError } from './adminApi';

/**
 * Admin-only data access for visitor contact messages.
 *
 * Every call runs with the signed-in admin's JWT and is guarded by Row Level Security:
 * only accounts listed in public.admin_users can SELECT / UPDATE / DELETE contact_messages.
 * Visitors never use this module — the public form only calls submit_contact_message().
 */

function friendlyMessageError(error, fallback) {
  const text = describeError(error, fallback);
  if (/relation .* does not exist|Could not find the table/i.test(error?.message || '') || error?.code === '42P01' || error?.code === 'PGRST205') {
    return 'The contact_messages table is missing. Run the new SQL migration in Supabase first.';
  }
  return text;
}

/** Newest first. 200 recent messages is plenty for the dashboard; polling keeps it fresh. */
export async function listContactMessages(limit = 200) {
  const { data, error } = await supabase
    .from('contact_messages')
    .select('id,name,email,subject,message,created_at,is_read')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw new Error(friendlyMessageError(error, 'Could not load customer messages.'));
  return Array.isArray(data) ? data : [];
}

/** Mark one message read/unread. RLS only lets admins update rows; returns the updated row. */
export async function setContactMessageRead(id, isRead) {
  const { data, error } = await supabase
    .from('contact_messages')
    .update({ is_read: Boolean(isRead) })
    .eq('id', id)
    .select('id,name,email,subject,message,created_at,is_read')
    .single();
  if (error) throw new Error(friendlyMessageError(error, 'Could not update the message.'));
  return data;
}

export async function deleteContactMessage(id) {
  const { error } = await supabase.from('contact_messages').delete().eq('id', id);
  if (error) throw new Error(friendlyMessageError(error, 'Could not delete the message.'));
}

/** Short plain-text preview for the list (collapses whitespace, strips control chars). */
export function messageExcerpt(message, max = 140) {
  const clean = String(message || '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export function formatMessageDate(value, withTime = true) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const options = withTime
    ? { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }
    : { day: '2-digit', month: 'short', year: 'numeric' };
  return date.toLocaleString('en-GB', options);
}

/** Generates a short notification beep with Web Audio (no audio file needed). */
export function playNotificationSound() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!playNotificationSound.ctx) playNotificationSound.ctx = new AudioCtx();
    const ctx = playNotificationSound.ctx;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    const notes = [880, 1174.66];
    notes.forEach((frequency, index) => {
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(frequency, now + index * 0.13);
      gain.gain.setValueAtTime(0.0001, now + index * 0.13);
      gain.gain.exponentialRampToValueAtTime(0.11, now + index * 0.13 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + index * 0.13 + 0.16);
      oscillator.connect(gain).connect(ctx.destination);
      oscillator.start(now + index * 0.13);
      oscillator.stop(now + index * 0.13 + 0.18);
    });
  } catch {
    /* sound is optional — ignore autoplay / audio-device errors */
  }
}
