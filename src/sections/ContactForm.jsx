import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Lock, Send } from 'lucide-react';
import Reveal from '../components/ui/Reveal';
import { useUi } from '../context/UiContext';

/**
 * Public “تواصل معي” contact section.
 *
 * Messages are saved through the SECURITY DEFINER RPC submit_contact_message() — the browser
 * (anon key) has NO privileges on public.contact_messages, so visitors can never read any
 * message. Anti-spam is enforced in the database (honeypot, minimum fill time, rate limits and
 * duplicate detection) and mirrored here for a friendly instant response.
 * The Supabase client is imported lazily so this section costs nothing until it is used.
 */

const LIMITS = { name: 80, email: 160, subject: 140, messageMin: 10, messageMax: 4000 };
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const COOLDOWN_SECONDS = 15;

const FIELD_ERROR_KEYS = {
  name: 'contactForm.errName',
  email: 'contactForm.errEmail',
  subject: 'contactForm.errSubject',
  message: 'contactForm.errMessage',
};

function validate(values) {
  const errors = {};
  const name = values.name.trim();
  const email = values.email.trim();
  const subject = values.subject.trim();
  const message = values.message.trim();
  if (name.length < 1 || name.length > LIMITS.name) errors.name = FIELD_ERROR_KEYS.name;
  if (email && (email.length > LIMITS.email || !EMAIL_RE.test(email))) errors.email = FIELD_ERROR_KEYS.email;
  if (subject.length > LIMITS.subject) errors.subject = FIELD_ERROR_KEYS.subject;
  if (message.length < LIMITS.messageMin || message.length > LIMITS.messageMax) errors.message = FIELD_ERROR_KEYS.message;
  return errors;
}

function serverErrorKey(error) {
  const text = `${error?.message || ''} ${error?.details || ''} ${error?.hint || ''}`;
  if (/contact_rate_limited/i.test(text)) return 'contactForm.errRate';
  if (/contact_spam|contact_invalid/i.test(text)) return 'contactForm.errBlocked';
  if (/PGRST202|Could not find the function|schema cache|does not exist|Contact.*not found/i.test(text)) {
    return 'contactForm.errUnavailable';
  }
  if (error?.code === '42P01' || error?.code === '42883' || error?.code === 'PGRST205') return 'contactForm.errUnavailable';
  return 'contactForm.errGeneric';
}

export default function ContactForm() {
  const { t } = useUi();

  const [values, setValues] = useState({ name: '', email: '', subject: '', message: '' });
  const [honeypot, setHoneypot] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [status, setStatus] = useState('idle'); // idle | sending | success | error
  const [serverError, setServerError] = useState('');
  const [cooldown, setCooldown] = useState(0);

  // When the section was first shown — the database rejects submissions faster than 1 second.
  const startedAtRef = useRef(Date.now());

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = window.setInterval(() => {
      setCooldown((value) => Math.max(0, value - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const sending = status === 'sending';

  const updateField = (field) => (event) => {
    const { value } = event.target;
    setValues((current) => ({ ...current, [field]: value }));
    if (fieldErrors[field]) {
      setFieldErrors((current) => {
        const next = { ...current };
        delete next[field];
        return next;
      });
    }
    if (status === 'error') {
      setStatus('idle');
      setServerError('');
    }
  };

  const resetForAnother = () => {
    setValues({ name: '', email: '', subject: '', message: '' });
    setHoneypot('');
    setFieldErrors({});
    setServerError('');
    setStatus('idle');
    startedAtRef.current = Date.now();
    window.setTimeout(() => document.getElementById('cform-name')?.focus(), 0);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (sending) return;

    const errors = validate(values);
    const keys = Object.keys(errors);
    if (keys.length) {
      setFieldErrors(errors);
      setServerError('');
      setStatus('idle');
      document.getElementById(`cform-${keys[0]}`)?.focus();
      return;
    }

    setFieldErrors({});
    setServerError('');
    setStatus('sending');

    try {
      // Honest elapsed time: wait out the remainder of the first second on very fast submits.
      const elapsed = Date.now() - startedAtRef.current;
      if (elapsed < 1000) await new Promise((resolve) => window.setTimeout(resolve, 1000 - elapsed + 40));
      const elapsedMs = Math.min(86400000, Date.now() - startedAtRef.current);

      const { supabase } = await import('../lib/supabase');
      const { error } = await supabase.rpc('submit_contact_message', {
        p_name: values.name.trim(),
        p_email: values.email.trim() || null,
        p_subject: values.subject.trim() || null,
        p_message: values.message.trim(),
        p_honeypot: honeypot,
        p_elapsed_ms: elapsedMs,
      });

      if (error) {
        setServerError(serverErrorKey(error));
        setStatus('error');
        return;
      }

      setStatus('success');
      setValues({ name: '', email: '', subject: '', message: '' });
      setHoneypot('');
      setCooldown(COOLDOWN_SECONDS);
      startedAtRef.current = Date.now();
    } catch {
      setServerError('contactForm.errGeneric');
      setStatus('error');
    }
  };

  const messageLength = values.message.trim().length;

  return (
    <section id="contact-form" className="section cform" aria-labelledby="cform-title" data-testid="contact-section">
      <div className="cform__bg" aria-hidden="true">
        <span className="cform__glow" />
      </div>

      <div className="container cform__inner">
        <Reveal as="p" className="section-label">
          <span>08</span> {t('contactForm.label')}
        </Reveal>

        <div className="cform__grid">
          <Reveal className="cform__intro" delay={0.06}>
            <h2 id="cform-title" className="cform__title" lang="ar" dir="rtl" data-testid="contact-title">
              تواصل معي
            </h2>
            <p className="cform__sub">{t('contactForm.sub')}</p>

            <div className="cform__points">
              <p className="cform__points-title">{t('contactForm.pointsTitle')}</p>
              <ul>
                <li>{t('contactForm.point1')}</li>
                <li>{t('contactForm.point2')}</li>
                <li>{t('contactForm.point3')}</li>
              </ul>
            </div>

            <p className="cform__note">
              <Lock size={14} aria-hidden="true" /> {t('contactForm.note')}
            </p>
          </Reveal>

          <Reveal className="cform__card" delay={0.12}>
            {status === 'success' ? (
              <div className="cform__success" role="status" aria-live="polite" data-testid="contact-success">
                <span className="cform__success-icon" aria-hidden="true">
                  <CheckCircle2 size={32} />
                </span>
                <h3>{t('contactForm.successTitle')}</h3>
                <p>{t('contactForm.successBody')}</p>
                {cooldown > 0 && (
                  <p className="cform__cooldown" data-testid="contact-cooldown">
                    <Clock size={13} aria-hidden="true" /> {t('contactForm.cooldown', { seconds: cooldown })}
                  </p>
                )}
                <button
                  type="button"
                  className="btn btn--ghost cform__again"
                  onClick={resetForAnother}
                  disabled={cooldown > 0}
                  data-testid="contact-again"
                >
                  <span className="btn__label">{t('contactForm.successAgain')}</span>
                  <span className="btn__icon" aria-hidden="true">
                    <Send size={15} />
                  </span>
                </button>
              </div>
            ) : (
              <form
                className="cform__form"
                onSubmit={handleSubmit}
                noValidate
                aria-label={t('contactForm.formAria')}
                data-testid="contact-form"
              >
                <div className="cform__card-head">
                  <span>{t('contactForm.badge')}</span>
                  <span className="cform__open">
                    <i aria-hidden="true" /> * {t('contactForm.required')}
                  </span>
                </div>

                <div className="cform__row cform__row--two">
                  <div className="cform__field">
                    <label className="cform__label" htmlFor="cform-name">
                      {t('contactForm.name')} <span aria-hidden="true">*</span>
                    </label>
                    <input
                      id="cform-name"
                      name="name"
                      type="text"
                      className={`cform__input ${fieldErrors.name ? 'is-invalid' : ''}`}
                      value={values.name}
                      onChange={updateField('name')}
                      placeholder={t('contactForm.namePh')}
                      maxLength={LIMITS.name}
                      autoComplete="name"
                      disabled={sending}
                      aria-invalid={Boolean(fieldErrors.name)}
                      aria-describedby={fieldErrors.name ? 'cform-name-err' : undefined}
                      data-testid="contact-name"
                    />
                    {fieldErrors.name && (
                      <p className="cform__err" id="cform-name-err" role="alert">
                        {t(fieldErrors.name)}
                      </p>
                    )}
                  </div>

                  <div className="cform__field">
                    <label className="cform__label" htmlFor="cform-email">
                      {t('contactForm.email')} <small>{t('contactForm.optional')}</small>
                    </label>
                    <input
                      id="cform-email"
                      name="email"
                      type="email"
                      className={`cform__input ${fieldErrors.email ? 'is-invalid' : ''}`}
                      value={values.email}
                      onChange={updateField('email')}
                      placeholder={t('contactForm.emailPh')}
                      maxLength={LIMITS.email}
                      autoComplete="email"
                      inputMode="email"
                      dir="ltr"
                      disabled={sending}
                      aria-invalid={Boolean(fieldErrors.email)}
                      aria-describedby={fieldErrors.email ? 'cform-email-err' : undefined}
                      data-testid="contact-email"
                    />
                    {fieldErrors.email && (
                      <p className="cform__err" id="cform-email-err" role="alert">
                        {t(fieldErrors.email)}
                      </p>
                    )}
                  </div>
                </div>

                <div className="cform__field">
                  <label className="cform__label" htmlFor="cform-subject">
                    {t('contactForm.subject')} <small>{t('contactForm.optional')}</small>
                  </label>
                  <input
                    id="cform-subject"
                    name="subject"
                    type="text"
                    className={`cform__input ${fieldErrors.subject ? 'is-invalid' : ''}`}
                    value={values.subject}
                    onChange={updateField('subject')}
                    placeholder={t('contactForm.subjectPh')}
                    maxLength={LIMITS.subject}
                    disabled={sending}
                    aria-invalid={Boolean(fieldErrors.subject)}
                    aria-describedby={fieldErrors.subject ? 'cform-subject-err' : undefined}
                    data-testid="contact-subject"
                  />
                  {fieldErrors.subject && (
                    <p className="cform__err" id="cform-subject-err" role="alert">
                      {t(fieldErrors.subject)}
                    </p>
                  )}
                </div>

                <div className="cform__field">
                  <div className="cform__labelrow">
                    <label className="cform__label" htmlFor="cform-message">
                      {t('contactForm.message')} <span aria-hidden="true">*</span>
                    </label>
                    <span
                      className={`cform__count ${messageLength > LIMITS.messageMax ? 'is-over' : ''}`}
                      aria-hidden="true"
                    >
                      {t('contactForm.count', { count: messageLength })}
                    </span>
                  </div>
                  <textarea
                    id="cform-message"
                    name="message"
                    className={`cform__input cform__textarea ${fieldErrors.message ? 'is-invalid' : ''}`}
                    rows={6}
                    value={values.message}
                    onChange={updateField('message')}
                    placeholder={t('contactForm.messagePh')}
                    maxLength={LIMITS.messageMax}
                    disabled={sending}
                    aria-invalid={Boolean(fieldErrors.message)}
                    aria-describedby={fieldErrors.message ? 'cform-message-err' : undefined}
                    data-testid="contact-message"
                  />
                  {fieldErrors.message && (
                    <p className="cform__err" id="cform-message-err" role="alert">
                      {t(fieldErrors.message)}
                    </p>
                  )}
                </div>

                {/* Honeypot: hidden from people (and from assistive tech); bots that fill it are rejected. */}
                <div className="cform__hp" aria-hidden="true">
                  <label htmlFor="cform-website">Website</label>
                  <input
                    id="cform-website"
                    name="website"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={honeypot}
                    onChange={(event) => setHoneypot(event.target.value)}
                    data-testid="contact-honeypot"
                  />
                </div>

                {status === 'error' && serverError && (
                  <p className="cform__alert" role="alert" data-testid="contact-error">
                    <AlertTriangle size={15} aria-hidden="true" />
                    <span>{t(serverError)}</span>
                  </p>
                )}

                <div className="cform__foot">
                  <button
                    type="submit"
                    className="btn btn--primary cform__submit"
                    disabled={sending || cooldown > 0}
                    data-testid="contact-submit"
                  >
                    <span className="btn__label">{sending ? t('contactForm.sending') : t('contactForm.send')}</span>
                    <span className="btn__icon" aria-hidden="true">
                      {sending ? <span className="cform__spinner" /> : <Send size={16} />}
                    </span>
                  </button>
                  <span className="cform__privacy">
                    <Lock size={12} aria-hidden="true" /> {t('contactForm.badge')}
                  </span>
                </div>
              </form>
            )}
          </Reveal>
        </div>
      </div>
    </section>
  );
}
