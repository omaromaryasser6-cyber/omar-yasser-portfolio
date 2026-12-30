export const NAV_LINKS = [
  { label: 'Showreel', labelKey: 'nav.showreel', href: '#showreel' },
  { label: 'Reels', labelKey: 'nav.reels', href: '#reels' },
  { label: 'Motion', labelKey: 'nav.motion', href: '#motion' },
  { label: 'Work', labelKey: 'nav.work', href: '#work' },
  { label: 'About', labelKey: 'nav.about', href: '#about' },
  { label: 'Services', labelKey: 'nav.services', href: '#services' },
  { label: 'Contact', labelKey: 'nav.contact', href: '#contact' },
];

export const CONTACT = {
  phones: [
    { display: '0114 095 2597', raw: '01140952597', tel: '+201140952597' },
    { display: '0112 960 9053', raw: '01129609053', tel: '+201129609053' },
  ],
  whatsapp: {
    display: '0112 960 9053',
    raw: '01129609053',
    url: 'https://wa.me/201129609053',
  },
  socials: [
    {
      id: 'facebook',
      label: 'Facebook',
      handle: 'Omar Yasser',
      url: 'https://www.facebook.com/profile.php?id=61560192080613&locale=ar_AR',
    },
    {
      id: 'tiktok',
      label: 'TikTok',
      handle: '@montage.x6',
      url: 'https://www.tiktok.com/@montage.x6',
    },
    {
      id: 'instagram',
      label: 'Instagram',
      handle: 'Instagram',
      url: 'https://www.instagram.com/?hl=ar',
    },
  ],
};

/**
 * The showreel is a clearly-labelled placeholder until real showreel footage is supplied.
 * Replace public/assets/videos/showreel.mp4 (and the poster/preview if desired), then set
 * isPlaceholder to false below.
 */
export const SHOWREEL = {
  id: 'showreel',
  title: 'Showreel 2026',
  categoryLabel: 'Showreel',
  description:
    'A cinematic collection of frames, rhythm and motion. The official Omar Yasser showreel will live here.',
  video: '/assets/videos/showreel.mp4',
  preview: '/assets/videos/showreel-preview.mp4',
  thumbnail: '/assets/images/projects/showreel.webp',
  poster: '/assets/posters/showreel.webp',
  aspectRatio: '16 / 9',
  orientation: 'landscape',
  duration: '00:14',
  durationSeconds: 14,
  tags: ['Showreel', 'Editing', 'Motion'],
  isPlaceholder: true,
};

export const SERVICES = [
  {
    id: 'video-editing',
    titleKey: 'services.s1.title',
    descKey: 'services.s1.desc',
    title: 'Professional Video Editing',
    icon: 'Film',
    description:
      'From first assembly to final cut, I shape raw footage into a clear, paced and emotionally engaging story.',
  },
  {
    id: 'motion-graphics',
    titleKey: 'services.s2.title',
    descKey: 'services.s2.desc',
    title: 'Motion Graphics',
    icon: 'Sparkles',
    description:
      'Custom animated titles, transitions and graphic systems that add polish, clarity and personality to every frame.',
  },
  {
    id: 'reels-shorts',
    titleKey: 'services.s3.title',
    descKey: 'services.s3.desc',
    title: 'Reels & Shorts',
    icon: 'Smartphone',
    description:
      'Vertical-first edits built for the scroll: strong hooks, kinetic captions, tight pacing and clean sound.',
  },
  {
    id: 'social-advertising',
    titleKey: 'services.s4.title',
    descKey: 'services.s4.desc',
    title: 'Social Media Advertising',
    icon: 'Megaphone',
    description:
      'Short-form ad creative designed to stop thumbs, communicate one clear idea and drive action.',
  },
  {
    id: 'cinematic-editing',
    titleKey: 'services.s5.title',
    descKey: 'services.s5.desc',
    title: 'Cinematic Editing',
    icon: 'Clapperboard',
    description:
      'Story-driven cuts with deliberate rhythm, atmosphere and visual continuity that make every scene feel intentional.',
  },
  {
    id: 'color-grading',
    titleKey: 'services.s6.title',
    descKey: 'services.s6.desc',
    title: 'Color Grading',
    icon: 'Palette',
    description:
      'Mood, contrast and consistency shaped through thoughtful grading and colour correction.',
  },
  {
    id: 'sound-design',
    titleKey: 'services.s7.title',
    descKey: 'services.s7.desc',
    title: 'Sound Design',
    icon: 'AudioLines',
    description:
      'Clean mixes, sound effects and music-driven rhythm that give the picture weight and energy.',
  },
  {
    id: 'promotional-videos',
    titleKey: 'services.s8.title',
    descKey: 'services.s8.desc',
    title: 'Promotional Videos',
    icon: 'Rocket',
    description:
      'Brand, product and service promos that combine sharp messaging with visuals people remember.',
  },
];

export const MARQUEE_ITEMS = [
  { label: 'Storytelling', key: 'marquee.storytelling' },
  { label: 'Video Editing', key: 'marquee.videoEditing' },
  { label: 'Motion Design', key: 'marquee.motionDesign' },
  { label: 'Color Grading', key: 'marquee.colorGrading' },
  { label: 'Sound Design', key: 'marquee.soundDesign' },
  { label: 'Reels & Shorts', key: 'marquee.reelsShorts' },
];
