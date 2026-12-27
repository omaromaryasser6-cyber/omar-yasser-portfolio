import { useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Eye, EyeOff, Lock, LogOut, Mail, ShieldAlert, ShieldCheck } from 'lucide-react';

/* Shared shell for every signed-out state: unconfigured, checking, login, forbidden. */
function AuthShell({ children, footerNote }) {
  return (
    <div className="adm-auth">
      <div className="adm-auth__bg" aria-hidden="true">
        <span className="adm-auth__glow adm-auth__glow--a" />
        <span className="adm-auth__glow adm-auth__glow--b" />
        <span className="adm-auth__watermark">OY.</span>
      </div>

      <header className="adm-auth__top">
        <a className="adm-brand" href={import.meta.env.BASE_URL}>
          <span className="adm-brand__mark">
            OY<span>.</span>
          </span>
          <span className="adm-brand__text">
            <strong>OMAR YASSER</strong>
            <small>ADMIN STUDIO</small>
          </span>
        </a>
        <a className="adm-auth__back" href={import.meta.env.BASE_URL}>
          <ArrowLeft size={14} /> Back to portfolio
        </a>
      </header>

      <main className="adm-auth__main">{children}</main>

      <footer className="adm-auth__footer">
        <span>{footerNote}</span>
        <span>Private area · noindex</span>
      </footer>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Supabase is not configured yet                                     */
/* ------------------------------------------------------------------ */
export function SetupRequired() {
  return (
    <AuthShell footerNote="Setup required">
      <section className="adm-auth__card adm-auth__card--wide">
        <p className="adm-eyebrow">
          <span>Setup</span> Supabase not connected
        </p>
        <h1 className="adm-auth__title">
          Connect the <em className="adm-serif gradient-text">database.</em>
        </h1>
        <p className="adm-auth__lead">
          The admin dashboard stores projects, videos and thumbnails in Supabase so the static portfolio on GitHub Pages
          stays in sync. Add two environment variables, rebuild, and this page turns into the login screen.
        </p>

        <ol className="adm-steps">
          <li>
            <strong>Create a Supabase project</strong> at supabase.com and open the SQL Editor.
          </li>
          <li>
            <strong>Run the schema</strong> — paste <code>supabase/schema.sql</code>, then <code>supabase/seed.sql</code>.
          </li>
          <li>
            <strong>Create your admin user</strong> in Authentication → Users, then add it to <code>public.admin_users</code>{' '}
            (snippet at the bottom of <code>schema.sql</code>).
          </li>
          <li>
            <strong>Set the environment variables</strong> in <code>.env.local</code> (and in GitHub → Settings → Secrets
            for Actions):
            <code className="adm-code">VITE_SUPABASE_URL=…</code>
            <code className="adm-code">VITE_SUPABASE_ANON_KEY=…</code>
          </li>
          <li>
            <strong>Restart / redeploy.</strong> Full Arabic instructions are in <code>ADMIN_SETUP.ar.md</code>.
          </li>
        </ol>
      </section>
    </AuthShell>
  );
}

/* ------------------------------------------------------------------ */
/*  Checking the persisted session                                     */
/* ------------------------------------------------------------------ */
export function CheckingSession() {
  return (
    <AuthShell footerNote="Securing the studio">
      <section className="adm-auth__card adm-auth__card--narrow" aria-busy="true">
        <span className="adm-spinner adm-spinner--lg" aria-hidden="true" />
        <h1 className="adm-auth__title adm-auth__title--sm">Checking your session…</h1>
        <p className="adm-auth__lead">Verifying your admin access with Supabase.</p>
      </section>
    </AuthShell>
  );
}

/* ------------------------------------------------------------------ */
/*  Signed in, but not on the admin allow-list                         */
/* ------------------------------------------------------------------ */
export function Forbidden({ email, onSignOut, busy }) {
  return (
    <AuthShell footerNote="Access denied">
      <section className="adm-auth__card adm-auth__card--wide">
        <span className="adm-forbidden__icon" aria-hidden="true">
          <ShieldAlert size={26} />
        </span>
        <p className="adm-eyebrow">
          <span>403</span> Not an admin
        </p>
        <h1 className="adm-auth__title">
          This account has no <em className="adm-serif gradient-text">studio access.</em>
        </h1>
        <p className="adm-auth__lead">
          You are signed in as <strong>{email || 'an unknown account'}</strong>, but this account is not listed in{' '}
          <code>public.admin_users</code>, so Supabase refuses every write on its behalf.
        </p>
        <p className="adm-auth__lead">
          Ask the site owner to add this email to <code>public.admin_users</code> in the Supabase SQL Editor, then sign in
          again.
        </p>
        <div className="adm-auth__actions">
          <button type="button" className="adm-btn adm-btn--primary" onClick={onSignOut} disabled={busy}>
            <LogOut size={15} /> {busy ? 'Signing out…' : 'Sign out'}
          </button>
          <a className="adm-btn adm-btn--ghost" href={import.meta.env.BASE_URL}>
            Back to portfolio <ArrowRight size={15} />
          </a>
        </div>
      </section>
    </AuthShell>
  );
}

/* ------------------------------------------------------------------ */
/*  Session check failed (network / schema problems)                   */
/* ------------------------------------------------------------------ */
export function AuthError({ message, onRetry, onSignOut, onCancel, busy }) {
  return (
    <AuthShell footerNote="Connection problem">
      <section className="adm-auth__card adm-auth__card--wide">
        <span className="adm-forbidden__icon" aria-hidden="true">
          <ShieldAlert size={26} />
        </span>
        <p className="adm-eyebrow">
          <span>Error</span> Session check failed
        </p>
        <h1 className="adm-auth__title adm-auth__title--sm">We could not verify your access.</h1>
        <p className="adm-alert adm-alert--error" role="alert">
          {message}
        </p>
        <div className="adm-auth__actions">
          <button type="button" className="adm-btn adm-btn--primary" onClick={onRetry}>
            Try again
          </button>
          {onCancel && (
            <button type="button" className="adm-btn adm-btn--ghost" onClick={onCancel} disabled={busy}>
              Back to sign in
            </button>
          )}
          <button type="button" className="adm-btn adm-btn--ghost" onClick={onSignOut} disabled={busy}>
            <LogOut size={15} /> {busy ? 'Signing out…' : 'Sign out'}
          </button>
        </div>
      </section>
    </AuthShell>
  );
}

/* ------------------------------------------------------------------ */
/*  Email + password login                                             */
/* ------------------------------------------------------------------ */
export default function Login({ onSignIn }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const emailRef = useRef(null);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;
    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const result = await onSignIn(email.trim(), password);
      if (result?.error) {
        setError(result.error);
        emailRef.current?.focus();
      }
      // On success the parent switches to the "checking → admin" state; keep the button busy.
    } catch (err) {
      setError(err?.message || 'Sign in failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell footerNote="Protected by Supabase Auth">
      <section className="adm-auth__card">
        <p className="adm-eyebrow">
          <span>Admin</span> Private area
        </p>
        <h1 className="adm-auth__title">
          Welcome <em className="adm-serif gradient-text">back.</em>
        </h1>
        <p className="adm-auth__lead">
          Sign in to upload videos, edit projects and publish them straight to the portfolio.
        </p>

        <form className="adm-login-form" onSubmit={handleSubmit} noValidate>
          <div className="adm-form-row">
            <label className="adm-label" htmlFor="admin-email">
              Email
            </label>
            <div className="adm-field">
              <Mail size={16} aria-hidden="true" />
              <input
                ref={emailRef}
                id="admin-email"
                name="email"
                type="email"
                autoComplete="username"
                placeholder="you@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                disabled={submitting}
                required
              />
            </div>
          </div>

          <div className="adm-form-row">
            <label className="adm-label" htmlFor="admin-password">
              Password
            </label>
            <div className="adm-field">
              <Lock size={16} aria-hidden="true" />
              <input
                id="admin-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="Your password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={submitting}
                required
              />
              <button
                type="button"
                className="adm-field__toggle"
                onClick={() => setShowPassword((visible) => !visible)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                tabIndex={-1}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {error && (
            <p className="adm-alert adm-alert--error" role="alert">
              {error}
            </p>
          )}

          <button type="submit" className="adm-btn adm-btn--primary adm-btn--block adm-btn--lg" disabled={submitting}>
            {submitting ? (
              <>
                <span className="adm-spinner" aria-hidden="true" /> Signing in…
              </>
            ) : (
              <>
                Sign in <ArrowRight size={16} />
              </>
            )}
          </button>
        </form>

        <div className="adm-auth__trust">
          <ShieldCheck size={15} aria-hidden="true" />
          <span>
            Authentication and every database write are enforced server-side by Supabase — never by the browser.
          </span>
        </div>
      </section>
    </AuthShell>
  );
}
