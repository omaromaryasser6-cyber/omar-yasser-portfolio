import { projects as STATIC_PROJECTS, selectedReelIds, CATEGORY_LABELS } from '../data/projects';
import { resolveMediaUrl } from './media';

/**
 * Normalise a database row (public.projects) into the shape the public UI expects.
 */
export function mapDbProject(row) {
  const orientation = row.orientation === 'landscape' ? 'landscape' : 'portrait';
  const fallbackAspect = orientation === 'landscape' ? '16 / 9' : '9 / 16';
  const thumbnail = row.thumbnail_url || row.poster_url || '';
  const poster = row.poster_url || row.thumbnail_url || '';

  return {
    id: row.id,
    title: row.title,
    category: row.category,
    categoryLabel: CATEGORY_LABELS[row.category] || row.category,
    description: row.description ?? '',
    video: resolveMediaUrl(row.video_url),
    thumbnail: resolveMediaUrl(thumbnail),
    poster: resolveMediaUrl(poster),
    aspectRatio: row.aspect_ratio || fallbackAspect,
    orientation,
    duration: row.duration_label || '00:00',
    durationSeconds: Number(row.duration_seconds) || 0,
    featured: Boolean(row.featured),
    tags: Array.isArray(row.tags) ? row.tags.filter(Boolean) : [],
    inReels: row.reels_order !== null && row.reels_order !== undefined,
    reelsOrder: row.reels_order ?? null,
    sortOrder: Number.isFinite(row.sort_order) ? row.sort_order : 0,
    createdAt: row.created_at || '',
  };
}

/**
 * Map the bundled projects (used when Supabase is not configured or unreachable)
 * into the same normalised shape so both data sources share one code path.
 */
export const STATIC_NORMALISED = STATIC_PROJECTS.map((project, index) => {
  const reelsIndex = selectedReelIds.indexOf(project.id);
  return {
    ...project,
    video: resolveMediaUrl(project.video),
    thumbnail: resolveMediaUrl(project.thumbnail),
    poster: resolveMediaUrl(project.poster),
    inReels: reelsIndex !== -1,
    reelsOrder: reelsIndex === -1 ? null : reelsIndex + 1,
    sortOrder: (index + 1) * 10,
    createdAt: '',
  };
});

/** Reels carousel order: only projects placed in the carousel, ordered by reels_order. */
export function pickReels(projects) {
  return projects
    .filter((project) => project.reelsOrder !== null && project.reelsOrder !== undefined)
    .sort((a, b) => a.reelsOrder - b.reelsOrder);
}

/** Motion section: every published project in the Motion Graphics category. */
export function pickMotion(projects) {
  return projects.filter((project) => project.category === 'motion');
}
