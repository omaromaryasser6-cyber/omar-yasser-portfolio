import { ArrowUpRight, Play, Star } from 'lucide-react';
import SmartVideo from './SmartVideo';
import { padIndex } from '../../lib/format';
import { useUi } from '../../context/UiContext';

/**
 * Reusable video card for Selected Reels, Motion Graphics and Selected Work.
 * variant: 'reel' | 'motion' | 'work'
 */
export default function VideoCard({ project, index = 0, variant = 'work', onOpen, className = '' }) {
  const isReel = variant === 'reel';
  const { t } = useUi();
  const categoryLabel =
    project.category && t(`cat.${project.category}`) !== `cat.${project.category}`
      ? t(`cat.${project.category}`)
      : project.categoryLabel;

  return (
    <article className={`vcard vcard--${variant} vcard--${project.orientation} ${className}`}>
      <button
        type="button"
        className="vcard__media"
        onClick={() => onOpen(project)}
        aria-label={`${t('common.play')} ${project.title}`}
        data-cursor="play"
        data-cursor-label={t('common.play')}
      >
        <SmartVideo src={project.video} poster={project.poster} />
        <span className="vcard__shade" aria-hidden="true" />
        <span className="vcard__topline" aria-hidden="true">
          <span className="vcard__topline-left">
            <span className="vcard__index">{padIndex(index)}</span>
            {project.featured && (
              <span className="vcard__featured">
                <Star size={9} fill="currentColor" strokeWidth={0} />
                {t('common.featured')}
              </span>
            )}
          </span>
          <span className="vcard__duration">{project.duration}</span>
        </span>
        <span className="vcard__play" aria-hidden="true">
          <Play size={isReel ? 22 : 24} fill="currentColor" strokeWidth={0} />
        </span>
        <span className="vcard__view" aria-hidden="true">
          {t('common.watch')} <ArrowUpRight size={15} />
        </span>
      </button>

      <div className="vcard__body">
        <div className="vcard__meta">
          <span>{categoryLabel}</span>
          <span>{project.aspectRatio.replace(' / ', ' : ')}</span>
        </div>
        <h3 className="vcard__title">{project.title}</h3>
        {!isReel && <p className="vcard__desc">{project.description}</p>}
        <div className="vcard__tags">
          {project.tags.map((tag) => (
            <span key={tag}>{tag}</span>
          ))}
        </div>
      </div>
    </article>
  );
}
