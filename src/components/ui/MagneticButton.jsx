import useMagnetic from '../../hooks/useMagnetic';
import usePrefersReducedMotion from '../../hooks/usePrefersReducedMotion';
import { scrollToHash } from '../../lib/smoothScroll';

/**
 * Pill button / link with a subtle magnetic pull on desktop.
 * Internal hash links are routed through Lenis for smooth section navigation.
 */
export default function MagneticButton({
  children,
  href,
  onClick,
  variant = 'primary',
  icon = null,
  iconPosition = 'right',
  className = '',
  strength = 0.2,
  ariaLabel,
  type = 'button',
  ...rest
}) {
  const reduced = usePrefersReducedMotion();
  const ref = useMagnetic(strength, reduced);
  const isHash = typeof href === 'string' && href.startsWith('#');
  const isExternal = typeof href === 'string' && /^https?:\/\//.test(href);
  const Comp = href ? 'a' : 'button';

  const handleClick = (event) => {
    if (isHash) {
      event.preventDefault();
      scrollToHash(href);
    }
    onClick?.(event);
  };

  const iconNode = icon ? <span className="btn__icon">{icon}</span> : null;

  return (
    <Comp
      ref={ref}
      className={`btn btn--${variant} ${iconPosition === 'left' ? 'btn--icon-left' : ''} ${className}`}
      href={href}
      type={href ? undefined : type}
      onClick={handleClick}
      aria-label={ariaLabel}
      data-cursor="hover"
      {...rest}
      {...(isExternal ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
    >
      {iconPosition === 'left' && iconNode}
      <span className="btn__label">{children}</span>
      {iconPosition === 'right' && iconNode}
    </Comp>
  );
}
