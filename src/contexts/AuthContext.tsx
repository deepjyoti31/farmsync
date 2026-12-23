import { errorMessage } from '@/lib/errorMessage';
import { t } from 'i18next';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { isAuthRetryableFetchError, Session, User } from '@supabase/supabase-js';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useNavigate } from 'react-router-dom';
import { toast } from '@/hooks/use-toast';
import { getOutbox } from '@/lib/outbox';
import { turnPushOff } from '@/lib/push';
import { endPasswordRecovery, openedFromRecoveryLink } from '@/lib/passwordRecovery';
import { readStoredSession, removeStoredSession, sessionOutOfReach } from '@/lib/storedSession';

import { Organization } from '@/types/rbac';

interface AuthContextType {
  session: Session | null;
  user: User | null;
  organizations: Organization[];
  currentOrganization: Organization | null;
  setCurrentOrganization: (org: Organization) => void;
  userRole: string | null;
  isLoadingOrganizations: boolean;
  /** True once the signed-in user's workspaces have been loaded (or loading them has failed). */
  organizationsReady: boolean;
  refreshOrganizations: () => Promise<void>;
  signUp: (email: string, password: string, metadata: { first_name: string; last_name: string }) => Promise<void>;
  /** Signs in and navigates to `redirectTo` (default /dashboard). */
  signIn: (email: string, password: string, redirectTo?: string) => Promise<void>;
  signOut: () => Promise<void>;
  loading: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// The query cache is persisted to localStorage so records stay readable offline.
// Remember whose data it holds, so the next person on a shared phone never sees it.
const CACHE_OWNER_KEY = 'farmsync.cache-owner';
const orgKey = (userId: string) => `farmsync.org.${userId}`;
// The last workspace list that loaded, so the app still knows which workspace
// it is in (and which farms belong to it) when it is opened without a connection.
const orgListKey = (userId: string) => `farmsync.orgs.${userId}`;
/** How long a slow connection may take to renew the session before the app opens with the saved one. */
const RENEWAL_WAIT_MS = 3000;

const readCachedOrganizations = (userId: string): { orgs: Organization[]; roles: Record<string, string> } | null => {
  try {
    const cached = JSON.parse(readStorage(orgListKey(userId)) ?? 'null');
    return cached && Array.isArray(cached.orgs) && cached.roles && typeof cached.roles === 'object' ? cached : null;
  } catch {
    return null;
  }
};

const readStorage = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const writeStorage = (key: string, value: string | null) => {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage can be unavailable in private windows */
  }
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const [organizations, setOrganizations] = useState<Organization[]>([]);
  const [currentOrganization, setCurrentOrganizationState] = useState<Organization | null>(null);
  // The user's role in each organization, from the same query that lists them,
  // so the role always matches the selected organization.
  const [roles, setRoles] = useState<Record<string, string>>({});
  const [isLoadingOrganizations, setIsLoadingOrganizations] = useState(false);
  // Whose workspaces are in state; compared with the current user below.
  const [organizationsLoadedFor, setOrganizationsLoadedFor] = useState<string | null>(null);

  // True while the app runs on the session saved on this device because it
  // could not be renewed yet, i.e. there is no signal.
  const onSavedSession = useRef(false);
  // Set by signing out without a signal, until someone signs in again.
  const signedOutOffline = useRef(false);
  // Goes up each time a saved session is renewed, to reload what could not be loaded.
  const [renewals, setRenewals] = useState(0);

  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const userId = user?.id ?? null;

  const resetOrganizations = useCallback(() => {
    setOrganizations([]);
    setCurrentOrganizationState(null);
    setRoles({});
    setOrganizationsLoadedFor(null);
  }, []);

  const setCurrentOrganization = useCallback(
    (org: Organization) => {
      setCurrentOrganizationState(org);
      if (userId) writeStorage(orgKey(userId), org.id);
    },
    [userId],
  );

  /** Put a loaded workspace list in state. */
  const showOrganizations = useCallback((forUser: string, orgs: Organization[], nextRoles: Record<string, string>) => {
    setOrganizations(orgs);
    setRoles(nextRoles);

    // Keep the selected organization if the user still belongs to it (with its
    // latest name), otherwise fall back to the last one used, then personal.
    setCurrentOrganizationState((current) => {
      const stillMember = current && orgs.find((o) => o.id === current.id);
      if (stillMember) return stillMember;
      const remembered = orgs.find((o) => o.id === readStorage(orgKey(forUser)));
      return remembered ?? orgs.find((o) => o.is_personal) ?? orgs[0] ?? null;
    });
  }, []);

  const refreshOrganizations = useCallback(async () => {
    if (!userId) return;
    setIsLoadingOrganizations(true);
    try {
      // Join any team this user's email address was invited to. Older databases
      // without the function just return an error, which is fine to ignore.
      await supabase.rpc('accept_organization_invites');

      const { data: members, error } = await supabase
        .from('organization_members')
        .select('role, organization:organizations(*)')
        .eq('user_id', userId);

      let orgs: Organization[];
      let nextRoles: Record<string, string>;
      if (error) {
        console.error('Error fetching organizations:', error);
        // Offline or the request failed: carry on with the last list that loaded.
        const cached = readCachedOrganizations(userId);
        if (!cached) return;
        ({ orgs, roles: nextRoles } = cached);
      } else {
        orgs = Array.from(
          new Map(
            (members ?? [])
              .map((m) => m.organization as Organization | null)
              .filter((o): o is Organization => !!o)
              .map((o) => [o.id, o]),
          ).values(),
        );
        nextRoles = Object.fromEntries((members ?? []).filter((m) => m.organization).map((m) => [(m.organization as Organization).id, m.role]));
        writeStorage(orgListKey(userId), JSON.stringify({ orgs, roles: nextRoles }));
      }
      showOrganizations(userId, orgs, nextRoles);
    } catch (err) {
      console.error('Unexpected error loading organizations:', err);
    } finally {
      setIsLoadingOrganizations(false);
      setOrganizationsLoadedFor(userId);
    }
  }, [userId, showOrganizations]);

  const applySession = useCallback(
    (event: string | null, currentSession: Session | null) => {
      if (event === 'SIGNED_IN') signedOutOffline.current = false;
      if (signedOutOffline.current && currentSession) {
        // A renewal was under way when the person signed out without a signal,
        // and brought the session back. Finish signing out now that it can.
        setTimeout(() => void supabase.auth.signOut(), 0);
        return;
      }

      // No session, but not signed out and one still saved on the device: it
      // only could not be renewed. Carry on with it so records stay readable.
      const nextSession = currentSession ?? (event === 'SIGNED_OUT' ? null : readStoredSession());
      setSession(nextSession);
      setUser(nextSession?.user ?? null);

      const nextId = nextSession?.user?.id ?? null;
      if (event === 'SIGNED_OUT') {
        queryClient.clear();
        writeStorage(CACHE_OWNER_KEY, null);
        resetOrganizations();
        endPasswordRecovery();
      } else if (nextId) {
        const owner = readStorage(CACHE_OWNER_KEY);
        if (owner && owner !== nextId) queryClient.clear();
        writeStorage(CACHE_OWNER_KEY, nextId);
      }

      if (!currentSession) {
        onSavedSession.current = !!nextSession;
      } else if (onSavedSession.current) {
        // The signal is back and the session renewed: load what is out of date.
        onSavedSession.current = false;
        void queryClient.invalidateQueries();
        setRenewals((n) => n + 1);
      }
    },
    [queryClient, resetOrganizations],
  );

  useEffect(() => {
    // Subscribe once. Supabase replays the current session as INITIAL_SESSION.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, currentSession) => applySession(event, currentSession));

    // On a connection too weak to renew the session, open with the saved one.
    // Not from a password email: that link is about to replace the session.
    const wait = setTimeout(() => {
      if (openedFromRecoveryLink() || !readStoredSession()) return;
      applySession(null, null);
      setLoading(false);
    }, RENEWAL_WAIT_MS);

    supabase.auth
      .getSession()
      .then(({ data: { session: currentSession } }) => {
        clearTimeout(wait);
        applySession(null, currentSession);
      })
      .catch((err) => console.error('Error reading the session:', err))
      .finally(() => setLoading(false));

    return () => {
      clearTimeout(wait);
      subscription.unsubscribe();
    };
  }, [applySession]);

  // Load organizations when the signed-in user changes (not on every token
  // refresh) and when the signal returns. The list saved on the device is shown
  // meanwhile, so pages do not wait for it on a slow connection.
  useEffect(() => {
    if (!userId) {
      resetOrganizations();
      return;
    }
    const cached = readCachedOrganizations(userId);
    if (cached) {
      showOrganizations(userId, cached.orgs, cached.roles);
      setOrganizationsLoadedFor(userId);
    }
    refreshOrganizations();
  }, [userId, renewals, showOrganizations, refreshOrganizations, resetOrganizations]);

  // The link in a password email opens the site's home page when the reset page
  // is missing from Supabase's list of allowed redirects.
  useEffect(() => {
    if (userId && openedFromRecoveryLink() && window.location.pathname !== '/reset-password') {
      navigate('/reset-password', { replace: true });
    }
    // Once per sign-in: people may leave the page afterwards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const signUp = async (email: string, password: string, metadata: { first_name: string; last_name: string }) => {
    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: metadata,
        },
      });

      if (error) throw error;

      if (data.session) {
        // Email confirmation is off: the user is already signed in.
        toast({ title: t('auth.account_created'), description: t('auth.welcome_to_farmsync') });
        navigate('/dashboard');
      } else {
        toast({
          title: t('auth.account_created'),
          description: t('auth.please_check_your_email_to_confirm'),
        });
        navigate('/login');
      }
    } catch (error: unknown) {
      toast({
        title: t('auth.error'),
        description: errorMessage(error, t('auth.an_error_occurred_during_sign_up')),
        variant: 'destructive',
      });
      throw error;
    }
  };

  const signIn = async (email: string, password: string, redirectTo = '/dashboard') => {
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) throw error;

      toast({
        title: t('auth.success'),
        description: t('auth.you_have_successfully_signed_in'),
      });

      navigate(redirectTo, { replace: true });
    } catch (error: unknown) {
      toast({
        title: t('auth.error'),
        description: errorMessage(error, t('auth.invalid_login_credentials')),
        variant: 'destructive',
      });
      throw error;
    }
  };

  const signOut = async () => {
    try {
      // Records not sent yet stay on this device for the next time this person logs in.
      const waiting = getOutbox().items.length;
      // Before signing out: afterwards the server no longer takes the address off the list.
      await Promise.race([turnPushOff().catch(() => undefined), new Promise((done) => setTimeout(done, 3000))]);
      const { error } = sessionOutOfReach() ? { error: null } : await supabase.auth.signOut();
      if (error && !isAuthRetryableFetchError(error)) throw error;

      // No signal, so the server could not be told. Still sign this device out,
      // so the next person on a shared phone does not see these records.
      if (readStoredSession()) {
        signedOutOffline.current = true;
        removeStoredSession();
        applySession('SIGNED_OUT', null);
      }

      toast({
        title: t('auth.signed_out'),
        description: waiting > 0 ? t('sync.signed_out', { count: waiting }) : t('auth.you_have_been_signed_out'),
      });

      navigate('/login');
    } catch (error: unknown) {
      toast({
        title: t('auth.error'),
        description: errorMessage(error, t('auth.an_error_occurred_during_sign_out')),
        variant: 'destructive',
      });
    }
  };

  const userRole = currentOrganization ? roles[currentOrganization.id] ?? null : null;
  const organizationsReady = !!userId && organizationsLoadedFor === userId;

  const value = useMemo(
    () => ({
      session,
      user,
      organizations,
      currentOrganization,
      setCurrentOrganization,
      userRole,
      isLoadingOrganizations,
      organizationsReady,
      refreshOrganizations,
      signUp,
      signIn,
      signOut,
      loading,
    }),
    // signUp/signIn/signOut only close over navigate and toast.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [session, user, organizations, currentOrganization, setCurrentOrganization, userRole, isLoadingOrganizations, organizationsReady, refreshOrganizations, loading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
