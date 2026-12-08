import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  fetchUserAnalysisHistory,
  fetchUserEventRegistrations,
  fetchUserMemberships,
  fetchUserProfile,
  isSupabaseConfigured,
  saveAnalysisResult,
  supabase,
  upsertUserProfile,
  type AnalysisOutputData,
  type AnalysisResultRecord,
  type UserEventRegistrationRecord,
  type UserMembershipRecord,
  type UserProfile,
} from '../lib/supabase';

interface SignUpPayload {
  email: string;
  password: string;
  fullName: string;
  collegeName: string;
  yearOfStudy: string;
}

interface RunAnalysisPayload {
  title: string;
  focusArea: string;
  currentSkills: string;
  goals: string;
}

interface AuthContextValue {
  isSupabaseReady: boolean;
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  memberships: UserMembershipRecord[];
  eventRegistrations: UserEventRegistrationRecord[];
  analysisHistory: AnalysisResultRecord[];
  authLoading: boolean;
  dataLoading: boolean;
  authError: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (payload: SignUpPayload) => Promise<{ needsEmailConfirmation: boolean }>;
  signOut: () => Promise<void>;
  saveProfile: (updates: {
    fullName: string;
    collegeName: string;
    yearOfStudy: string;
    interests: string;
    motivation: string;
  }) => Promise<UserProfile>;
  runAndSaveAnalysis: (payload: RunAnalysisPayload) => Promise<AnalysisResultRecord>;
  refreshUserData: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [memberships, setMemberships] = useState<UserMembershipRecord[]>([]);
  const [eventRegistrations, setEventRegistrations] = useState<UserEventRegistrationRecord[]>(
    []
  );
  const [analysisHistory, setAnalysisHistory] = useState<AnalysisResultRecord[]>([]);
  const [authLoading, setAuthLoading] = useState<boolean>(isSupabaseConfigured);
  const [dataLoading, setDataLoading] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const loadUserRecords = useCallback(async (activeUser: User | null) => {
    if (!activeUser || !supabase) {
      setProfile(null);
      setMemberships([]);
      setEventRegistrations([]);
      setAnalysisHistory([]);
      return;
    }

    setDataLoading(true);
    try {
      const [loadedProfile, loadedMemberships, loadedEvents, loadedAnalyses] =
        await Promise.all([
          fetchUserProfile(activeUser.id),
          fetchUserMemberships(activeUser.id),
          fetchUserEventRegistrations(activeUser.id),
          fetchUserAnalysisHistory(activeUser.id),
        ]);

      if (loadedProfile) {
        setProfile(loadedProfile);
      } else {
        const meta = (activeUser.user_metadata || {}) as Record<string, string>;
        setProfile({
          id: activeUser.id,
          fullName: meta.full_name || '',
          email: activeUser.email || '',
          collegeName: meta.college_name || '',
          yearOfStudy: meta.year_of_study || '1st Year Undergraduate',
          interests: meta.interests || 'Technical Workshops & Hackathons',
          motivation: meta.motivation || '',
          role: 'member',
        });
      }
      setMemberships(loadedMemberships);
      setEventRegistrations(loadedEvents);
      setAnalysisHistory(loadedAnalyses);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to load your saved records.'
      );
    } finally {
      setDataLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false);
      return;
    }

    let mounted = true;

    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (!mounted) return;
        if (error) {
          setAuthError(error.message);
        }
        const activeSession = data.session ?? null;
        const activeUser = activeSession?.user ?? null;
        setSession(activeSession);
        setUser(activeUser);
        setAuthLoading(false);
        if (activeUser) {
          void loadUserRecords(activeUser);
        }
      })
      .catch((err) => {
        if (!mounted) return;
        setAuthError(
          err instanceof Error ? err.message : 'Could not restore authentication session.'
        );
        setAuthLoading(false);
      });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      const nextUser = nextSession?.user ?? null;
      setSession(nextSession);
      setUser(nextUser);
      void loadUserRecords(nextUser);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [loadUserRecords]);

  const signIn = async (email: string, password: string) => {
    if (!supabase) {
      throw new Error('Supabase credentials are not configured yet.');
    }
    setAuthError(null);
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) {
      throw new Error(error.message || 'Invalid email or password.');
    }
  };

  const signUp = async (
    payload: SignUpPayload
  ): Promise<{ needsEmailConfirmation: boolean }> => {
    if (!supabase) {
      throw new Error('Supabase credentials are not configured yet.');
    }
    setAuthError(null);
    const { data, error } = await supabase.auth.signUp({
      email: payload.email.trim(),
      password: payload.password,
      options: {
        data: {
          full_name: payload.fullName.trim(),
          college_name: payload.collegeName.trim(),
          year_of_study: payload.yearOfStudy,
        },
      },
    });
    if (error) {
      throw new Error(error.message || 'Unable to create your account.');
    }

    if (data.session && data.user) {
      await upsertUserProfile({
        id: data.user.id,
        fullName: payload.fullName,
        email: payload.email,
        collegeName: payload.collegeName,
        yearOfStudy: payload.yearOfStudy,
        interests: 'Technical Workshops & Hackathons',
        motivation: '',
      });
      await loadUserRecords(data.user);
      return { needsEmailConfirmation: false };
    }

    return { needsEmailConfirmation: true };
  };

  const signOut = async () => {
    if (!supabase) return;
    setAuthError(null);
    const { error } = await supabase.auth.signOut();
    if (error) {
      throw new Error(error.message || 'Unable to sign out right now.');
    }
    setProfile(null);
    setMemberships([]);
    setEventRegistrations([]);
    setAnalysisHistory([]);
  };

  const saveProfile = async (updates: {
    fullName: string;
    collegeName: string;
    yearOfStudy: string;
    interests: string;
    motivation: string;
  }): Promise<UserProfile> => {
    if (!user) {
      throw new Error('Please sign in first.');
    }
    const saved = await upsertUserProfile({
      id: user.id,
      email: user.email || profile?.email || '',
      ...updates,
    });
    setProfile(saved);
    return saved;
  };

  const runAndSaveAnalysis = async (
    payload: RunAnalysisPayload
  ): Promise<AnalysisResultRecord> => {
    if (!user || !session?.access_token) {
      throw new Error('Please sign in to run and save an AI analysis.');
    }

    const inputData = {
      focusArea: payload.focusArea.trim() || 'Technical Workshops & Hackathons',
      currentSkills: payload.currentSkills.trim(),
      goals: payload.goals.trim(),
      college: profile?.collegeName || undefined,
      yearOfStudy: profile?.yearOfStudy || undefined,
    };

    const response = await fetch('/api/ai/analyze', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({
        title: payload.title.trim(),
        ...inputData,
      }),
    });

    const data = (await response.json()) as {
      title?: string;
      resultData?: AnalysisOutputData;
      error?: string;
    };

    if (!response.ok || !data.resultData) {
      throw new Error(data.error || 'Unable to generate AI analysis right now.');
    }

    const saved = await saveAnalysisResult(
      {
        title: data.title || payload.title.trim() || `${inputData.focusArea} Analysis`,
        inputData,
        resultData: data.resultData,
      },
      user.id
    );

    setAnalysisHistory((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)]);
    return saved;
  };

  const refreshUserData = async () => {
    await loadUserRecords(user);
  };

  return (
    <AuthContext.Provider
      value={{
        isSupabaseReady: isSupabaseConfigured,
        session,
        user,
        profile,
        memberships,
        eventRegistrations,
        analysisHistory,
        authLoading,
        dataLoading,
        authError,
        signIn,
        signUp,
        signOut,
        saveProfile,
        runAndSaveAnalysis,
        refreshUserData,
        clearAuthError: () => setAuthError(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }
  return ctx;
}
