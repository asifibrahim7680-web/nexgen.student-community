import { createClient, type SupabaseClient } from '@supabase/supabase-js';

declare global {
  interface Window {
    __NEXORA_PUBLIC_ENV__?: {
      supabaseUrl?: string;
      supabasePublishableKey?: string;
    };
  }
}

const runtimeEnv =
  typeof window !== 'undefined' ? window.__NEXORA_PUBLIC_ENV__ : undefined;

const urlCandidates = [
  (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || '',
  (import.meta.env.NEXT_PUBLIC_SUPABASE_URL as string | undefined)?.trim() || '',
  (runtimeEnv?.supabaseUrl || '').trim(),
].filter(Boolean);

const isValidHttpUrl = (value: string) => /^https?:\/\/[^\s/$.?#].[^\s]*$/i.test(value);

const rawUrl = urlCandidates.find(isValidHttpUrl) || '';
export const hasInvalidSupabaseUrl = urlCandidates.length > 0 && rawUrl.length === 0;

const rawKey =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ||
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_DEFAULT_KEY as string | undefined)?.trim() ||
  (import.meta.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim() ||
  (import.meta.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string | undefined)?.trim() ||
  (runtimeEnv?.supabasePublishableKey || '').trim() ||
  '';

export const isSupabaseConfigured = Boolean(rawUrl.length > 0 && rawKey.length > 0);

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(rawUrl, rawKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  collegeName: string;
  yearOfStudy: string;
  interests: string;
  motivation: string;
  role: 'member' | 'organizer';
  updatedAt?: string;
}

export interface UserMembershipRecord {
  id: string;
  fullName: string;
  email: string;
  collegeName: string;
  yearOfStudy: string;
  interests: string;
  motivation: string;
  status: string;
  createdAt: string;
}

export interface UserEventRegistrationRecord {
  id: string;
  eventId: string;
  eventTitle: string;
  fullName: string;
  email: string;
  collegeName: string;
  notes: string;
  status: string;
  createdAt: string;
}

export interface AnalysisInputData {
  focusArea: string;
  currentSkills: string;
  goals: string;
  college?: string;
  yearOfStudy?: string;
}

export interface AnalysisOutputData {
  summary: string;
  strengths: string[];
  recommendedTracks: string[];
  nextSteps: string[];
  suggestedEvents: string[];
}

export interface AnalysisResultRecord {
  id: string;
  userId: string;
  title: string;
  inputData: AnalysisInputData;
  resultData: AnalysisOutputData;
  createdAt: string;
}

function generateClientRecordId(prefix: string): string {
  const bytes = new Uint8Array(3);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  const stamp = Date.now().toString(36).toUpperCase().slice(-5);
  return `${prefix}-${stamp}-${hex}`;
}

function isMissingSchemaError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = (error.code || '').toUpperCase();
  if (
    code === 'PGRST205' ||
    code === 'PGRST204' ||
    code === '42P01' ||
    code === '42703' ||
    code === '22P02'
  ) {
    return true;
  }
  const msg = (error.message || '').toLowerCase();
  return (
    msg.includes('could not find the table') ||
    msg.includes('schema cache') ||
    msg.includes('does not exist')
  );
}

export async function fetchUserProfile(userId: string): Promise<UserProfile | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('profiles')
    .select(
      'id, full_name, email, college_name, year_of_study, interests, motivation, role, updated_at'
    )
    .eq('id', userId)
    .maybeSingle();

  if (error) {
    if (isMissingSchemaError(error)) return null;
    throw new Error(error.message || 'Unable to load your profile.');
  }
  if (!data) return null;

  return {
    id: data.id,
    fullName: data.full_name || '',
    email: data.email || '',
    collegeName: data.college_name || '',
    yearOfStudy: data.year_of_study || '1st Year Undergraduate',
    interests: data.interests || 'Technical Workshops & Hackathons',
    motivation: data.motivation || '',
    role: data.role === 'organizer' ? 'organizer' : 'member',
    updatedAt: data.updated_at || undefined,
  };
}

export async function upsertUserProfile(profile: {
  id: string;
  fullName: string;
  email: string;
  collegeName: string;
  yearOfStudy: string;
  interests: string;
  motivation: string;
}): Promise<UserProfile> {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }

  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from('profiles')
    .upsert(
      {
        id: profile.id,
        full_name: profile.fullName.trim(),
        email: profile.email.trim(),
        college_name: profile.collegeName.trim(),
        year_of_study: profile.yearOfStudy,
        interests: profile.interests,
        motivation: profile.motivation.trim(),
        updated_at: now,
      },
      { onConflict: 'id' }
    )
    .select(
      'id, full_name, email, college_name, year_of_study, interests, motivation, role, updated_at'
    )
    .single();

  if (error && isMissingSchemaError(error)) {
    const { error: metaError } = await supabase.auth.updateUser({
      data: {
        full_name: profile.fullName.trim(),
        college_name: profile.collegeName.trim(),
        year_of_study: profile.yearOfStudy,
        interests: profile.interests,
        motivation: profile.motivation.trim(),
      },
    });
    if (metaError) {
      throw new Error(metaError.message || 'Unable to save profile details.');
    }
    return {
      id: profile.id,
      fullName: profile.fullName.trim(),
      email: profile.email.trim(),
      collegeName: profile.collegeName.trim(),
      yearOfStudy: profile.yearOfStudy,
      interests: profile.interests,
      motivation: profile.motivation.trim(),
      role: 'member',
      updatedAt: now,
    };
  }

  if (error || !data) {
    throw new Error(error?.message || 'Unable to save profile details.');
  }

  return {
    id: data.id,
    fullName: data.full_name || '',
    email: data.email || '',
    collegeName: data.college_name || '',
    yearOfStudy: data.year_of_study || '1st Year Undergraduate',
    interests: data.interests || 'Technical Workshops & Hackathons',
    motivation: data.motivation || '',
    role: data.role === 'organizer' ? 'organizer' : 'member',
    updatedAt: data.updated_at || undefined,
  };
}

function isMissingColumnError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = (error.code || '').toUpperCase();
  if (code === 'PGRST204' || code === '42703') {
    return true;
  }
  const msg = (error.message || '').toLowerCase();
  return msg.includes('could not find the') && msg.includes('column');
}

function formatMembershipSupabaseError(
  error: { code?: string; message?: string },
  hasUserId: boolean
): string {
  const code = (error.code || '').toUpperCase();
  const msg = (error.message || '').toLowerCase();

  if (code === '42501' || msg.includes('row-level security')) {
    return hasUserId
      ? 'Your account does not have permission to submit this membership under the current database security policy.'
      : 'Please sign in to your Nexora Member Account first so your membership can be saved with your user ID.';
  }
  if (code === '23502' && msg.includes('user_id')) {
    return 'Please sign in to your Nexora Member Account before submitting your membership application.';
  }
  if (code === '23505') {
    return 'A membership application with these details has already been submitted.';
  }
  if (code === 'PGRST205' || code === '42P01') {
    return 'Could not find the student_memberships table in Supabase. Please reload your Supabase schema cache and try again.';
  }
  return error.message || 'Unable to submit membership request.';
}

export async function fetchUserMemberships(
  userId: string
): Promise<UserMembershipRecord[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('student_memberships')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) {
    if (isMissingSchemaError(error)) return [];
    throw new Error(error.message || 'Unable to load membership history.');
  }

  return (data || []).map((row: Record<string, unknown>) => ({
    id: String(row.id ?? ''),
    fullName: String(row.full_name ?? ''),
    email: String(row.email ?? ''),
    collegeName: String(row.college ?? row.college_name ?? ''),
    yearOfStudy: String(row.year_of_study ?? ''),
    interests: String(row.interests ?? ''),
    motivation: String(row.motivation ?? ''),
    status: String(row.status ?? 'pending'),
    createdAt: String(row.created_at ?? ''),
  }));
}

export async function fetchUserEventRegistrations(
  userId: string
): Promise<UserEventRegistrationRecord[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('event_registrations')
    .select(
      'id, event_id, event_title, full_name, email, college_name, notes, status, created_at'
    )
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error) {
    if (isMissingSchemaError(error)) return [];
    throw new Error(error.message || 'Unable to load event registrations.');
  }

  return (data || []).map((row) => ({
    id: row.id,
    eventId: row.event_id,
    eventTitle: row.event_title,
    fullName: row.full_name,
    email: row.email,
    collegeName: row.college_name,
    notes: row.notes || '',
    status: row.status,
    createdAt: row.created_at,
  }));
}

export async function submitMembershipRecord(
  payload: {
    fullName: string;
    email: string;
    college?: string;
    collegeName?: string;
    yearOfStudy: string;
    interests: string;
    motivation: string;
  },
  userId?: string | null
): Promise<{ id: string }> {
  const collegeValue = (payload.college ?? payload.collegeName ?? '').trim();

  if (supabase) {
    let resolvedUserId = userId ?? null;
    try {
      const { data: authData } = await supabase.auth.getUser();
      if (authData.user?.id) {
        resolvedUserId = authData.user.id;
      }
    } catch {
      // Keep fallback userId from AuthContext if getUser() fails transiently.
    }

    const baseRow = {
      user_id: resolvedUserId,
      full_name: payload.fullName.trim(),
      email: payload.email.trim(),
      college: collegeValue,
      year_of_study: payload.yearOfStudy.trim(),
    };

    const insertAttempts: Record<string, unknown>[] = [
      {
        ...baseRow,
        interests: payload.interests.trim(),
        motivation: payload.motivation.trim(),
      },
      {
        ...baseRow,
        interests: payload.interests.trim(),
      },
      baseRow,
    ];

    let lastError: { code?: string; message?: string } | null = null;
    let inserted = false;

    for (const candidateRow of insertAttempts) {
      const { error } = await supabase
        .from('student_memberships')
        .insert(candidateRow);

      if (!error) {
        inserted = true;
        lastError = null;
        break;
      }

      lastError = error;
      if (!isMissingColumnError(error)) {
        break;
      }
    }

    if (!inserted && lastError) {
      throw new Error(formatMembershipSupabaseError(lastError, Boolean(resolvedUserId)));
    }

    let recordId = 'SUBMITTED';
    if (resolvedUserId) {
      const { data: latestRow } = await supabase
        .from('student_memberships')
        .select('id')
        .eq('user_id', resolvedUserId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (latestRow && latestRow.id !== undefined && latestRow.id !== null) {
        recordId = `MEM-${String(latestRow.id)}`;
      }
    }

    return { id: recordId };
  }

  const response = await fetch('/api/memberships', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: payload.fullName,
      email: payload.email,
      collegeName: collegeValue,
      yearOfStudy: payload.yearOfStudy,
      interests: payload.interests,
      motivation: payload.motivation,
    }),
  });
  const result = (await response.json()) as { id?: string; error?: string };
  if (!response.ok || !result.id) {
    throw new Error(result.error || 'Unable to submit membership request.');
  }
  return { id: result.id };
}

export async function fetchUserAnalysisHistory(
  userId: string
): Promise<AnalysisResultRecord[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('analysis_results')
    .select('id, user_id, title, input_data, result_data, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(25);

  if (error) {
    if (isMissingSchemaError(error)) return [];
    const code = (error.code || '').toUpperCase();
    if (code === '42501') {
      throw new Error(
        'Unable to read analysis history due to Row-Level Security policy on analysis_results.'
      );
    }
    throw new Error(error.message || 'Unable to load previous analysis history.');
  }

  const toList = (val: unknown): string[] =>
    Array.isArray(val) ? val.map((v) => String(v)).filter(Boolean) : [];

  return (data || []).map((row: Record<string, unknown>) => {
    const rawInput =
      row.input_data && typeof row.input_data === 'object'
        ? (row.input_data as Record<string, unknown>)
        : {};
    const rawResult =
      row.result_data && typeof row.result_data === 'object'
        ? (row.result_data as Record<string, unknown>)
        : {};

    return {
      id: String(row.id ?? ''),
      userId: String(row.user_id ?? userId),
      title: String(row.title ?? 'Student Growth Analysis'),
      inputData: {
        focusArea: String(rawInput.focusArea ?? rawInput.focus_area ?? 'General Growth'),
        currentSkills: String(rawInput.currentSkills ?? rawInput.current_skills ?? ''),
        goals: String(rawInput.goals ?? rawInput.prompt ?? ''),
        college: rawInput.college ? String(rawInput.college) : undefined,
        yearOfStudy: rawInput.yearOfStudy ? String(rawInput.yearOfStudy) : undefined,
      },
      resultData: {
        summary: String(rawResult.summary ?? rawResult.text ?? ''),
        strengths: toList(rawResult.strengths),
        recommendedTracks: toList(rawResult.recommendedTracks ?? rawResult.recommended_tracks),
        nextSteps: toList(rawResult.nextSteps ?? rawResult.next_steps),
        suggestedEvents: toList(rawResult.suggestedEvents ?? rawResult.suggested_events),
      },
      createdAt: String(row.created_at ?? ''),
    };
  });
}

export async function saveAnalysisResult(
  payload: {
    title: string;
    inputData: AnalysisInputData;
    resultData: AnalysisOutputData;
  },
  userId?: string | null
): Promise<AnalysisResultRecord> {
  if (!supabase) {
    throw new Error('Supabase is not configured.');
  }

  let resolvedUserId = userId ?? null;
  try {
    const { data: authData } = await supabase.auth.getUser();
    if (authData.user?.id) {
      resolvedUserId = authData.user.id;
    }
  } catch {
    // Keep provided userId if getUser fails transiently.
  }

  if (!resolvedUserId) {
    throw new Error('Please sign in to save your AI analysis results.');
  }

  const cleanTitle = payload.title.trim() || 'Student Growth Analysis';
  const { error } = await supabase.from('analysis_results').insert({
    user_id: resolvedUserId,
    title: cleanTitle,
    input_data: payload.inputData,
    result_data: payload.resultData,
  });

  if (error) {
    const code = (error.code || '').toUpperCase();
    const msg = (error.message || '').toLowerCase();
    if (code === '42501' || msg.includes('row-level security')) {
      throw new Error(
        'Permission denied when saving to analysis_results. Ensure your Row-Level Security INSERT policy allows auth.uid() = user_id.'
      );
    }
    if (code === 'PGRST205' || code === '42P01') {
      throw new Error(
        'Could not find the analysis_results table in Supabase. Please verify the table exists and reload the schema cache.'
      );
    }
    throw new Error(error.message || 'Unable to save analysis result to Supabase.');
  }

  const now = new Date().toISOString();
  const { data: latestRow } = await supabase
    .from('analysis_results')
    .select('id, created_at')
    .eq('user_id', resolvedUserId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  return {
    id: latestRow?.id !== undefined && latestRow?.id !== null ? String(latestRow.id) : `AN-${Date.now()}`,
    userId: resolvedUserId,
    title: cleanTitle,
    inputData: payload.inputData,
    resultData: payload.resultData,
    createdAt: latestRow?.created_at ? String(latestRow.created_at) : now,
  };
}

export async function submitEventRegistrationRecord(
  payload: {
    eventId: string;
    eventTitle: string;
    fullName: string;
    email: string;
    collegeName: string;
    notes: string;
  },
  userId?: string | null
): Promise<{ id: string }> {
  if (supabase) {
    let resolvedUserId = userId ?? null;
    try {
      const { data: authData } = await supabase.auth.getUser();
      if (authData.user?.id) {
        resolvedUserId = authData.user.id;
      }
    } catch {
      // Keep fallback userId
    }

    const id = generateClientRecordId('EVT');
    const { error } = await supabase.from('event_registrations').insert({
      id,
      user_id: resolvedUserId,
      event_id: payload.eventId,
      event_title: payload.eventTitle,
      full_name: payload.fullName.trim(),
      email: payload.email.trim(),
      college_name: payload.collegeName.trim(),
      notes: payload.notes.trim(),
      status: 'registered',
    });

    if (!error) {
      return { id };
    }
    if (!isMissingSchemaError(error)) {
      throw new Error(error.message || 'Could not record registration.');
    }
  }

  const response = await fetch('/api/events/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const result = (await response.json()) as { id?: string; error?: string };
  if (!response.ok || !result.id) {
    throw new Error(result.error || 'Could not record registration.');
  }
  return { id: result.id };
}

export async function submitCommunityEnquiryRecord(
  payload: {
    fullName: string;
    email: string;
    collegeOrOrg: string;
    enquiryType: string;
    subject: string;
    message: string;
  },
  userId?: string | null
): Promise<{ id: string }> {
  if (supabase) {
    let resolvedUserId = userId ?? null;
    try {
      const { data: authData } = await supabase.auth.getUser();
      if (authData.user?.id) {
        resolvedUserId = authData.user.id;
      }
    } catch {
      // Keep fallback userId
    }

    const id = generateClientRecordId('ENQ');
    const { error } = await supabase.from('community_enquiries').insert({
      id,
      user_id: resolvedUserId,
      full_name: payload.fullName.trim(),
      email: payload.email.trim(),
      college_or_org: payload.collegeOrOrg.trim(),
      enquiry_type: payload.enquiryType,
      subject: payload.subject.trim() || payload.enquiryType,
      message: payload.message.trim(),
      status: 'new',
    });

    if (!error) {
      return { id };
    }
    if (!isMissingSchemaError(error)) {
      throw new Error(error.message || 'Could not send enquiry.');
    }
  }

  const response = await fetch('/api/enquiries', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const result = (await response.json()) as { id?: string; error?: string };
  if (!response.ok || !result.id) {
    throw new Error(result.error || 'Could not send message.');
  }
  return { id: result.id };
}
