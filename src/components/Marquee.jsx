import { MARQUEE_ITEMS } from '../data/site';
import { useUi } from '../context/UiContext';

function Star() {
  return (
    <svg className="marquee__star" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 0c.6 6.7 4.7 10.9 12 12-7.3 1.1-11.4 5.3-12 12-.6-6.7-4.7-10.9-12-12C7.3 10.9 11.4 6.7 12 0Z"
        fill="currentColor"
      />
    </svg>
  );
}

/** Infinite editorial ticker between the showreel and the reels carousel. */
export default function Marquee() {
  const { t } = useUi();
  const group = (
    <div className="marquee__group" aria-hidden="true">
      {MARQUEE_ITEMS.map((item) => (
        <span className="marquee__item" key={item.key}>
          {t(item.key)}
          <Star />
        </span>
      ))}
    </div>
  );

  return (
    <div className="marquee" aria-label={t('marquee.aria')}>
      <div className="marquee__track">
        {group}
        {group}
      </div>
    </div>
  );
}
