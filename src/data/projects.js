/**
 * Central project configuration.
 * ------------------------------------------------------------------
 * Every video, thumbnail and poster lives inside /public/assets and is
 * referenced with a local root-relative path. To add a new project:
 *   1. Put the MP4 in public/assets/videos/<category>/
 *   2. Put a WebP thumbnail in public/assets/images/projects/
 *   3. Put a WebP poster in public/assets/posters/
 *   4. Add an entry below (and, optionally, to selectedReelIds).
 *
 * Categories with no published work yet are intentionally kept visible in
 * the filter bar and show an honest empty state instead of invented projects.
 */

export const CATEGORIES = [
  { id: 'all', label: 'All Work' },
  { id: 'commercial', label: 'Commercial Editing' },
  { id: 'social', label: 'Social Media Reels' },
  { id: 'cinematic', label: 'Cinematic Videos' },
  { id: 'documentary', label: 'Documentary Editing' },
  { id: 'motion', label: 'Motion Graphics' },
  { id: 'promotional', label: 'Promotional Videos' },
];

export const CATEGORY_LABELS = Object.fromEntries(
  CATEGORIES.filter((category) => category.id !== 'all').map((category) => [category.id, category.label]),
);

const asset = (folder, slug) => ({
  video: `/assets/videos/${folder}/${slug}.mp4`,
  thumbnail: `/assets/images/projects/${slug}.webp`,
  poster: `/assets/posters/${slug}.webp`,
});

export const projects = [
  {
    id: 'rosy-gym-promo',
    title: 'Rosy Gym — Commercial Edit',
    category: 'commercial',
    categoryLabel: 'Commercial Editing',
    description:
      'A high-energy gym commercial that blends raw training footage with punchy titles, speed ramps and a gritty colour grade to sell intensity.',
    ...asset('commercial', 'rosy-gym-promo'),
    aspectRatio: '9 / 16',
    orientation: 'portrait',
    duration: '00:59',
    durationSeconds: 59.4,
    featured: true,
    tags: ['Commercial', 'Gym', 'Colour Grade'],
    sourceFile: 'assetsvideos17.mp4',
  },
  {
    id: 'before-after-plants',
    title: 'Before / After — Creator Reel',
    category: 'social',
    categoryLabel: 'Social Media Reels',
    description:
      'A split-screen creator reel built around a clean before-and-after reveal, with colour, pacing and framing working together to make the transformation land.',
    ...asset('reels', 'before-after-plants'),
    aspectRatio: '9 / 16',
    orientation: 'portrait',
    duration: '00:46',
    durationSeconds: 46.1,
    featured: true,
    tags: ['Before / After', 'Creator Content', 'Colour Pop'],
    sourceFile: 'assets videos.mp4',
  },
  {
    id: 'creator-before-after',
    title: 'Creator — Before / After',
    category: 'social',
    categoryLabel: 'Social Media Reels',
    description:
      'A split-screen storytelling reel that contrasts a raw talking-head clip with a fully designed edit, using animated panels and visual metaphors to show the craft.',
    ...asset('reels', 'creator-before-after'),
    aspectRatio: '9 / 16',
    orientation: 'portrait',
    duration: '00:30',
    durationSeconds: 30.2,
    featured: true,
    tags: ['Before / After', 'Storytelling', 'Creator'],
    sourceFile: 'assetsvideos 11.mp4',
  },
  {
    id: 'talking-head-overlay',
    title: 'Talking Head — Caption Edit',
    category: 'social',
    categoryLabel: 'Social Media Reels',
    description:
      'Presenter-led storytelling shaped with bold Arabic captions, animated emphasis and a rhythm designed to hold attention from the first second.',
    ...asset('reels', 'talking-head-overlay'),
    aspectRatio: '9 / 16',
    orientation: 'portrait',
    duration: '00:50',
    durationSeconds: 50.0,
    featured: false,
    tags: ['Talking Head', 'Kinetic Captions', 'Short-Form'],
    sourceFile: 'assets videos2.mp4',
  },
  {
    id: 'before-after-creator',
    title: 'The Glow-Up Edit',
    category: 'social',
    categoryLabel: 'Social Media Reels',
    description:
      'A high-contrast before-and-after reel that uses punchy transitions, graphic overlays and a confident pace to turn a simple comparison into a scroll-stopper.',
    ...asset('reels', 'before-after-creator'),
    aspectRatio: '9 / 16',
    orientation: 'portrait',
    duration: '00:37',
    durationSeconds: 37.4,
    featured: false,
    tags: ['Before / After', 'Transitions', 'Reels'],
    sourceFile: 'assetsvideos 3.mp4',
  },
  {
    id: 'clinic-interview',
    title: 'Clinic Interview — Brand Edit',
    category: 'commercial',
    categoryLabel: 'Commercial Editing',
    description:
      'A polished presenter-led edit for a clinic, combining a clean colour grade, rounded framing and soft motion graphics to make the message feel calm and credible.',
    ...asset('commercial', 'clinic-interview'),
    aspectRatio: '9 / 16',
    orientation: 'portrait',
    duration: '00:26',
    durationSeconds: 25.9,
    featured: true,
    tags: ['Interview', 'Brand Content', 'Motion Overlays'],
    sourceFile: 'assetsvideos 6.mp4',
  },
  {
    id: 'offer-reel-fifteen',
    title: '15% Off — Offer Reel',
    category: 'commercial',
    categoryLabel: 'Commercial Editing',
    description:
      'A presenter-led offer reel with animated price graphics, bold captions and a warm, high-contrast grade built to make the discount impossible to miss.',
    ...asset('commercial', 'offer-reel-fifteen'),
    aspectRatio: '9 / 16',
    orientation: 'portrait',
    duration: '00:36',
    durationSeconds: 36.0,
    featured: false,
    tags: ['Offer', 'Presenter-Led', 'Motion Graphics'],
    sourceFile: 'assetsvideos8.mp4',
  },
  {
    id: 'ramadan-night',
    title: 'Ramadan Nights',
    category: 'motion',
    categoryLabel: 'Motion Graphics',
    description:
      'A gentle illustrated night scene with a lantern-lit mosque, crescent moon and soft gradient sky — a calm, atmospheric piece of 2D motion design.',
    ...asset('motion', 'ramadan-night'),
    aspectRatio: '9 / 16',
    orientation: 'portrait',
    duration: '01:02',
    durationSeconds: 62.5,
    featured: true,
    tags: ['2D Animation', 'Illustration', 'Atmosphere'],
    sourceFile: 'assetsvideos 4.mp4',
  },
  {
    id: 'paper-cut-fitness',
    title: 'No Excuses — Paper Cut Ad',
    category: 'motion',
    categoryLabel: 'Motion Graphics',
    description:
      'A paper-cut style fitness spot where torn-paper textures, bold red accents and layered typography turn a short message into a punchy visual statement.',
    ...asset('motion', 'paper-cut-fitness'),
    aspectRatio: '9 / 16',
    orientation: 'portrait',
    duration: '00:10',
    durationSeconds: 10.0,
    featured: false,
    tags: ['Paper Cut', 'Typography', 'Fitness'],
    sourceFile: 'assetsvideos 5.mp4',
  },
  {
    id: 'books-and-time',
    title: 'Books & Time',
    category: 'motion',
    categoryLabel: 'Motion Graphics',
    description:
      'A minimal, paper-textured explainer animation that turns a simple idea about time and reading into a clean sequence of illustrated objects and kinetic type.',
    ...asset('motion', 'books-and-time'),
    aspectRatio: '9 / 16',
    orientation: 'portrait',
    duration: '00:10',
    durationSeconds: 10.0,
    featured: false,
    tags: ['Explainer', 'Kinetic Type', 'Minimal'],
    sourceFile: 'assetsvideos 8.mp4',
  },
  {
    id: 'kinetic-type-red',
    title: 'Red Shift — Kinetic Typography',
    category: 'motion',
    categoryLabel: 'Motion Graphics',
    description:
      'An abstract typographic study in black, crimson and magenta, where oversized numbers, shapes and text move to a sharp, graphic rhythm.',
    ...asset('motion', 'kinetic-type-red'),
    aspectRatio: '9 / 16',
    orientation: 'portrait',
    duration: '00:09',
    durationSeconds: 9.0,
    featured: false,
    tags: ['Kinetic Type', 'Abstract', 'Graphic Design'],
    sourceFile: 'assetsvideos 13.mp4',
  },
  {
    id: 'arabic-quote-motion',
    title: 'Words of Light — Quote Animation',
    category: 'motion',
    categoryLabel: 'Motion Graphics',
    description:
      'An elegant Arabic quote brought to life with ornamental frames, soft gold-green gradients and restrained, graceful motion.',
    ...asset('motion', 'arabic-quote-motion'),
    aspectRatio: '16 / 9',
    orientation: 'landscape',
    duration: '00:22',
    durationSeconds: 22.1,
    featured: true,
    tags: ['Quote Animation', 'Arabic Type', 'Elegant'],
    sourceFile: 'assetsvideos 14.mp4',
  },
  {
    id: 'tech-title-motion',
    title: 'Break the Silence — Title Sequence',
    category: 'motion',
    categoryLabel: 'Motion Graphics',
    description:
      'A compact, high-impact title animation with glowing cyan type, digital texture and a dark, cinematic sci-fi mood.',
    ...asset('motion', 'tech-title-motion'),
    aspectRatio: '16 / 9',
    orientation: 'landscape',
    duration: '00:08',
    durationSeconds: 8.0,
    featured: false,
    tags: ['Title Sequence', 'Glow', 'Digital'],
    sourceFile: 'assetsvideos 16.mp4',
  },
  {
    id: 'episode-teaser',
    title: 'Episode Teaser — Before / After',
    category: 'promotional',
    categoryLabel: 'Promotional Videos',
    description:
      'A teaser built on a split-screen before-and-after reveal, with bold Arabic titling and a dramatic colour shift that sets up the episode.',
    ...asset('promotional', 'episode-teaser'),
    aspectRatio: '9 / 16',
    orientation: 'portrait',
    duration: '00:57',
    durationSeconds: 57.2,
    featured: false,
    tags: ['Teaser', 'Before / After', 'Titling'],
    sourceFile: 'assetsvideos 7.mp4',
  },
  {
    id: 'montage-x-channel',
    title: 'Montage X — Channel Promo',
    category: 'promotional',
    categoryLabel: 'Promotional Videos',
    description:
      'A fast-cut promotional animation introducing a video channel through kinetic Arabic typography, bold shapes and a relentless red-and-black rhythm.',
    ...asset('promotional', 'montage-x-channel'),
    aspectRatio: '9 / 16',
    orientation: 'portrait',
    duration: '00:24',
    durationSeconds: 23.9,
    featured: false,
    tags: ['Channel Promo', 'Kinetic Type', 'Fast Cuts'],
    sourceFile: 'assetsvideos 9.mp4',
  },
  {
    id: 'edit-service-promo',
    title: 'DM Me — Editing Service Promo',
    category: 'promotional',
    categoryLabel: 'Promotional Videos',
    description:
      'A direct-response promo for editing services, pairing a presenter with a bold before-and-after layout, animated captions and a clear call to action.',
    ...asset('promotional', 'edit-service-promo'),
    aspectRatio: '9 / 16',
    orientation: 'portrait',
    duration: '00:49',
    durationSeconds: 49.3,
    featured: false,
    tags: ['Service Promo', 'Before / After', 'Call to Action'],
    sourceFile: 'assetsvideos 10.mp4',
  },
  {
    id: 'ramadan-episode-teaser',
    title: 'Ramadan Series — Teaser',
    category: 'promotional',
    categoryLabel: 'Promotional Videos',
    description:
      'A second teaser in the series, using a cool blue grade, before-and-after framing and animated Arabic titles to build anticipation for the episode.',
    ...asset('promotional', 'ramadan-episode-teaser'),
    aspectRatio: '9 / 16',
    orientation: 'portrait',
    duration: '00:53',
    durationSeconds: 53.5,
    featured: false,
    tags: ['Teaser', 'Series Promo', 'Titling'],
    sourceFile: 'assetsvideos12.mp4',
  },
  {
    id: 'program-promo',
    title: 'The Program — Promo',
    category: 'promotional',
    categoryLabel: 'Promotional Videos',
    description:
      'A landscape promo that pairs a bold title card and clear call to action with energetic gym footage and a high-contrast orange-and-teal grade.',
    ...asset('promotional', 'program-promo'),
    aspectRatio: '16 / 9',
    orientation: 'landscape',
    duration: '00:23',
    durationSeconds: 23.1,
    featured: false,
    tags: ['Promo', 'Title Design', 'Call to Action'],
    sourceFile: 'assetsvideos15.mp4',
  },
];

/** Ordered list for the vertical Selected Reels carousel. */
export const selectedReelIds = [
  'rosy-gym-promo',
  'before-after-plants',
  'creator-before-after',
  'talking-head-overlay',
  'paper-cut-fitness',
  'ramadan-night',
  'offer-reel-fifteen',
  'books-and-time',
];

export const selectedReels = selectedReelIds
  .map((id) => projects.find((project) => project.id === id))
  .filter(Boolean);

export const motionProjects = projects.filter((project) => project.category === 'motion');

export const getCategoryCount = (categoryId) =>
  categoryId === 'all' ? projects.length : projects.filter((project) => project.category === categoryId).length;
