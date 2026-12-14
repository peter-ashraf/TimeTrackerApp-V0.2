// Import the shared supabase client to avoid multiple instances
import { supabaseClient } from './supabaseClient';
import { pullWithAuthRecovery, CLOUD_AUTH_EVENT, CLOUD_AUTH_FAILURE_MESSAGE } from './authHealth.js';
import { withTimeout, isTimeoutError } from './asyncGuards.js';
import { hasOpenInterval, parseIntervals } from './timeEntrySyncPlanner.js';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_PUBLISHABLE_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

const parseTimeEntryRecord = (record) => {
  if (!record) return record;
  const intervals = parseIntervals(record.intervals);
  const openInterval = hasOpenInterval(intervals);
  return {
    ...record,
    intervals,
    hoursWorked: openInterval
      ? 0
      : (record.hoursWorked ?? (record.hours_worked != null ? parseFloat(record.hours_worked) : undefined)),
    extraHours: record.extraHours ?? (record.extra_hours != null ? parseFloat(record.extra_hours) : undefined),
    extraHoursWithFactor: record.extraHoursWithFactor ?? (record.extra_hours_with_factor != null ? parseFloat(record.extra_hours_with_factor) : undefined),
    hoursSpentOutside: record.hoursSpentOutside ?? (record.hours_spent_outside != null ? parseFloat(record.hours_spent_outside) : undefined),
    doubleHours: record.doubleHours ?? (record.double_hours != null ? Boolean(record.double_hours) : undefined),
    duration: record.duration != null && record.duration !== '' ? parseFloat(record.duration) : undefined,
  };
};

// True while the last getSession() did not answer in time. The auth client is
// then stuck behind its lock, and a refresh would only queue behind it too.
let authClientUnresponsive = false;

const getAccessToken = async () => {
  try {
    const { data } = await withTimeout(supabaseClient.auth.getSession(), 5000);
    authClientUnresponsive = false;
    return data?.session?.access_token || null;
  } catch (err) {
    if (isTimeoutError(err)) authClientUnresponsive = true;
    return null;
  }
};

// Shared so concurrent pulls trigger a single refresh (refresh tokens rotate).
// Bounded by a timeout so a pull never waits on it forever. The refresh itself
// runs under the auth lock and is bounded by the client's request timeout, so
// an abandoned refresh cannot hold the lock indefinitely.
let refreshInFlight = null;
const refreshSession = () => {
  if (authClientUnresponsive) return Promise.resolve(null);
  if (!refreshInFlight) {
    refreshInFlight = withTimeout(supabaseClient.auth.refreshSession(), 10000)
      .catch(() => null)
      .finally(() => { refreshInFlight = null; });
  }
  return refreshInFlight;
};

const reportCloudAuthFailure = () => {
  try {
    window.__ttCloudAuthFailure = CLOUD_AUTH_FAILURE_MESSAGE;
    window.dispatchEvent(new CustomEvent(CLOUD_AUTH_EVENT, { detail: { message: CLOUD_AUTH_FAILURE_MESSAGE } }));
  } catch (_) { /* non-browser */ }
};

const pullWithAuth = (fetchFn) => pullWithAuthRecovery({
  fetchFn, getAccessToken, refreshSession, onFailure: reportCloudAuthFailure,
});

export const supabaseData = {
  // Cloud pulls with auth recovery: refresh the session once, then surface a
  // visible message and throw. They never turn an auth failure into [] / null.
  getTimeEntriesWithAuthRecovery(userId, options) {
    return pullWithAuth(() => this.getTimeEntries(userId, options));
  },
  getPayPeriodsWithAuthRecovery(userId) {
    return pullWithAuth(() => this.getPayPeriods(userId));
  },
  getCurrentPayPeriodWithAuthRecovery(userId) {
    // A user may legitimately have no current period (null), so only auth errors count here.
    return pullWithAuthRecovery({
      fetchFn: () => this.getCurrentPayPeriod(userId),
      getAccessToken: async () => (await getAccessToken()) || null,
      refreshSession,
      onFailure: reportCloudAuthFailure,
    });
  },

  async getTimeEntries(userId, options = {}) {
    const timeoutMs = options.timeoutMs ?? 20000;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const { data, error } = await supabaseClient
        .from('time_entries')
        .select('*')
        .eq('user_id', userId)
        .order('date', { ascending: false })
        .abortSignal(controller.signal);

      if (error) {
        if (error.code === '401' || error.status === 401) {
          throw new Error('Unauthorized - session expired');
        }
        throw error;
      }
      return (data || []).map(parseTimeEntryRecord);
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error(`Supabase fetch timed out after ${Math.round(timeoutMs / 1000)} seconds`);
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  },

  async saveTimeEntry(userId, entry) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    try {
      const body = {
        user_id: userId,
        date: entry.date,
        intervals: entry.intervals,
        type: entry.type || 'Regular',
        duration: entry.duration,
        double_hours: entry.doubleHours,
        notes: entry.notes,
        hours_worked: entry.hoursWorked,
        extra_hours: entry.extraHours,
        extra_hours_with_factor: entry.extraHoursWithFactor,
        hours_spent_outside: entry.hoursSpentOutside,
        updated_at: new Date().toISOString()
      };

      const { data, error } = await supabaseClient
        .from('time_entries')
        .upsert(body, {
          onConflict: 'user_id,date',
          ignoreDuplicates: false
        })
        .select()
        .abortSignal(controller.signal);

      clearTimeout(timeoutId);

      if (error) {
        console.error('[Save] Error:', error);
        if (error.code === '401' || error.status === 401 || error.code === '403') {
          return null;
        }
        throw error;
      }

      return (data || []).map(parseTimeEntryRecord);

    } catch (error) {
      clearTimeout(timeoutId);
      console.error('[Save] Error:', error);

      if (error.name === 'AbortError' || error.message?.includes('timed out')) {
        return null;
      }
      throw error;
    }
  },

  async deleteTimeEntry({ id, userId, date }) {
    if (!id) {
      console.warn('[Delete] Entry id missing locally, resolving from server for date:', date);
      return { success: false, deletedFrom: 'none', reason: 'missing_id' };
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

    try {
      const { error } = await supabaseClient
        .from('time_entries')
        .delete()
        .eq('id', id)
        .abortSignal(controller.signal);

      clearTimeout(timeoutId);

      if (error) {
        console.error('[Delete] Error:', error);
        if (error.code === '404' || error.code === 'PGRST116') {
          return { success: true, deletedFrom: 'supabase' };
        }
        if (error.code === '401' || error.status === 401) {
          return { success: false, deletedFrom: 'none', reason: 'unauthorized' };
        }
        return { success: false, deletedFrom: 'none', reason: 'http_error' };
      }

      return { success: true, deletedFrom: 'supabase' };

    } catch (error) {
      clearTimeout(timeoutId);
      console.error('[Delete] Error:', error);

      if (error.name === 'AbortError') {
        return { success: false, deletedFrom: 'none', reason: 'timeout_or_permission' };
      }

      return { success: false, deletedFrom: 'none', reason: 'fetch_error' };
    }
  },

  async getUserProfile(userId) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    try {
      const { data, error } = await supabaseClient
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .single()
        .abortSignal(controller.signal);

      if (error) {
        if (error.code === 'PGRST116' || error.code === '406' || error.code === '404') {
          return null;
        }
        if (error.code === '401' || error.status === 401) {
          throw new Error('Unauthorized - session expired');
        }
        throw error;
      }
      return data;
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error('Request timed out');
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  },

  async saveUserProfile(userId, profileData) {
    try {
      let username = profileData.username;
      let email = profileData.email;

      if (!username || !email) {
        try {
          const { data: existingProfile } = await supabaseClient
            .from('profiles')
            .select('username, email')
            .eq('id', userId)
            .maybeSingle();

          username = username || existingProfile?.username || userId;
          email = email || existingProfile?.email || `${userId}@example.com`;
        } catch (e) {
          username = username || userId;
          email = email || `${userId}@example.com`;
        }
      }

      const baseFields = (fields) => ({
        username,
        email,
        ...fields,
        updated_at: new Date().toISOString()
      });

      // Update first (works with update-only RLS policies). Only when no row
      // exists (PGRST116, 0 rows) fall back to an upsert that creates it.
      const runUpdate = (fields) => supabaseClient
        .from('profiles')
        .update(baseFields(fields))
        .eq('id', userId)
        .select()
        .single();

      const runUpsert = (fields) => supabaseClient
        .from('profiles')
        .upsert({ id: userId, ...baseFields(fields) }, { onConflict: 'id' })
        .select()
        .single();

      const runSave = async (fields) => {
        let result = await runUpdate(fields);
        if (result.error?.code === 'PGRST116') {
          result = await runUpsert(fields);
        }
        return result;
      };

      let { data, error } = await runSave(profileData);

      // A column missing from the profiles table (PGRST204) fails the whole
      // save, which used to drop the display name too. Retry without it so
      // the remaining fields still save (applies to update and upsert paths).
      // Dropped columns are reported on the result as `_droppedColumns` so
      // callers can warn the user; see database/add-break-start-time.sql.
      const droppedColumns = [];
      let remaining = profileData;
      for (let i = 0; i < 5; i++) {
        const missingColumn = error?.code === 'PGRST204' &&
          error.message?.match(/'([^']+)' column/)?.[1];
        if (!missingColumn || !(missingColumn in remaining)) break;
        console.warn(`[supabaseData] profiles.${missingColumn} missing; saving without it`);
        droppedColumns.push(missingColumn);
        const { [missingColumn]: _omit, ...rest } = remaining;
        remaining = rest;
        ({ data, error } = await runSave(remaining));
      }

      if (error) throw error;
      if (data && droppedColumns.length) data._droppedColumns = droppedColumns;
      return data;
    } catch (error) {
      console.error('Error saving user profile:', error);
      if (error.code === 'PGRST205' || error.code === '23502' || error.code === '23514') {
        return null;
      }
      throw error;
    }
  },

  async getLeaveSettings(userId) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    try {
      const { data, error } = await supabaseClient
        .from('leave_settings')
        .select('*')
        .eq('user_id', userId)
        .single()
        .abortSignal(controller.signal);

      if (error) {
        if (error.code === 'PGRST116' || error.code === '406' || error.code === '404') {
          return null;
        }
        if (error.code === '401' || error.status === 401) {
          throw new Error('Unauthorized - session expired');
        }
        throw error;
      }
      return data;
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error('Request timed out');
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  },

  async saveLeaveSettings(userId, leaveSettings, options = {}) {
    const timeoutMs = options.timeoutMs ?? 20000;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const body = {
        user_id: userId,
        annual_vacation: leaveSettings.annual_vacation ?? leaveSettings.annualVacation ?? 10,
        sick_days: leaveSettings.sick_days ?? leaveSettings.sickDays ?? 7,
        personal_days: leaveSettings.personal_days ?? leaveSettings.personalDays ?? 2,
        used_vacation_days: leaveSettings.used_vacation_days ?? leaveSettings.usedVacationDays ?? 0,
        used_sick_days: leaveSettings.used_sick_days ?? leaveSettings.usedSickDays ?? 0,
        used_personal_days: leaveSettings.used_personal_days ?? leaveSettings.usedPersonalDays ?? 0,
        updated_at: new Date().toISOString()
      };

      const { data, error } = await supabaseClient
        .from('leave_settings')
        .upsert(body, {
          onConflict: 'user_id'
        })
        .select()
        .single()
        .abortSignal(controller.signal);

      if (error) throw error;
      return data;
    } catch (error) {
      console.error('Error saving leave settings:', error);
      if (error.name === 'AbortError') {
        throw new Error(`Leave settings save timed out after ${Math.round(timeoutMs / 1000)} seconds`);
      }
      if (error.code === 'PGRST205' || error.code === '23505') {
        return null;
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  },

  async suppressDailyReminder(userId, dateStr) {
    try {
      const { data, error } = await supabaseClient
        .from('reminder_logs')
        .upsert({
          user_id: userId,
          date: dateStr,
          suppressed: true
        }, {
          onConflict: 'user_id, date'
        });

      if (error) throw error;
      return true;
    } catch (error) {
      console.error('Error suppressing daily reminder:', error);
      return false;
    }
  },

  async getReminderPreferences(userId) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    try {
      const { data, error } = await supabaseClient
        .from('reminder_preferences')
        .select('*')
        .eq('user_id', userId)
        .single()
        .abortSignal(controller.signal);

      if (error) {
        if (error.code === 'PGRST116' || error.code === '406' || error.code === '404') {
          return null;
        }
        if (error.code === '401' || error.status === 401) {
          throw new Error('Unauthorized - session expired');
        }
        throw error;
      }
      return data;
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error('Request timed out');
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  },

  async saveReminderPreferences(userId, prefs) {
    try {
      const { data, error } = await supabaseClient
        .from('reminder_preferences')
        .upsert({
          user_id: userId,
          ...prefs,
          updated_at: new Date().toISOString()
        }, {
          onConflict: 'user_id'
        })
        .select()
        .single();

      if (error) throw error;
      return data;
    } catch (error) {
      console.error('Error saving reminder preferences:', error);
      if (error.code === 'PGRST205' || error.code === '23505') {
        return null;
      }
      throw error;
    }
  },

  async getPayPeriods(userId) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    try {
      const { data, error } = await supabaseClient
        .from('pay_periods')
        .select('*')
        .eq('user_id', userId)
        .order('start_date', { ascending: false })
        .abortSignal(controller.signal);

      if (error) {
        if (error.code === '401' || error.status === 401) {
          throw new Error('Unauthorized - session expired');
        }
        throw error;
      }
      return data || [];
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error('Request timed out');
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  },

  async savePayPeriod(userId, period) {
    try {
      const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (period.id && UUID_RE.test(String(period.id))) {
        const { data: updateData, error: updateError } = await supabaseClient
          .from('pay_periods')
          .update({
            label: period.label || period.name,
            start_date: period.startDate || period.start_date,
            end_date: period.endDate || period.end_date,
            is_active: period.is_active ?? false,
            is_current: period.is_current ?? false,
            updated_at: new Date().toISOString()
          })
          .eq('id', period.id)
          .eq('user_id', userId)
          .select()
          .single();

        if (updateError) {
          throw updateError;
        }
        return updateData;
      }

      const { data: insertData, error: insertError } = await supabaseClient
        .from('pay_periods')
        .insert({
          user_id: userId,
          start_date: period.startDate || period.start_date,
          end_date: period.endDate || period.end_date,
          label: period.label || period.name,
          is_active: period.is_active ?? false,
          is_current: period.is_current ?? false,
          created_at: period.created_at || new Date().toISOString(),
          updated_at: new Date().toISOString()
        })
        .select()
        .single();

      if (!insertError) {
        return insertData;
      }

      if (insertError.code === '23505' || insertError.code === 'PGRST116') {
        const { data: existingData } = await supabaseClient
          .from('pay_periods')
          .select('id')
          .eq('user_id', userId)
          .eq('start_date', period.startDate || period.start_date)
          .eq('end_date', period.endDate || period.end_date)
          .single();

        if (existingData) {
          const { data: updateData, error: updateError } = await supabaseClient
            .from('pay_periods')
            .update({
              label: period.label || period.name,
              start_date: period.startDate || period.start_date,
              end_date: period.endDate || period.end_date,
              is_active: period.is_active ?? false,
              is_current: period.is_current ?? false,
              updated_at: new Date().toISOString()
            })
            .eq('id', existingData.id)
            .select()
            .single();

          if (updateError) throw updateError;
          return updateData;
        }
      }

      throw insertError;
    } catch (error) {
      // Never swallow: callers keep the period queued and retry, so the error must surface.
      console.error('Error saving pay period:', error);
      throw error;
    }
  },

  async getCurrentPayPeriod(userId) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);
    try {
      const { data, error } = await supabaseClient
        .from('pay_periods')
        .select('*')
        .eq('user_id', userId)
        .eq('is_current', true)
        .single()
        .abortSignal(controller.signal);

      if (error) {
        if (error.code === 'PGRST116' || error.code === '406' || error.code === '404') {
          return null;
        }
        if (error.code === '401' || error.status === 401) {
          throw new Error('Unauthorized - session expired');
        }
        throw error;
      }
      return data;
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error('Request timed out');
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  },

  async deletePayPeriod(userId, periodId) {
    const { error } = await supabaseClient
      .from('pay_periods')
      .delete()
      .eq('user_id', userId)
      .eq('id', periodId);
    if (error) {
      console.error('Error deleting pay period:', error);
      throw error;
    }
    return true;
  },

  async setCurrentPayPeriod(userId, periodId) {
    try {
      await supabaseClient
        .from('pay_periods')
        .update({ is_current: false })
        .eq('user_id', userId)
        .eq('is_current', true);

      const { data, error } = await supabaseClient
        .from('pay_periods')
        .update({ is_current: true })
        .eq('user_id', userId)
        .eq('id', periodId)
        .select()
        .single();

      if (error) throw error;
      return data;
    } catch (error) {
      console.error('Error setting current pay period:', error);
      if (error.code === 'PGRST205') {
        return null;
      }
      throw error;
    }
  }
};
