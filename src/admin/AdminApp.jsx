import { useCallback, useEffect, useRef, useState } from 'react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { checkIsAdmin, describeError } from './lib/adminApi';
import Login, { AuthError, CheckingSession, Forbidden, SetupRequired } from './components/Login';
import Dashboard from './components/Dashboard';

/**
 * Admin application state machine:
 *
 *   unconfigured  → Supabase env vars are missing (setup instructions are shown)
 *   checking      → a persisted session exists; asking Supabase whether the user is an admin
 *   signed-out    → email + password login form
 *   admin         → verified row in public.admin_users → dashboard
 *   forbidden     → authenticated, but not in public.admin_users (Supabase refuses writes anyway)
 *   error         → the session/admin check could not be completed (network, schema…)
 *
 * Authentication is handled by Supabase Auth (JWT persisted by supabase-js, refreshed automatically).
 * Authorisation is enforced by Postgres Row Level Security — this component only mirrors what the
 * database already allows; it is not the security boundary.
 */
export default function AdminApp() {
  const [phase, setPhase] = useState(() => (isSupabaseConfigured && supabase ? 'checking' : 'unconfigured'));
  const [user, setUser] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const runRef = useRef(0);
  const sessionRef = useRef(null);
  const phaseRef = useRef(phase);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  /** Ask the database whether this session belongs to an admin. */
  const verify = useCallback(async (session, { silent = false } = {}) => {
    const run = ++runRef.current;
    sessionRef.current = session || null;

    if (!session?.user) {
      setUser(null);
      setError('');
      setPhase('signed-out');
      return;
    }

    setUser(session.user);
    if (!silent) setPhase('checking');

    try {
      const ok = await checkIsAdmin(session.user.id);
      if (run !== runRef.current) return;
      setError('');
      setPhase(ok ? 'admin' : 'forbidden');
    } catch (err) {
      if (run !== runRef.current) return;
      setError(describeError(err, 'Could not verify admin access. Please try again.'));
      setPhase('error');
    }
  }, []);

  /* Restore the persisted session on load and stay in sync with Supabase Auth. */
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return undefined;
    let active = true;

    (async () => {
      try {
        const { data, error: sessionError } = await supabase.auth.getSession();
        if (!active) return;
        if (sessionError) throw sessionError;
        await verify(data?.session || null);
      } catch (err) {
        if (!active) return;
        setError(describeError(err, 'Could not reach Supabase to check your session.'));
        setPhase('error');
      }
    })();

    const { data: subscription } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      // Defer out of the auth callback: supabase-js asks not to call other auth/data methods synchronously here.
      window.setTimeout(() => {
        if (!active) return;

        if (event === 'SIGNED_OUT' || !session?.user) {
          runRef.current += 1;
          sessionRef.current = null;
          setUser(null);
          setError('');
          setPhase('signed-out');
          return;
        }

        const alreadyVerified = phaseRef.current === 'admin' || phaseRef.current === 'forbidden';

        // Token refreshes and profile updates keep the current screen; just keep the session fresh.
        if (event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
          sessionRef.current = session;
          if (alreadyVerified) return;
        }

        // Re-verify on sign-in / restore, silently when the studio is already open (avoids a loading flash).
        verify(session, { silent: alreadyVerified });
      }, 0);
    });

    return () => {
      active = false;
      subscription?.subscription?.unsubscribe();
    };
  }, [verify]);

  const handleSignIn = useCallback(
    async (email, password) => {
      if (!supabase) return { error: 'Supabase is not configured.' };
      try {
        const { data, error: signInError } = await supabase.auth.signInWithPassword({ email, password });
        if (signInError) return { error: describeError(signInError, 'Sign in failed. Please try again.') };
        await verify(data?.session || null);
        return {};
      } catch (err) {
        return { error: describeError(err, 'Could not reach Supabase. Check your connection and try again.') };
      }
    },
    [verify],
  );

  const handleSignOut = useCallback(async () => {
    setBusy(true);
    try {
      if (supabase) {
        try {
          await supabase.auth.signOut();
        } catch {
          /* even if the network call fails we still drop the local UI session */
        }
      }
    } finally {
      runRef.current += 1;
      sessionRef.current = null;
      setUser(null);
      setError('');
      setBusy(false);
      setPhase('signed-out');
    }
  }, []);

  const handleRetry = useCallback(async () => {
    if (!supabase) return;
    setPhase('checking');
    setError('');
    try {
      const { data, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      await verify(data?.session || null);
    } catch (err) {
      setError(describeError(err, 'Could not reach Supabase. Check your connection and try again.'));
      setPhase('error');
    }
  }, [verify]);

  const handleCancelCheck = useCallback(() => {
    // A stuck session check should never trap the visitor away from the login form.
    runRef.current += 1;
    sessionRef.current = null;
    setUser(null);
    setError('');
    setPhase('signed-out');
  }, []);

  if (phase === 'unconfigured') return <SetupRequired />;
  if (phase === 'checking') return <CheckingSession />;
  if (phase === 'signed-out') return <Login onSignIn={handleSignIn} />;
  if (phase === 'forbidden') return <Forbidden email={user?.email} onSignOut={handleSignOut} busy={busy} />;
  if (phase === 'error') {
    return (
      <AuthError
        message={error || 'Could not verify admin access.'}
        onRetry={handleRetry}
        onSignOut={handleSignOut}
        onCancel={handleCancelCheck}
        busy={busy}
      />
    );
  }
  return <Dashboard user={user} onSignOut={handleSignOut} />;
}
