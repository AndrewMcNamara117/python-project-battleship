import type { SupabaseClient } from '@supabase/supabase-js';
import { parseTimeToSeconds, startOfMonth, startOfWeek, toISODate } from '@/lib/domain/dates';
import { currentStreakWeeks } from '@/lib/domain/forge-score';
import type {
  AcceptanceOutcome,
  Achievement,
  ApplicationStatus,
  CheckIn,
  CoachNote,
  CoachingApplication,
  CommunityEvent,
  CommunityPost,
  CompletedWorkout,
  ForgeScoreEvent,
  Goal,
  Integration,
  IntegrationProvider,
  ISODate,
  LeaderboardCategory,
  LeaderboardEntry,
  LeaderboardScope,
  Message,
  Notification,
  OnboardingData,
  Profile,
  Program,
  Race,
  ScheduledWorkout,
  StrengthSession,
  Subscription,
  UUID,
} from '@/lib/domain/types';
import type { Challenge, ChallengeDraft, ChallengeSummary } from '@/lib/domain/challenges';
import type { EffortDraft, Segment, SegmentDraft, SegmentEffort, SegmentLeader } from '@/lib/activity/segments';
import type { Activity, ActivityComment, ActivityDraft, ActivitySocial, ActivityVisibility, FeedItem } from '@/lib/activity/types';
import type {
  BlockWithWeeks,
  ProgramBlock,
  ProgramWeek,
  SessionComponent,
  SessionComponentDraft,
  SessionRevision,
} from '@/lib/domain/programme';
import type {
  LibraryQuery,
  ProgramTemplateItem,
  StrengthExercise,
  StrengthTemplate,
  WeekVolume,
  WorkoutTemplate,
} from '@/lib/domain/library';
import type {
  AssignmentConflict,
  AssignmentPreview,
  ExtractionMetadata,
  ExtractionNote,
  ExtractionPreview,
  ProgramTemplate,
  ProgramTemplateBlock,
  ProgramTemplateDetail,
  ProgramTemplateSlot,
  ProgramTemplateWeek,
  TemplateWeekVolume,
} from '@/lib/domain/programme-template';
import { buildAssignmentPreview } from '@/lib/domain/assignment-preview';
import { rosterFromRows } from './roster-row';
import { buildExtractionPreview } from '@/lib/domain/extraction-preview';
import { buildSessionHistory, toCheckInContext } from '@/lib/domain/adaptation';
import { rankEntries } from '@/lib/domain/roster';
import { DEFAULT_PREFERENCES } from '@/lib/domain/notifications';
import { MAX_ATTEMPTS } from '@/lib/domain/retry';
import type { BatchAction, BatchOutcome } from '@/lib/domain/batch';
import type {
  ChannelName, NotificationDraft, NotificationPayload, NotificationPreferences,
} from '@/lib/domain/notifications';
import type { BatchHistoryRow, DeliveryAttempt, FeedCursor, NotificationItem, PendingDelivery } from './repo';
import { CLAIM_LEASE_MS } from './repo';
import type { RosterEntry } from '@/lib/domain/roster';
import type {
  CheckInContext,
  SessionHistory,
  ShiftRow,
  VolumeRow,
  WeekSession,
} from '@/lib/domain/adaptation';
import type {
  IronMilesRepo,
  LibraryKind,
  ProgramTemplateDraft,
  StrengthExerciseDraft,
  TemplateBlockDraft,
  TemplateSlotDraft,
  TemplateWeekDraft,
  StrengthTemplateDraft,
  TemplateComponentDraft,
  WorkoutTemplateDraft,
} from './repo';

/* eslint-disable @typescript-eslint/no-explicit-any */

import { profileFieldsFromOnboarding } from '@/lib/domain/onboarding-map';

/**
 * Postgres-backed implementation. Every call goes through a request-scoped
 * client carrying the user's JWT, so row-level security — not this file — is
 * what actually enforces who can read and write what. The mappers below only
 * translate snake_case rows into the domain shapes.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Below Supabase's default max-rows, so a full page is never silently a short one. */
const PAGE_ROWS = 500;

/** Every activities column but series and splits: see listActivities. */
const ACTIVITY_LIST_COLUMNS =
  'id, athlete_id, source, format, fingerprint, name, sport, started_at, local_date, distance_m, moving_s, elapsed_s, ' +
  'avg_pace_sec_per_km, avg_hr, max_hr, ascent_m, descent_m, route, privacy_trim_m, hr_histogram, best_efforts, ' +
  'scheduled_workout_id, completed_workout_id, visibility, created_at';

export class SupabaseRepo implements IronMilesRepo {
  readonly mode = 'supabase' as const;

  private readonly db: SupabaseClient;

  // written out rather than as a parameter property so the file can be loaded
  // by node's type-stripping test runner, which does not support that syntax
  constructor(db: SupabaseClient) {
    this.db = db;
  }

  /**
   * Every row, a page at a time. PostgREST stops a response at its max-rows
   * (1000 on Supabase) without an error, so a read that must be complete —
   * every record, every effort, every point — cannot be one request. `build`
   * makes a fresh, totally ordered query for each page.
   */
  private async allPages<T>(build: () => any, map: (row: any) => T, max = Infinity): Promise<T[]> {
    const out: T[] = [];
    for (let from = 0; from < max; from += PAGE_ROWS) {
      const to = Math.min(from + PAGE_ROWS, max) - 1;
      const { data, error } = await build().range(from, to);
      if (error) throw new Error(error.message);
      const page = (data ?? []) as any[];
      out.push(...page.map(map));
      if (page.length < to - from + 1) break;
    }
    return out;
  }

  private async rows<T>(query: PromiseLike<{ data: any; error: any }>, map: (row: any) => T): Promise<T[]> {
    const { data, error } = await query;
    if (error) throw new Error(error.message);
    return (data ?? []).map(map);
  }

  private async one<T>(query: PromiseLike<{ data: any; error: any }>, map: (row: any) => T): Promise<T | null> {
    const { data, error } = await query;
    // PGRST116 = "no rows", which is an empty result, not a failure
    if (error && error.code !== 'PGRST116') throw new Error(error.message);
    return data ? map(data) : null;
  }

  /* ---------- mappers ---------- */

  private toProfile = (r: any): Profile => ({
    id: r.id,
    role: r.role,
    fullName: r.full_name,
    email: r.email,
    avatarUrl: r.avatar_url,
    dateOfBirth: r.date_of_birth,
    location: r.location,
    timezone: r.timezone,
    units: r.units,
    createdAt: r.created_at,
    onboardedAt: r.onboarded_at,
    healthDataConsentAt: r.health_data_consent_at,
    leaderboardOptIn: r.leaderboard_opt_in,
    forgeAssistantEnabled: r.forge_assistant_enabled,
    experienceLevel: r.experience_level ?? null,
    trainingPhase: r.training_phase ?? null,
    preferredTrainingDays: r.preferred_training_days ?? [],
    availableTrainingDays: r.available_training_days ?? [],
    typicalSessionMinutes: r.typical_session_minutes ?? null,
    currentWeeklyKm: r.current_weekly_km == null ? null : Number(r.current_weekly_km),
    gymAccess: r.gym_access ?? null,
    equipment: r.equipment ?? [],
    injuryNotes: r.injury_notes ?? null,
    limitationsNotes: r.limitations_notes ?? null,
    maxHeartRate: r.max_heart_rate ?? null,
    privacyTrimM: r.privacy_trim_m ?? 200,
    shareActivitiesDefault: r.share_activities_default ?? false,
    notifySocial: r.notify_social ?? true,
  });

  private toActivity = (r: any): Activity => ({
    id: r.id,
    athleteId: r.athlete_id,
    source: r.source,
    format: r.format,
    fingerprint: r.fingerprint,
    name: r.name,
    sport: r.sport,
    startedAt: r.started_at,
    localDate: r.local_date,
    distanceM: r.distance_m,
    movingS: r.moving_s,
    elapsedS: r.elapsed_s,
    avgPaceSecPerKm: r.avg_pace_sec_per_km,
    avgHr: r.avg_hr,
    maxHr: r.max_hr,
    ascentM: r.ascent_m,
    descentM: r.descent_m,
    route: r.route,
    privacyTrimM: r.privacy_trim_m,
    splits: r.splits ?? [],
    series: r.series ?? [],
    hrHistogram: r.hr_histogram ?? [],
    bestEfforts: r.best_efforts ?? [],
    scheduledWorkoutId: r.scheduled_workout_id,
    completedWorkoutId: r.completed_workout_id,
    visibility: r.visibility,
    createdAt: r.created_at,
  });

  private toFeedItem = (r: any): FeedItem => ({
    id: r.id,
    athleteId: r.athlete_id,
    athleteName: r.athlete_name,
    trainingGroup: r.training_group ?? null,
    name: r.name,
    sport: r.sport,
    startedAt: r.started_at,
    localDate: r.local_date,
    distanceM: r.distance_m,
    movingS: r.moving_s,
    avgPaceSecPerKm: r.avg_pace_sec_per_km,
    ascentM: r.ascent_m,
    route: r.route,
    privacyTrimM: r.privacy_trim_m,
    kudosCount: r.kudos_count,
    commentCount: r.comment_count,
    viewerKudos: r.viewer_kudos,
  });

  private toSegment = (r: any): Segment => ({
    id: r.id,
    name: r.name,
    description: r.description ?? '',
    route: r.route,
    distanceM: r.distance_m,
    createdBy: r.created_by,
    archived: r.archived,
    createdAt: r.created_at,
  });

  private toEffort = (r: any): SegmentEffort => ({
    id: r.id,
    segmentId: r.segment_id,
    activityId: r.activity_id,
    athleteId: r.athlete_id,
    startedAt: r.started_at,
    elapsedS: r.elapsed_s,
  });

  private toChallenge = (r: any): Challenge => ({
    id: r.id,
    name: r.name,
    description: r.description ?? '',
    metric: r.metric,
    target: Number(r.target),
    startsOn: r.starts_on,
    endsOn: r.ends_on,
    createdBy: r.created_by,
    archived: r.archived,
    createdAt: r.created_at,
  });

  private toScheduled = (r: any): ScheduledWorkout => ({
    id: r.id,
    programId: r.program_id,
    programWeekId: r.program_week_id ?? null,
    athleteId: r.athlete_id,
    date: r.date,
    slot: r.slot,
    status: r.status,
    name: r.name,
    type: r.type,
    basis: r.basis,
    intensity: r.intensity,
    distanceKm: r.distance_km == null ? null : Number(r.distance_km),
    durationMinutes: r.duration_minutes,
    paceRange:
      r.pace_min_sec_km == null || r.pace_max_sec_km == null
        ? null
        : { minSecPerKm: r.pace_min_sec_km, maxSecPerKm: r.pace_max_sec_km },
    hrZone: r.hr_zone,
    rpeTarget: r.rpe_target,
    warmUp: r.warm_up,
    mainSet: r.main_set,
    coolDown: r.cool_down,
    notes: r.notes,
    coachNote: r.coach_note,
    strengthTemplateId: r.strength_template_id,
    raceId: r.race_id,
    sourceWorkoutTemplateId: r.source_workout_template_id ?? null,
    sourceStrengthTemplateId: r.source_strength_template_id ?? null,
    prescriptionRevision: r.prescription_revision ?? 1,
    createdAt: r.created_at,
  });

  private fromScheduled = (w: ScheduledWorkout) => ({
    id: w.id,
    program_id: w.programId,
    program_week_id: w.programWeekId,
    athlete_id: w.athleteId,
    date: w.date,
    slot: w.slot,
    status: w.status,
    name: w.name,
    type: w.type,
    basis: w.basis,
    intensity: w.intensity,
    distance_km: w.distanceKm,
    duration_minutes: w.durationMinutes,
    pace_min_sec_km: w.paceRange?.minSecPerKm ?? null,
    pace_max_sec_km: w.paceRange?.maxSecPerKm ?? null,
    hr_zone: w.hrZone,
    rpe_target: w.rpeTarget,
    warm_up: w.warmUp,
    main_set: w.mainSet,
    cool_down: w.coolDown,
    notes: w.notes,
    coach_note: w.coachNote,
    strength_template_id: w.strengthTemplateId,
    race_id: w.raceId,
    source_workout_template_id: w.sourceWorkoutTemplateId,
    source_strength_template_id: w.sourceStrengthTemplateId,
  });

  private toCompleted = (r: any): CompletedWorkout => ({
    id: r.id,
    scheduledWorkoutId: r.scheduled_workout_id,
    athleteId: r.athlete_id,
    date: r.date,
    type: r.type,
    actualDistanceKm: r.actual_distance_km == null ? null : Number(r.actual_distance_km),
    actualDurationMinutes: r.actual_duration_minutes,
    averagePaceSecPerKm: r.average_pace_sec_per_km,
    averageHeartRate: r.average_heart_rate,
    maxHeartRate: r.max_heart_rate,
    rpe: r.rpe,
    sessionRating: r.session_rating,
    soreness: r.soreness,
    athleteNotes: r.athlete_notes,
    source: r.source,
    createdAt: r.created_at,
  });

  private toCheckIn = (r: any): CheckIn => ({
    id: r.id,
    athleteId: r.athlete_id,
    weekStart: r.week_start,
    scores: {
      fatigue: r.fatigue,
      sleep: r.sleep,
      soreness: r.soreness,
      stress: r.stress,
      motivation: r.motivation,
      confidence: r.confidence,
      trainingDifficulty: r.training_difficulty,
    },
    wentWell: r.went_well,
    feltDifficult: r.felt_difficult,
    painOrNiggles: r.pain_or_niggles,
    affectingTraining: r.affecting_training,
    confidenceNextWeek: r.confidence_next_week,
    forCoach: r.for_coach,
    attentionLevel: r.attention_level,
    attentionReasons: r.attention_reasons ?? [],
    reviewedByCoachAt: r.reviewed_by_coach_at,
    acknowledgedAt: r.acknowledged_at ?? null,
    acknowledgedBy: r.acknowledged_by ?? null,
    respondedAt: r.responded_at ?? null,
    coachResponse: r.coach_response,
    submittedAt: r.submitted_at,
  });

  private toStrengthSession = (r: any): StrengthSession => ({
    id: r.id,
    athleteId: r.athlete_id,
    scheduledWorkoutId: r.scheduled_workout_id,
    templateId: r.template_id,
    date: r.date,
    status: r.status,
    logs: r.logs ?? [],
    durationMinutes: r.duration_minutes,
    notes: r.notes,
    completedAt: r.completed_at,
    isOwn: r.is_own ?? false,
    name: r.name ?? null,
    plan: r.plan ?? null,
  });

  private toRace = (r: any): Race => ({
    id: r.id,
    name: r.name,
    date: r.date,
    location: r.location,
    eventType: r.event_type,
    distanceKm: r.distance_km == null ? null : Number(r.distance_km),
    elevationM: r.elevation_m,
    url: r.url,
    createdBy: r.created_by,
  });

  private toMessage = (r: any): Message => ({
    id: r.id,
    threadId: r.thread_id,
    senderId: r.sender_id,
    recipientId: r.recipient_id,
    body: r.body,
    authorKind: r.author_kind,
    readAt: r.read_at,
    createdAt: r.created_at,
  });

  /* ---------- identity ---------- */

  getProfile(userId: UUID) {
    return this.one(this.db.from('profiles').select('*').eq('id', userId).maybeSingle(), this.toProfile);
  }

  async updateProfile(userId: UUID, patch: Partial<Profile>): Promise<Profile> {
    // role is deliberately absent: the schema trigger rejects role changes anyway
    const row: Record<string, unknown> = {};
    if (patch.fullName !== undefined) row.full_name = patch.fullName;
    if (patch.avatarUrl !== undefined) row.avatar_url = patch.avatarUrl;
    if (patch.dateOfBirth !== undefined) row.date_of_birth = patch.dateOfBirth;
    if (patch.location !== undefined) row.location = patch.location;
    if (patch.timezone !== undefined) row.timezone = patch.timezone;
    if (patch.units !== undefined) row.units = patch.units;
    if (patch.leaderboardOptIn !== undefined) row.leaderboard_opt_in = patch.leaderboardOptIn;
    if (patch.forgeAssistantEnabled !== undefined) row.forge_assistant_enabled = patch.forgeAssistantEnabled;
    if (patch.healthDataConsentAt !== undefined) row.health_data_consent_at = patch.healthDataConsentAt;
    if (patch.onboardedAt !== undefined) row.onboarded_at = patch.onboardedAt;
    if (patch.experienceLevel !== undefined) row.experience_level = patch.experienceLevel;
    if (patch.trainingPhase !== undefined) row.training_phase = patch.trainingPhase;
    if (patch.preferredTrainingDays !== undefined) row.preferred_training_days = patch.preferredTrainingDays;
    if (patch.availableTrainingDays !== undefined) row.available_training_days = patch.availableTrainingDays;
    if (patch.typicalSessionMinutes !== undefined) row.typical_session_minutes = patch.typicalSessionMinutes;
    if (patch.currentWeeklyKm !== undefined) row.current_weekly_km = patch.currentWeeklyKm;
    if (patch.gymAccess !== undefined) row.gym_access = patch.gymAccess;
    if (patch.equipment !== undefined) row.equipment = patch.equipment;
    if (patch.injuryNotes !== undefined) row.injury_notes = patch.injuryNotes;
    if (patch.limitationsNotes !== undefined) row.limitations_notes = patch.limitationsNotes;
    if (patch.maxHeartRate !== undefined) row.max_heart_rate = patch.maxHeartRate;
    if (patch.privacyTrimM !== undefined) row.privacy_trim_m = patch.privacyTrimM;
    if (patch.shareActivitiesDefault !== undefined) row.share_activities_default = patch.shareActivitiesDefault;
    if (patch.notifySocial !== undefined) row.notify_social = patch.notifySocial;

    const { data, error } = await this.db.from('profiles').update(row).eq('id', userId).select('*').single();
    if (error) throw new Error(error.message);
    return this.toProfile(data);
  }

  async getCoachForAthlete(athleteId: UUID): Promise<Profile | null> {
    // An athlete may not read their coach's profile row; im_my_coach (0029)
    // gives them its name and picture. A coach (or admin) asking about an
    // athlete reads the link as before — their policies allow it.
    const { data: me } = await this.db.auth.getUser();
    if (me.user?.id === athleteId) {
      const { data, error } = await this.db.rpc('im_my_coach');
      if (error) throw new Error(error.message);
      return data ? this.toProfile(data) : null;
    }
    const { data, error } = await this.db
      .from('coach_athlete_links')
      .select('coach_id, profiles!coach_athlete_links_coach_id_fkey(*)')
      .eq('athlete_id', athleteId)
      .eq('status', 'active')
      .limit(1);
    if (error) throw new Error(error.message);
    const coach = (data as any)?.[0]?.profiles;
    return coach ? this.toProfile(coach) : null;
  }

  async listAthletesForCoach(coachId: UUID): Promise<Profile[]> {
    const { data, error } = await this.db
      .from('coach_athlete_links')
      .select('profiles!coach_athlete_links_athlete_id_fkey(*)')
      .eq('coach_id', coachId)
      .eq('status', 'active');
    if (error) throw new Error(error.message);
    return (data ?? []).map((r: any) => this.toProfile(r.profiles)).filter(Boolean);
  }

  /* ---------- onboarding ---------- */

  async getOnboarding(athleteId: UUID) {
    const { data, error } = await this.db
      .from('athlete_onboarding')
      .select('data, step, completed_at')
      .eq('athlete_id', athleteId)
      .maybeSingle();
    if (error && error.code !== 'PGRST116') throw new Error(error.message);
    return data ? { data: data.data ?? {}, step: data.step ?? 1, completedAt: data.completed_at } : null;
  }

  async saveOnboarding(athleteId: UUID, data: Partial<OnboardingData>, step: number) {
    const existing = await this.getOnboarding(athleteId);
    const { error } = await this.db
      .from('athlete_onboarding')
      .upsert({ athlete_id: athleteId, data: { ...existing?.data, ...data }, step, updated_at: new Date().toISOString() });
    if (error) throw new Error(error.message);
  }

  async completeOnboarding(athleteId: UUID, data: OnboardingData) {
    const now = new Date().toISOString();
    const { error } = await this.db
      .from('athlete_onboarding')
      .upsert({ athlete_id: athleteId, data, step: 7, completed_at: now, updated_at: now });
    if (error) throw new Error(error.message);

    await this.updateProfile(athleteId, {
      fullName: data.personal.fullName,
      dateOfBirth: data.personal.dateOfBirth || null,
      location: data.personal.location,
      timezone: data.personal.timezone,
      units: data.personal.units,
      leaderboardOptIn: data.preferences.leaderboardOptIn,
      forgeAssistantEnabled: data.preferences.forgeAssistantEnabled,
      healthDataConsentAt: now,
      onboardedAt: now,
      // onboarding answers land in real columns, not only the JSONB blob, so
      // the coach dashboard can query them
      ...profileFieldsFromOnboarding(data),
    });

    if (data.goal.raceDate) {
      // one primary goal: an earlier one steps down rather than sitting beside
      // it (two made getPrimaryGoal read as none, and the goal vanished)
      const { error: e1 } = await this.db.from('goals').update({ is_primary: false }).eq('athlete_id', athleteId).eq('is_primary', true);
      if (e1) throw new Error(e1.message);
      const { error: e2 } = await this.db.from('goals').insert({
        athlete_id: athleteId,
        event_type: data.goal.eventType,
        target_date: data.goal.raceDate,
        outcome: data.goal.outcome,
        // "sub-3:30" reached the coach as no target time at all
        target_time_seconds: data.goal.targetTime ? parseTimeToSeconds(data.goal.targetTime) : null,
        why: data.goal.why,
        is_primary: true,
      });
      if (e2) throw new Error(e2.message);
    }
  }

  /* ---------- goals + races ---------- */

  getPrimaryGoal(athleteId: UUID) {
    return this.one(
      this.db.from('goals').select('*').eq('athlete_id', athleteId).eq('is_primary', true).maybeSingle(),
      (r: any): Goal => ({
        id: r.id,
        athleteId: r.athlete_id,
        raceId: r.race_id,
        eventType: r.event_type,
        targetDate: r.target_date,
        outcome: r.outcome,
        targetTimeSeconds: r.target_time_seconds,
        why: r.why,
        isPrimary: r.is_primary,
        createdAt: r.created_at,
      }),
    );
  }

  getRace(raceId: UUID) {
    return this.one(this.db.from('races').select('*').eq('id', raceId).maybeSingle(), this.toRace);
  }

  listRaces() {
    return this.rows(this.db.from('races').select('*').order('date'), this.toRace);
  }

  /* ---------- training ---------- */

  getProgram(athleteId: UUID) {
    return this.one(
      this.db.from('programs').select('*').eq('athlete_id', athleteId).eq('status', 'active').maybeSingle(),
      (r: any): Program => ({
        id: r.id,
        athleteId: r.athlete_id,
        coachId: r.coach_id,
        templateId: r.template_id,
        goalId: r.goal_id,
        name: r.name,
        startDate: r.start_date,
        endDate: r.end_date,
        status: r.status,
        createdAt: r.created_at,
      }),
    );
  }

  listScheduled(athleteId: UUID, from: ISODate, to: ISODate) {
    return this.rows(
      this.db
        .from('scheduled_workouts')
        .select('*')
        .eq('athlete_id', athleteId)
        .gte('date', from)
        .lte('date', to)
        .order('date')
        .order('slot'),
      this.toScheduled,
    );
  }

  getScheduled(id: UUID) {
    return this.one(this.db.from('scheduled_workouts').select('*').eq('id', id).maybeSingle(), this.toScheduled);
  }

  async saveScheduled(workout: ScheduledWorkout): Promise<ScheduledWorkout> {
    const { data, error } = await this.db
      .from('scheduled_workouts')
      .upsert(this.fromScheduled(workout))
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return this.toScheduled(data);
  }

  async setScheduledStatus(id: UUID, status: 'missed' | 'skipped' | 'scheduled') {
    const { error } = await this.db.from('scheduled_workouts').update({ status }).eq('id', id);
    if (error) throw new Error(error.message);
  }

  async moveScheduled(id: UUID, toDate: ISODate, slot?: number) {
    const { error } = await this.db
      .from('scheduled_workouts')
      .update({ date: toDate, status: 'rescheduled', ...(slot != null ? { slot } : {}) })
      .eq('id', id);
    if (error) throw new Error(error.message);
  }

  async deleteScheduled(id: UUID) {
    const { error } = await this.db.from('scheduled_workouts').delete().eq('id', id);
    if (error) throw new Error(error.message);
  }

  listCompleted(athleteId: UUID, from: ISODate, to: ISODate) {
    return this.rows(
      this.db
        .from('completed_workouts')
        .select('*')
        .eq('athlete_id', athleteId)
        .gte('date', from)
        .lte('date', to)
        .order('date', { ascending: false }),
      this.toCompleted,
    );
  }

  async logWorkout(entry: Omit<CompletedWorkout, 'id' | 'createdAt'>): Promise<CompletedWorkout> {
    const { data, error } = await this.db
      .from('completed_workouts')
      .upsert(
        {
          scheduled_workout_id: entry.scheduledWorkoutId,
          athlete_id: entry.athleteId,
          date: entry.date,
          type: entry.type,
          actual_distance_km: entry.actualDistanceKm,
          actual_duration_minutes: entry.actualDurationMinutes,
          average_pace_sec_per_km: entry.averagePaceSecPerKm,
          average_heart_rate: entry.averageHeartRate,
          max_heart_rate: entry.maxHeartRate,
          rpe: entry.rpe,
          session_rating: entry.sessionRating,
          soreness: entry.soreness,
          athlete_notes: entry.athleteNotes,
          source: entry.source,
        },
        { onConflict: 'scheduled_workout_id' },
      )
      .select('*')
      .single();
    if (error) throw new Error(error.message);

    if (entry.scheduledWorkoutId) {
      // checked: a refusal here (0024's guard) used to leave a log under a
      // session still "scheduled" while the athlete was told "Logged."
      const { error: e2 } = await this.db
        .from('scheduled_workouts')
        .update({ status: 'completed' })
        .eq('id', entry.scheduledWorkoutId);
      if (e2) throw new Error(e2.message);
    }
    return this.toCompleted(data);
  }

  async unlogWorkout(completedId: UUID): Promise<void> {
    const { data, error } = await this.db
      .from('completed_workouts')
      .delete()
      .eq('id', completedId)
      .select('scheduled_workout_id')
      .maybeSingle();
    if (error) throw new Error(error.message);
    // the activity's link clears itself: the foreign key is on delete set null
    if (data?.scheduled_workout_id) {
      const { error: e } = await this.db
        .from('scheduled_workouts')
        .update({ status: 'scheduled' })
        .eq('id', data.scheduled_workout_id)
        .eq('status', 'completed');
      if (e) throw new Error(e.message);
    }
  }

  /* ---------- activities ---------- */

  listActivities(athleteId: UUID, limit = 50) {
    return this.allPages(
      () =>
        this.db
          .from('activities')
          .select(ACTIVITY_LIST_COLUMNS)
          .eq('athlete_id', athleteId)
          .order('started_at', { ascending: false })
          .order('id'),
      this.toActivity,
      limit,
    );
  }

  listActivitiesOn(athleteId: UUID, from: ISODate, to: ISODate) {
    return this.rows(
      this.db
        .from('activities')
        .select(ACTIVITY_LIST_COLUMNS)
        .eq('athlete_id', athleteId)
        .gte('local_date', from)
        .lte('local_date', to)
        .order('started_at', { ascending: false }),
      this.toActivity,
    );
  }

  getActivity(id: UUID) {
    return this.one(this.db.from('activities').select('*').eq('id', id).maybeSingle(), this.toActivity);
  }

  async saveActivity(draft: ActivityDraft): Promise<{ activity: Activity; duplicate: boolean }> {
    const { data, error } = await this.db
      .from('activities')
      .insert({
        athlete_id: draft.athleteId,
        source: draft.source,
        format: draft.format,
        fingerprint: draft.fingerprint,
        name: draft.name,
        sport: draft.sport,
        started_at: draft.startedAt,
        local_date: draft.localDate,
        distance_m: draft.distanceM,
        moving_s: draft.movingS,
        elapsed_s: draft.elapsedS,
        avg_pace_sec_per_km: draft.avgPaceSecPerKm,
        avg_hr: draft.avgHr,
        max_hr: draft.maxHr,
        ascent_m: draft.ascentM,
        descent_m: draft.descentM,
        route: draft.route,
        privacy_trim_m: draft.privacyTrimM,
        splits: draft.splits,
        series: draft.series,
        hr_histogram: draft.hrHistogram,
        best_efforts: draft.bestEfforts,
        scheduled_workout_id: draft.scheduledWorkoutId,
        completed_workout_id: draft.completedWorkoutId,
        visibility: draft.visibility,
      })
      .select('*')
      .single();
    if (!error) return { activity: this.toActivity(data), duplicate: false };

    // 23505 = unique_violation on (athlete_id, fingerprint): this file is already here
    if (error.code === '23505') {
      const existing = await this.one(
        this.db
          .from('activities')
          .select('*')
          .eq('athlete_id', draft.athleteId)
          .eq('fingerprint', draft.fingerprint)
          .maybeSingle(),
        this.toActivity,
      );
      if (existing) return { activity: existing, duplicate: true };
    }
    throw new Error(error.message);
  }

  async linkActivity(id: UUID, link: { scheduledWorkoutId: UUID | null; completedWorkoutId: UUID | null }) {
    // the activities_links_own_rows trigger refuses a link to anyone else's rows
    const { error } = await this.db
      .from('activities')
      .update({ scheduled_workout_id: link.scheduledWorkoutId, completed_workout_id: link.completedWorkoutId })
      .eq('id', id);
    if (error) throw new Error(error.message);
  }

  async updateActivity(id: UUID, patch: { name?: string; visibility?: ActivityVisibility }) {
    const row: Record<string, unknown> = {};
    if (patch.name !== undefined) row.name = patch.name;
    if (patch.visibility !== undefined) row.visibility = patch.visibility;
    if (!Object.keys(row).length) return;
    const { error } = await this.db.from('activities').update(row).eq('id', id);
    if (error) throw new Error(error.message);
  }

  async deleteActivity(id: UUID) {
    const { error } = await this.db.from('activities').delete().eq('id', id);
    if (error) throw new Error(error.message);
  }

  /* ---------- the club feed ----------
     Read through 0022's definer functions, which return only the shareable
     columns; the viewer is the session's own auth.uid(), never a parameter. */

  listClubFeed(_viewerId: UUID, limit = 30, before?: FeedCursor) {
    return this.rows(
      this.db.rpc('im_club_feed', { p_limit: limit, p_before: before?.startedAt ?? null, p_before_id: before?.id ?? null }),
      this.toFeedItem,
    );
  }

  async getFeedItem(_viewerId: UUID, activityId: UUID): Promise<FeedItem | null> {
    const items = await this.rows(this.db.rpc('im_feed_item', { target: activityId }), this.toFeedItem);
    return items[0] ?? null;
  }

  async getActivitySocial(_viewerId: UUID, activityId: UUID): Promise<ActivitySocial> {
    const { data, error } = await this.db.rpc('im_activity_social', { target: activityId });
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as any[];
    return {
      comments: rows
        .filter((r) => r.kind === 'comment')
        .map((r) => ({ id: r.id, authorId: r.person_id, authorName: r.person_name, body: r.body, createdAt: r.created_at })),
      kudos: rows
        .filter((r) => r.kind === 'kudos')
        .map((r) => ({ athleteId: r.person_id, name: r.person_name, createdAt: r.created_at })),
    };
  }

  async giveKudos(activityId: UUID, athleteId: UUID) {
    const { error } = await this.db
      .from('activity_kudos')
      .upsert({ activity_id: activityId, athlete_id: athleteId }, { onConflict: 'activity_id,athlete_id', ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }

  async takeBackKudos(activityId: UUID, athleteId: UUID) {
    const { error } = await this.db.from('activity_kudos').delete().eq('activity_id', activityId).eq('athlete_id', athleteId);
    if (error) throw new Error(error.message);
  }

  async addComment(activityId: UUID, authorId: UUID, body: string): Promise<ActivityComment> {
    const { data, error } = await this.db
      .from('activity_comments')
      .insert({ activity_id: activityId, author_id: authorId, body: body.trim() })
      .select('id, author_id, body, created_at')
      .single();
    if (error) throw new Error(error.message);
    const author = await this.getProfile(authorId);
    return { id: data.id, authorId: data.author_id, authorName: author?.fullName ?? 'Member', body: data.body, createdAt: data.created_at };
  }

  /* ---------- segments ---------- */

  listSegments(includeArchived = false) {
    let q = this.db.from('segments').select('*').order('name');
    if (!includeArchived) q = q.eq('archived', false);
    return this.rows(q, this.toSegment);
  }

  getSegment(id: UUID) {
    return this.one(this.db.from('segments').select('*').eq('id', id).maybeSingle(), this.toSegment);
  }

  async createSegment(draft: SegmentDraft): Promise<Segment> {
    const { data, error } = await this.db
      .from('segments')
      .insert({
        name: draft.name.trim(),
        description: draft.description,
        route: draft.route,
        distance_m: draft.distanceM,
        created_by: draft.createdBy,
      })
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return this.toSegment(data);
  }

  async setSegmentArchived(id: UUID, archived: boolean) {
    const { error } = await this.db.from('segments').update({ archived }).eq('id', id);
    if (error) throw new Error(error.message);
  }

  async saveEfforts(efforts: EffortDraft[]) {
    if (!efforts.length) return;
    const { error } = await this.db.from('segment_efforts').upsert(
      efforts.map((e) => ({
        segment_id: e.segmentId,
        activity_id: e.activityId,
        athlete_id: e.athleteId,
        started_at: e.startedAt,
        elapsed_s: e.elapsedS,
      })),
      { onConflict: 'segment_id,activity_id' },
    );
    if (error) throw new Error(error.message);
  }

  listEfforts(athleteId: UUID, segmentId?: UUID) {
    // all of them: a personal best is a minimum, and a minimum over a page is wrong
    return this.allPages(() => {
      let q = this.db.from('segment_efforts').select('*').eq('athlete_id', athleteId);
      if (segmentId) q = q.eq('segment_id', segmentId);
      return q.order('started_at', { ascending: false }).order('id');
    }, this.toEffort);
  }

  listEffortsForActivity(activityId: UUID) {
    return this.rows(this.db.from('segment_efforts').select('*').eq('activity_id', activityId), this.toEffort);
  }

  getSegmentLeaders(segmentId: UUID, limit = 20) {
    return this.rows(
      this.db.rpc('im_segment_leaders', { target: segmentId, p_limit: limit }),
      (r: any): SegmentLeader => ({
        athleteId: r.athlete_id,
        athleteName: r.athlete_name,
        activityId: r.activity_id,
        elapsedS: r.elapsed_s,
        startedAt: r.started_at,
      }),
    );
  }

  /* ---------- challenges ---------- */

  listChallenges(includeArchived = false) {
    let q = this.db.from('challenges').select('*').order('starts_on', { ascending: false }).order('name');
    if (!includeArchived) q = q.eq('archived', false);
    return this.rows(q, this.toChallenge);
  }

  getChallenge(id: UUID) {
    return this.one(this.db.from('challenges').select('*').eq('id', id).maybeSingle(), this.toChallenge);
  }

  async createChallenge(draft: ChallengeDraft): Promise<Challenge> {
    const { data, error } = await this.db
      .from('challenges')
      .insert({
        name: draft.name.trim(),
        description: draft.description,
        metric: draft.metric,
        target: draft.target,
        starts_on: draft.startsOn,
        ends_on: draft.endsOn,
        created_by: draft.createdBy,
      })
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return this.toChallenge(data);
  }

  async setChallengeArchived(id: UUID, archived: boolean) {
    const { error } = await this.db.from('challenges').update({ archived }).eq('id', id);
    if (error) throw new Error(error.message);
  }

  async joinChallenge(challengeId: UUID, athleteId: UUID) {
    const { error } = await this.db
      .from('challenge_participants')
      .upsert({ challenge_id: challengeId, athlete_id: athleteId }, { onConflict: 'challenge_id,athlete_id', ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }

  async leaveChallenge(challengeId: UUID, athleteId: UUID) {
    const { data, error } = await this.db
      .from('challenge_participants')
      .delete()
      .eq('challenge_id', challengeId)
      .eq('athlete_id', athleteId)
      .select('athlete_id');
    if (error) throw new Error(error.message);
    // a closed challenge's row is out of the policy's reach: nothing was
    // deleted, and saying "you have left" would be untrue
    if (!data?.length) throw new Error('leave refused by policy');
  }

  async getChallengeSummary(_viewerId: UUID, challengeId: UUID): Promise<ChallengeSummary> {
    const { data, error } = await this.db.rpc('im_challenge_summary', { p_challenge: challengeId });
    if (error) throw new Error(error.message);
    const r = (Array.isArray(data) ? data[0] : data) as any;
    return {
      participants: r?.participants ?? 0,
      finishers: r?.finishers ?? [],
      viewerJoined: r?.viewer_joined ?? false,
      viewerProgress: r?.viewer_progress == null ? null : Number(r.viewer_progress),
    };
  }

  async deleteComment(commentId: UUID, _byUserId: UUID) {
    // comments_delete decides who may: the author, the activity's athlete, staff
    const { error } = await this.db.from('activity_comments').delete().eq('id', commentId);
    if (error) throw new Error(error.message);
  }

  listStrengthSessions(athleteId: UUID, from: ISODate, to: ISODate) {
    return this.rows(
      this.db
        .from('strength_sessions')
        .select('*')
        .eq('athlete_id', athleteId)
        .gte('date', from)
        .lte('date', to)
        .order('date', { ascending: false }),
      this.toStrengthSession,
    );
  }

  getStrengthSession(id: UUID) {
    return this.one(this.db.from('strength_sessions').select('*').eq('id', id).maybeSingle(), this.toStrengthSession);
  }

  async saveStrengthSession(session: StrengthSession): Promise<StrengthSession> {
    // The session player names a session `ss-<athlete>-<date>` until it has
    // been saved once. That is not a uuid, so it cannot be written as one:
    // resolve it to the row already saved for it, or let Postgres mint one.
    // An athlete's own workout is always new here — a day may hold several.
    let id: string | undefined = session.id;
    if (!UUID_RE.test(id) && session.isOwn) id = undefined;
    else if (!UUID_RE.test(id)) {
      let q = this.db.from('strength_sessions').select('id').eq('athlete_id', session.athleteId).eq('is_own', false);
      // the prescribed session it belongs to, when there is one: that is what
      // identifies it, whether or not it came from a library template — and
      // whatever day it was started on, since a session can be moved
      q = session.scheduledWorkoutId
        ? q.eq('scheduled_workout_id', session.scheduledWorkoutId)
        : session.templateId
          ? q.eq('date', session.date).eq('template_id', session.templateId)
          : q.eq('date', session.date).is('scheduled_workout_id', null);
      const { data: existing, error: lookupError } = await q.limit(1).maybeSingle();
      if (lookupError && lookupError.code !== 'PGRST116') throw new Error(lookupError.message);
      id = existing?.id ?? undefined;
    }
    const { data, error } = await this.db
      .from('strength_sessions')
      .upsert({
        ...(id ? { id } : {}),
        athlete_id: session.athleteId,
        scheduled_workout_id: session.scheduledWorkoutId,
        template_id: session.templateId,
        date: session.date,
        status: session.status,
        logs: session.logs,
        duration_minutes: session.durationMinutes,
        notes: session.notes,
        completed_at: session.completedAt,
        is_own: session.isOwn,
        name: session.name,
        plan: session.plan,
      })
      .select('*')
      .single();
    if (error) throw new Error(error.message);

    if (session.status === 'completed' && session.scheduledWorkoutId) {
      // checked: the session guard (0024) refuses completing one ahead of its
      // day, and a silent refusal said "Session complete." over a session
      // still scheduled
      const { error: e2 } = await this.db.from('scheduled_workouts').update({ status: 'completed' }).eq('id', session.scheduledWorkoutId);
      if (e2) throw new Error(e2.message);
    }
    return this.toStrengthSession(data);
  }

  /* ---------- check-ins ---------- */

  listCheckIns(athleteId: UUID, limit = 52) {
    return this.rows(
      this.db
        .from('checkins')
        .select('*')
        .eq('athlete_id', athleteId)
        .order('week_start', { ascending: false })
        .limit(limit),
      this.toCheckIn,
    );
  }

  getCheckIn(athleteId: UUID, weekStart: ISODate) {
    return this.one(
      this.db.from('checkins').select('*').eq('athlete_id', athleteId).eq('week_start', weekStart).maybeSingle(),
      this.toCheckIn,
    );
  }

  async submitCheckIn(checkIn: Omit<CheckIn, 'id' | 'submittedAt'>): Promise<CheckIn> {
    const { data, error } = await this.db
      .from('checkins')
      .upsert(
        {
          athlete_id: checkIn.athleteId,
          week_start: checkIn.weekStart,
          ...checkIn.scores,
          training_difficulty: checkIn.scores.trainingDifficulty,
          went_well: checkIn.wentWell,
          felt_difficult: checkIn.feltDifficult,
          pain_or_niggles: checkIn.painOrNiggles,
          affecting_training: checkIn.affectingTraining,
          confidence_next_week: checkIn.confidenceNextWeek,
          for_coach: checkIn.forCoach,
          attention_level: checkIn.attentionLevel,
          attention_reasons: checkIn.attentionReasons,
        },
        { onConflict: 'athlete_id,week_start' },
      )
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return this.toCheckIn(data);
  }

  async respondToCheckIn(id: UUID, coachId: UUID, response: string): Promise<void> {
    // through the function, so a reply records itself as a reply and as a read
    const { error } = await this.db.rpc('im_respond_to_checkin', {
      p_checkin: id, p_response: response,
    });
    if (error) throw new Error(error.message);
    void coachId;
  }

  async acknowledgeCheckIn(id: UUID, coachId: UUID): Promise<boolean> {
    const { data, error } = await this.db.rpc('im_acknowledge_checkin', { p_checkin: id });
    if (error) throw new Error(error.message);
    void coachId;
    return data === true;
  }

  async listCheckInQueue(coachId: UUID): Promise<(CheckIn & { athleteName: string })[]> {
    const athletes = await this.listAthletesForCoach(coachId);
    const names = new Map(athletes.map((a) => [a.id, a.fullName]));
    if (!names.size) return [];
    const rows = await this.rows(
      this.db
        .from('checkins')
        .select('*')
        .in('athlete_id', [...names.keys()])
        .order('week_start', { ascending: false })
        .limit(120),
      this.toCheckIn,
    );
    return rows
      .map((c) => ({ ...c, athleteName: names.get(c.athleteId) ?? 'Athlete' }))
      .sort((a, b) => {
        const rank = (x: CheckIn) => (x.acknowledgedAt ? 2 : x.attentionLevel === 'attention' ? 0 : 1);
        return rank(a) - rank(b) || b.weekStart.localeCompare(a.weekStart);
      });
  }

  /* ---------- forge score + community ---------- */

  listForgeEvents(athleteId: UUID) {
    return this.rows(
      this.db.from('forge_score_events').select('*').eq('athlete_id', athleteId).order('date', { ascending: false }),
      (r: any): ForgeScoreEvent => ({
        id: r.id,
        athleteId: r.athlete_id,
        kind: r.kind,
        points: r.points,
        date: r.date,
        label: r.label,
        sourceId: r.source_id,
      }),
    );
  }

  async awardForgePoints(event: Omit<ForgeScoreEvent, 'id'>) {
    // the (athlete, kind, source) unique index makes this idempotent
    const { error } = await this.db.from('forge_score_events').upsert(
      {
        athlete_id: event.athleteId,
        kind: event.kind,
        points: event.points,
        date: event.date,
        label: event.label,
        source_id: event.sourceId,
      },
      { onConflict: 'athlete_id,kind,source_id', ignoreDuplicates: true },
    );
    if (error) throw new Error(error.message);
  }

  async getLeaderboard(scope: LeaderboardScope, category: LeaderboardCategory): Promise<LeaderboardEntry[]> {
    const today = toISODate(new Date());
    const from = scope === 'weekly' ? startOfWeek(today) : scope === 'monthly' ? startOfMonth(today) : '0001-01-01';

    // opted-in athletes as other members may see them: name, avatar, group —
    // never the profile row, which carries health notes (migration 0022)
    const { data, error: peopleError } = await this.db.rpc('im_leaderboard_members');
    const people = (data ?? []) as { id: string; full_name: string; avatar_url: string | null; training_group: string | null }[];
    if (peopleError) throw new Error(peopleError.message);
    if (!people?.length) return [];

    // every event in the window, a page at a time: an all-time board passes
    // max-rows within weeks, and a capped read would rank on a random subset
    // No id list in the request: forge_read (0022) already limits the rows to
    // board members and the viewer's own athletes, and a list of every member
    // in the URL outgrows the gateway at a few hundred. Anyone not on the
    // board is dropped below.
    const onBoard = new Set(people.map((p: any) => p.id as string));
    const events = (
      await this.allPages(
        () => this.db.from('forge_score_events').select('id, athlete_id, kind, points, date').gte('date', from).order('id'),
        (e: any) => e as { athlete_id: string; kind: string; points: number; date: string },
      )
    ).filter((e) => onBoard.has(e.athlete_id));

    const byAthlete = new Map<string, { kind: string; points: number; date: string }[]>();
    for (const e of events ?? []) {
      const list = byAthlete.get(e.athlete_id) ?? [];
      list.push(e);
      byAthlete.set(e.athlete_id, list);
    }

    return people
      .map((p: any) => {
        const rows = byAthlete.get(p.id) ?? [];
        let value: number;
        switch (category) {
          case 'consistency':
            value = new Set(rows.map((r) => startOfWeek(r.date))).size;
            break;
          case 'community':
            value = rows.filter((r) => r.kind === 'community_run' || r.kind === 'volunteered').length;
            break;
          case 'streaks':
            value = currentStreakWeeks(rows as unknown as ForgeScoreEvent[], today);
            break;
          default:
            value = rows.reduce((a, r) => a + r.points, 0);
        }
        return {
          athleteId: p.id,
          displayName: p.full_name,
          avatarUrl: p.avatar_url,
          value,
          rank: 0,
          group: p.training_group ?? null,
        };
      })
      .sort((a, b) => b.value - a.value)
      .map((row, i) => ({ ...row, rank: i + 1 }));
  }

  listAchievements(athleteId: UUID) {
    return this.rows(
      this.db.from('achievements').select('*').eq('athlete_id', athleteId).order('earned_at', { ascending: false }),
      (r: any): Achievement => ({
        id: r.id,
        athleteId: r.athlete_id,
        code: r.code,
        title: r.title,
        description: r.description,
        earnedAt: r.earned_at,
      }),
    );
  }

  async listCommunityEvents(viewerId?: UUID): Promise<CommunityEvent[]> {
    const { data, error } = await this.db
      .from('community_events')
      .select('*, event_attendance(count)')
      .gte('starts_at', new Date(Date.now() - 86400000).toISOString())
      .order('starts_at');
    if (error) throw new Error(error.message);

    // RLS only returns this athlete's own attendance rows, which is exactly
    // the set needed to decide whether the button reads "I'm in"
    let mine = new Set<string>();
    if (viewerId) {
      const { data: rows } = await this.db
        .from('event_attendance')
        .select('event_id')
        .eq('athlete_id', viewerId);
      mine = new Set((rows ?? []).map((r: any) => r.event_id));
    }

    return (data ?? []).map((r: any) => ({
      id: r.id,
      title: r.title,
      kind: r.kind,
      startsAt: r.starts_at,
      location: r.location,
      description: r.description,
      capacity: r.capacity,
      attendingCount: r.event_attendance?.[0]?.count ?? 0,
      attending: mine.has(r.id),
    }));
  }

  listCommunityPosts() {
    return this.rows(
      this.db
        .from('community_posts')
        .select('*, profiles(full_name)')
        .order('created_at', { ascending: false })
        .limit(40),
      (r: any): CommunityPost => ({
        id: r.id,
        authorId: r.author_id,
        authorName: r.profiles?.full_name ?? 'Iron Miles',
        kind: r.kind,
        body: r.body,
        createdAt: r.created_at,
        reactions: r.reactions ?? {},
      }),
    );
  }

  async setEventAttendance(eventId: UUID, athleteId: UUID, going: boolean) {
    if (going) {
      const { error } = await this.db
        .from('event_attendance')
        .upsert({ event_id: eventId, athlete_id: athleteId, status: 'going' }, { onConflict: 'event_id,athlete_id' });
      if (error) throw new Error(error.message);
    } else {
      const { error } = await this.db
        .from('event_attendance')
        .delete()
        .eq('event_id', eventId)
        .eq('athlete_id', athleteId);
      if (error) throw new Error(error.message);
    }
  }

  /* ---------- coaching comms ---------- */

  /**
   * The athlete's thread as this viewer can see it: RLS shows a coach only
   * their own, and an athlete only threads with their own coaches (0029).
   * The most recent one — maybeSingle errored, and so read as "no thread",
   * the moment an athlete had two.
   */
  private async threadFor(athleteId: UUID): Promise<{ id: string } | null> {
    const { data, error } = await this.db
      .from('message_threads')
      .select('id')
      .eq('athlete_id', athleteId)
      .order('updated_at', { ascending: false })
      .limit(1);
    if (error) throw new Error(error.message);
    return data?.[0] ?? null;
  }

  async listMessages(athleteId: UUID): Promise<Message[]> {
    const thread = await this.threadFor(athleteId);
    if (!thread) return [];
    return this.rows(
      this.db.from('messages').select('*').eq('thread_id', thread.id).order('created_at'),
      this.toMessage,
    );
  }

  async listMessagesFor(athleteIds: readonly UUID[]): Promise<Map<UUID, Message[]>> {
    const out = new Map<UUID, Message[]>();
    if (!athleteIds.length) return out;

    // One query for the threads, one for every message in them. The previous
    // shape of this screen called listMessages per athlete, which is two
    // round trips each — eighty-one queries to render forty conversations.
    const threads = await this.rows(
      this.db.from('message_threads').select('id, athlete_id').in('athlete_id', [...athleteIds]),
      (r: { id: string; athlete_id: string }) => r,
    );
    if (!threads.length) return out;

    const athleteOf = new Map(threads.map((t) => [t.id, t.athlete_id as UUID]));
    const messages = await this.rows(
      this.db.from('messages').select('*').in('thread_id', threads.map((t) => t.id)).order('created_at'),
      this.toMessage,
    );

    // `order('created_at')` sorts the whole result, so each athlete's slice
    // comes out in order already; grouping preserves it.
    for (const m of messages) {
      const athlete = athleteOf.get(m.threadId);
      if (!athlete) continue;
      const list = out.get(athlete);
      if (list) list.push(m);
      else out.set(athlete, [m]);
    }
    return out;
  }

  async sendMessage(msg: Omit<Message, 'id' | 'createdAt' | 'readAt'>): Promise<Message> {
    // the thread between these two people, opened if it has to be: the
    // callers pass "thread-<athlete>", the demo's id, which is not a uuid —
    // so every message failed against Postgres
    const threadId = await this.threadBetween(msg.senderId, msg.recipientId);
    const { data, error } = await this.db
      .from('messages')
      .insert({
        thread_id: threadId,
        sender_id: msg.senderId,
        recipient_id: msg.recipientId,
        body: msg.body,
        author_kind: msg.authorKind,
      })
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return this.toMessage(data);
  }

  private async threadBetween(a: UUID | null, b: UUID): Promise<string> {
    if (!a) throw new Error('A message needs a sender.');
    const find = async () => {
      const { data, error } = await this.db
        .from('message_threads')
        .select('id')
        .or(`and(athlete_id.eq.${a},coach_id.eq.${b}),and(athlete_id.eq.${b},coach_id.eq.${a})`)
        .limit(1);
      if (error) throw new Error(error.message);
      return data?.[0]?.id as string | undefined;
    };
    const existing = await find();
    if (existing) return existing;
    // Opened only between an athlete and their coach (0029's policy decides
    // which way round is allowed): the sender as coach, or as athlete. A
    // member cannot read the other's profile to ask, so try each.
    let opened = false;
    for (const row of [{ athlete_id: b, coach_id: a }, { athlete_id: a, coach_id: b }]) {
      const { error } = await this.db.from('message_threads').upsert(row, { onConflict: 'athlete_id,coach_id', ignoreDuplicates: true });
      if (!error) {
        opened = true;
        break;
      }
    }
    if (!opened) throw new Error('Messages are between an athlete and their coach.');
    const made = await find();
    if (!made) throw new Error('Could not open the conversation.');
    return made;
  }

  async markMessagesRead(athleteId: UUID, readerId: UUID) {
    const thread = await this.threadFor(athleteId);
    if (!thread) return;
    const { error } = await this.db
      .from('messages')
      .update({ read_at: new Date().toISOString() })
      .eq('thread_id', thread.id)
      .eq('recipient_id', readerId)
      .is('read_at', null);
    if (error) throw new Error(error.message);
  }

  listCoachNotes(athleteId: UUID, viewerRole: 'athlete' | 'coach') {
    // RLS already hides private notes from athletes; the filter keeps the
    // query honest about intent rather than relying on the policy alone
    let q = this.db.from('coach_notes').select('*').eq('athlete_id', athleteId);
    if (viewerRole === 'athlete') q = q.eq('visibility', 'shared');
    return this.rows(q.order('created_at', { ascending: false }), (r: any): CoachNote => ({
      id: r.id,
      athleteId: r.athlete_id,
      coachId: r.coach_id,
      body: r.body,
      visibility: r.visibility,
      createdAt: r.created_at,
    }));
  }

  async addCoachNote(note: Omit<CoachNote, 'id' | 'createdAt'>): Promise<CoachNote> {
    const { data, error } = await this.db
      .from('coach_notes')
      .insert({
        athlete_id: note.athleteId,
        coach_id: note.coachId,
        body: note.body,
        visibility: note.visibility,
      })
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return {
      id: data.id,
      athleteId: data.athlete_id,
      coachId: data.coach_id,
      body: data.body,
      visibility: data.visibility,
      createdAt: data.created_at,
    };
  }

  /* ---------- billing + integrations ---------- */

  getSubscription(athleteId: UUID) {
    return this.one(
      // the latest: an athlete who resubscribes has a row per Stripe
      // subscription, and maybeSingle read two rows as none
      this.db
        .from('subscriptions')
        .select('*')
        .eq('athlete_id', athleteId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
      (r: any): Subscription => ({
        id: r.id,
        athleteId: r.athlete_id,
        packageCode: r.package_code,
        status: r.status,
        stripeCustomerId: r.stripe_customer_id,
        stripeSubscriptionId: r.stripe_subscription_id,
        currentPeriodEnd: r.current_period_end,
        cancelAtPeriodEnd: r.cancel_at_period_end,
        priceCents: r.price_cents,
        currency: r.currency,
      }),
    );
  }

  listIntegrations(athleteId: UUID) {
    return this.rows(
      this.db.from('integrations').select('*').eq('athlete_id', athleteId),
      (r: any): Integration => ({
        id: r.id,
        athleteId: r.athlete_id,
        provider: r.provider,
        status: r.status,
        connectedAt: r.connected_at,
        lastSyncAt: r.last_sync_at,
      }),
    );
  }


  /* ---------- watch sync (service role only: 0028 gives clients nothing) ---------- */

  async saveConnection(c: { athleteId: UUID; provider: IntegrationProvider; externalUserId: string; sealedTokens: string; expiresAt: string | null }) {
    const { error } = await this.db.from('integration_secrets').upsert(
      {
        athlete_id: c.athleteId,
        provider: c.provider,
        external_user_id: c.externalUserId,
        token_ciphertext: c.sealedTokens,
        expires_at: c.expiresAt,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'athlete_id,provider' },
    );
    if (error) throw new Error(error.message);
    const { error: e2 } = await this.db
      .from('integrations')
      .upsert({ athlete_id: c.athleteId, provider: c.provider, status: 'connected', connected_at: new Date().toISOString() }, { onConflict: 'athlete_id,provider' });
    if (e2) throw new Error(e2.message);
  }

  async getConnection(athleteId: UUID, provider: IntegrationProvider) {
    const { data, error } = await this.db
      .from('integration_secrets')
      .select('external_user_id, token_ciphertext')
      .eq('athlete_id', athleteId)
      .eq('provider', provider)
      .maybeSingle();
    if (error && error.code !== 'PGRST116') throw new Error(error.message);
    return data ? { externalUserId: data.external_user_id as string, sealedTokens: data.token_ciphertext as string } : null;
  }

  async findConnection(provider: IntegrationProvider, externalUserId: string) {
    const { data, error } = await this.db
      .from('integration_secrets')
      .select('athlete_id, token_ciphertext')
      .eq('provider', provider)
      .eq('external_user_id', externalUserId)
      .maybeSingle();
    if (error && error.code !== 'PGRST116') throw new Error(error.message);
    return data ? { athleteId: data.athlete_id as UUID, sealedTokens: data.token_ciphertext as string } : null;
  }

  async removeConnection(athleteId: UUID, provider: IntegrationProvider) {
    const { error } = await this.db.from('integration_secrets').delete().eq('athlete_id', athleteId).eq('provider', provider);
    if (error) throw new Error(error.message);
    const { error: e2 } = await this.db
      .from('integrations')
      .update({ status: 'available', connected_at: null })
      .eq('athlete_id', athleteId)
      .eq('provider', provider);
    if (e2) throw new Error(e2.message);
  }

  async updateTokens(athleteId: UUID, provider: IntegrationProvider, sealedTokens: string, expiresAt: string | null) {
    const { data, error } = await this.db
      .from('integration_secrets')
      .update({ token_ciphertext: sealedTokens, expires_at: expiresAt, updated_at: new Date().toISOString() })
      .eq('athlete_id', athleteId)
      .eq('provider', provider)
      .select('athlete_id');
    if (error) throw new Error(error.message);
    return Array.isArray(data) && data.length > 0;
  }

  async markNeedsReconnect(athleteId: UUID, provider: IntegrationProvider) {
    const { error } = await this.db.from('integrations').update({ status: 'error' }).eq('athlete_id', athleteId).eq('provider', provider);
    if (error) throw new Error(error.message);
  }

  async markSynced(athleteId: UUID, provider: IntegrationProvider) {
    const { error } = await this.db
      .from('integrations')
      .update({ last_sync_at: new Date().toISOString() })
      .eq('athlete_id', athleteId)
      .eq('provider', provider);
    if (error) throw new Error(error.message);
  }

  async claimImport(provider: IntegrationProvider, externalId: string, athleteId: UUID): Promise<boolean> {
    const { data, error } = await this.db
      .from('activity_imports')
      .upsert({ provider, external_id: externalId, athlete_id: athleteId, outcome: 'claimed' }, { onConflict: 'provider,external_id', ignoreDuplicates: true })
      .select('id');
    if (error) throw new Error(error.message);
    if (Array.isArray(data) && data.length > 0) return true;
    // already there: reclaim it only if the earlier attempt failed, or died
    // holding the claim. One conditional update, so two retries cannot both win.
    const stale = new Date(Date.now() - CLAIM_LEASE_MS).toISOString();
    const { data: retried, error: e2 } = await this.db
      .from('activity_imports')
      .update({ outcome: 'claimed', detail: null, athlete_id: athleteId, claimed_at: new Date().toISOString() })
      .eq('provider', provider)
      .eq('external_id', externalId)
      .or(`outcome.eq.failed,and(outcome.eq.claimed,claimed_at.lt.${stale})`)
      .select('id');
    if (e2) throw new Error(e2.message);
    return Array.isArray(retried) && retried.length > 0;
  }

  async finishImport(provider: IntegrationProvider, externalId: string, outcome: 'imported' | 'duplicate' | 'failed', activityId: UUID | null, detail: string | null) {
    const { error } = await this.db
      .from('activity_imports')
      .update({ outcome, activity_id: activityId, detail })
      .eq('provider', provider)
      .eq('external_id', externalId);
    if (error) throw new Error(error.message);
  }

  listNotifications(userId: UUID) {
    return this.rows(
      this.db.from('notifications').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(30),
      (r: any): Notification => ({
        id: r.id,
        userId: r.user_id,
        kind: r.kind,
        title: r.title,
        body: r.body,
        href: r.href,
        readAt: r.read_at,
        createdAt: r.created_at,
      }),
    );
  }

  async markNotificationsRead(userId: UUID, ids?: UUID[]) {
    let q = this.db.from('notifications').update({ read_at: new Date().toISOString() }).eq('user_id', userId).is('read_at', null);
    if (ids?.length) q = q.in('id', ids);
    const { error } = await q;
    if (error) throw new Error(error.message);
  }

  /* ---------- public ---------- */

  private toApplication = (r: any): CoachingApplication => ({
    id: r.id,
    fullName: r.full_name,
    email: r.email,
    phone: r.phone,
    goal: r.goal,
    targetRace: r.target_race,
    targetDate: r.target_date,
    currentWeeklyKm: r.current_weekly_km == null ? null : Number(r.current_weekly_km),
    experience: r.experience,
    injuries: r.injuries,
    startWhen: r.start_when,
    status: r.status,
    createdAt: r.created_at,
    acceptedBy: r.accepted_by ?? null,
    acceptedAt: r.accepted_at ?? null,
    decidedNote: r.decided_note ?? null,
    joinedAthleteId: r.joined_athlete_id ?? null,
  });

  listApplications(status?: ApplicationStatus) {
    let q = this.db.from('coaching_applications').select('*');
    if (status) q = q.eq('status', status);
    return this.rows(q.order('created_at', { ascending: false }).limit(200), this.toApplication);
  }

  /**
   * Decide an application.
   *
   * The decision runs through `im_decide_application`, a security-definer
   * function that re-checks the caller is staff — so the authorisation lives in
   * the database next to the data, not only in the action that called it.
   *
   * Accepting does not create an account: a profile row is tied to an
   * auth.users row, so the coach-athlete link is formed by the sign-up trigger
   * when the applicant registers with the address they applied with. If they
   * already have an account, they are linked immediately.
   */
  async decideApplication(
    applicationId: UUID,
    coachId: UUID,
    decision: ApplicationStatus,
    note: string | null,
  ): Promise<AcceptanceOutcome> {
    const { data, error } = await this.db.rpc('im_decide_application', {
      application_id: applicationId,
      decision,
      note,
    });
    if (error) throw new Error(error.message);

    const application = this.toApplication(Array.isArray(data) ? data[0] : data);
    if (decision !== 'accepted') {
      return { application, athleteId: null, awaitingSignUp: false };
    }

    // im_decide_application (0029) links an applicant who already has an
    // account; joined_athlete_id says whether it did
    if (application.joinedAthleteId) {
      return { application, athleteId: application.joinedAthleteId, awaitingSignUp: false };
    }

    return { application, athleteId: null, awaitingSignUp: true };
  }

  async linkAthlete(_coachId: UUID, athleteId: UUID): Promise<void> {
    // the coach is taken from auth.uid() inside the function, never from an argument
    const { error } = await this.db.rpc('im_link_athlete', { target_athlete: athleteId });
    if (error) throw new Error(error.message);
  }

  async createProgram(program: Omit<Program, 'id' | 'createdAt'>): Promise<Program> {
    // one active programme per athlete
    await this.db
      .from('programs')
      .update({ status: 'archived' })
      .eq('athlete_id', program.athleteId)
      .eq('status', 'active');

    const { data, error } = await this.db
      .from('programs')
      .insert({
        athlete_id: program.athleteId,
        coach_id: program.coachId,
        template_id: program.templateId,
        goal_id: program.goalId,
        name: program.name,
        start_date: program.startDate,
        end_date: program.endDate,
        status: program.status,
      })
      .select('*')
      .single();
    if (error) throw new Error(error.message);

    return {
      id: data.id,
      athleteId: data.athlete_id,
      coachId: data.coach_id,
      templateId: data.template_id,
      goalId: data.goal_id,
      name: data.name,
      startDate: data.start_date,
      endDate: data.end_date,
      status: data.status,
      createdAt: data.created_at,
    };
  }

  /* ================= programme structure ================= */

  private toBlock = (r: any): ProgramBlock => ({
    id: r.id,
    programId: r.program_id,
    athleteId: r.athlete_id,
    blockIndex: r.block_index,
    name: r.name,
    phase: r.phase ?? null,
    focus: r.focus ?? null,
    notes: r.notes ?? null,
    createdAt: r.created_at,
  });

  private toWeek = (r: any): ProgramWeek => ({
    id: r.id,
    blockId: r.block_id,
    programId: r.program_id,
    athleteId: r.athlete_id,
    weekIndex: r.week_index,
    programWeekNo: r.program_week_no,
    startDate: r.start_date,
    targetVolumeKm: r.target_volume_km == null ? null : Number(r.target_volume_km),
    focus: r.focus ?? null,
    notes: r.notes ?? null,
    isRecoveryWeek: r.is_recovery_week,
    createdAt: r.created_at,
  });

  private toComponent = (r: any): SessionComponent => ({
    id: r.id,
    scheduledWorkoutId: r.scheduled_workout_id,
    athleteId: r.athlete_id,
    position: r.position,
    kind: r.kind,
    label: r.label ?? null,
    notes: r.notes ?? null,
    repeats: r.repeats ?? null,
    rpeTarget: r.rpe_target ?? null,
    distanceKm: r.distance_km == null ? null : Number(r.distance_km),
    durationSeconds: r.duration_seconds ?? null,
    paceMinSecPerKm: r.pace_min_sec_km ?? null,
    paceMaxSecPerKm: r.pace_max_sec_km ?? null,
    hrZone: r.hr_zone ?? null,
    recoverySeconds: r.recovery_seconds ?? null,
    recoveryDescription: r.recovery_description ?? null,
    strengthExerciseId: r.strength_exercise_id ?? null,
    sets: r.sets ?? null,
    reps: r.reps ?? null,
    loadPrescription: r.load_prescription ?? null,
    tempo: r.tempo ?? null,
    restSeconds: r.rest_seconds ?? null,
  });

  private fromComponent = (c: SessionComponentDraft, sessionId: UUID, athleteId: UUID) => ({
    scheduled_workout_id: sessionId,
    athlete_id: athleteId,
    position: c.position,
    kind: c.kind,
    label: c.label,
    notes: c.notes,
    repeats: c.repeats,
    rpe_target: c.rpeTarget,
    distance_km: c.distanceKm,
    duration_seconds: c.durationSeconds,
    pace_min_sec_km: c.paceMinSecPerKm,
    pace_max_sec_km: c.paceMaxSecPerKm,
    hr_zone: c.hrZone,
    recovery_seconds: c.recoverySeconds,
    recovery_description: c.recoveryDescription,
    strength_exercise_id: c.strengthExerciseId,
    sets: c.sets,
    reps: c.reps,
    load_prescription: c.loadPrescription,
    tempo: c.tempo,
    rest_seconds: c.restSeconds,
  });

  async listBlocks(programId: UUID): Promise<BlockWithWeeks[]> {
    const [blocks, weeks] = await Promise.all([
      this.rows(
        this.db.from('program_blocks').select('*').eq('program_id', programId).order('block_index'),
        this.toBlock,
      ),
      this.rows(
        this.db.from('program_weeks').select('*').eq('program_id', programId).order('start_date'),
        this.toWeek,
      ),
    ]);
    return blocks.map((b) => ({ ...b, weeks: weeks.filter((w) => w.blockId === b.id) }));
  }

  async createBlock(block: Omit<ProgramBlock, 'id' | 'createdAt'>): Promise<ProgramBlock> {
    const { data, error } = await this.db
      .from('program_blocks')
      .insert({
        program_id: block.programId,
        athlete_id: block.athleteId,
        block_index: block.blockIndex,
        name: block.name,
        phase: block.phase,
        focus: block.focus,
        notes: block.notes,
      })
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return this.toBlock(data);
  }

  async updateBlock(blockId: UUID, patch: Partial<ProgramBlock>): Promise<void> {
    const row: Record<string, unknown> = {};
    if (patch.name !== undefined) row.name = patch.name;
    if (patch.phase !== undefined) row.phase = patch.phase;
    if (patch.focus !== undefined) row.focus = patch.focus;
    if (patch.notes !== undefined) row.notes = patch.notes;
    if (patch.blockIndex !== undefined) row.block_index = patch.blockIndex;
    const { error } = await this.db.from('program_blocks').update(row).eq('id', blockId);
    if (error) throw new Error(error.message);
  }

  async deleteBlock(blockId: UUID): Promise<void> {
    // cascades to weeks and their sessions; the prescription history survives
    const { error } = await this.db.from('program_blocks').delete().eq('id', blockId);
    if (error) throw new Error(error.message);
  }

  async createWeek(week: Omit<ProgramWeek, 'id' | 'createdAt'>): Promise<ProgramWeek> {
    const { data, error } = await this.db
      .from('program_weeks')
      .insert({
        block_id: week.blockId,
        program_id: week.programId,
        athlete_id: week.athleteId,
        week_index: week.weekIndex,
        program_week_no: week.programWeekNo,
        start_date: week.startDate,
        target_volume_km: week.targetVolumeKm,
        focus: week.focus,
        notes: week.notes,
        is_recovery_week: week.isRecoveryWeek,
      })
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return this.toWeek(data);
  }

  async updateWeek(weekId: UUID, patch: Partial<ProgramWeek>): Promise<void> {
    const row: Record<string, unknown> = {};
    if (patch.targetVolumeKm !== undefined) row.target_volume_km = patch.targetVolumeKm;
    if (patch.focus !== undefined) row.focus = patch.focus;
    if (patch.notes !== undefined) row.notes = patch.notes;
    if (patch.isRecoveryWeek !== undefined) row.is_recovery_week = patch.isRecoveryWeek;
    const { error } = await this.db.from('program_weeks').update(row).eq('id', weekId);
    if (error) throw new Error(error.message);
  }

  findWeekByDate(programId: UUID, date: ISODate) {
    return this.one(
      this.db
        .from('program_weeks')
        .select('*')
        .eq('program_id', programId)
        .lte('start_date', date)
        .order('start_date', { ascending: false })
        .limit(1)
        .maybeSingle(),
      this.toWeek,
    );
  }

  listComponents(scheduledWorkoutId: UUID) {
    return this.rows(
      this.db
        .from('session_components')
        .select('*')
        .eq('scheduled_workout_id', scheduledWorkoutId)
        .order('position'),
      this.toComponent,
    );
  }

  async saveComponents(
    scheduledWorkoutId: UUID,
    athleteId: UUID,
    components: SessionComponentDraft[],
  ): Promise<SessionComponent[]> {
    // replace wholesale: position is the order, and a partial update would
    // leave orphaned positions behind
    const { error: clearError } = await this.db
      .from('session_components')
      .delete()
      .eq('scheduled_workout_id', scheduledWorkoutId);
    if (clearError) throw new Error(clearError.message);

    if (!components.length) return [];

    const { data, error } = await this.db
      .from('session_components')
      .insert(components.map((c, i) => this.fromComponent({ ...c, position: i }, scheduledWorkoutId, athleteId)))
      .select('*');
    if (error) throw new Error(error.message);
    return (data ?? []).map(this.toComponent);
  }

  /* ---- duplication: one round trip each ---- */

  async duplicateWeek(sourceWeekId: UUID, targetStart: ISODate, targetBlockId?: UUID): Promise<UUID> {
    const { data, error } = await this.db.rpc('im_duplicate_week', {
      p_source_week: sourceWeekId,
      p_target_start: targetStart,
      p_target_block: targetBlockId ?? null,
    });
    if (error) throw new Error(error.message);
    return data as UUID;
  }

  async duplicateBlock(sourceBlockId: UUID, targetStart: ISODate, name?: string): Promise<UUID> {
    const { data, error } = await this.db.rpc('im_duplicate_block', {
      p_source_block: sourceBlockId,
      p_target_start: targetStart,
      p_name: name ?? null,
    });
    if (error) throw new Error(error.message);
    return data as UUID;
  }

  async assignProgramToAthlete(
    sourceProgramId: UUID,
    athleteId: UUID,
    startDate: ISODate,
    name?: string,
  ): Promise<UUID> {
    const { data, error } = await this.db.rpc('im_assign_program', {
      p_source_program: sourceProgramId,
      p_athlete: athleteId,
      p_start: startDate,
      p_name: name ?? null,
    });
    if (error) throw new Error(error.message);
    return data as UUID;
  }

  /* ---- prescription history ---- */

  listSessionRevisions(scheduledWorkoutId: UUID) {
    return this.rows(
      this.db
        .from('session_revisions')
        .select('*')
        .eq('scheduled_workout_id', scheduledWorkoutId)
        .order('revision'),
      (r: any): SessionRevision => ({
        id: r.id,
        scheduledWorkoutId: r.scheduled_workout_id,
        athleteId: r.athlete_id,
        revision: r.revision,
        kind: r.kind,
        changedBy: r.changed_by ?? null,
        changedAt: r.changed_at,
        session: r.session ?? {},
        components: r.components ?? [],
        note: r.note ?? null,
      }),
    );
  }

  async getOriginalPrescription(scheduledWorkoutId: UUID): Promise<Record<string, unknown> | null> {
    const { data, error } = await this.db.rpc('im_original_prescription', {
      p_session_id: scheduledWorkoutId,
    });
    if (error) throw new Error(error.message);
    return (data as Record<string, unknown> | null) ?? null;
  }

  async createApplication(
    app: Omit<
      CoachingApplication,
      'id' | 'createdAt' | 'status' | 'acceptedBy' | 'acceptedAt' | 'decidedNote' | 'joinedAthleteId'
    >,
  ): Promise<CoachingApplication> {
    const { data, error } = await this.db
      .from('coaching_applications')
      .insert({
        full_name: app.fullName,
        email: app.email,
        phone: app.phone,
        goal: app.goal,
        target_race: app.targetRace,
        target_date: app.targetDate,
        current_weekly_km: app.currentWeeklyKm,
        experience: app.experience,
        injuries: app.injuries,
        start_when: app.startWhen,
      })
      .select('id, created_at')
      .single();
    if (error) throw new Error(error.message);
    return {
      ...app,
      id: data.id,
      status: 'new',
      createdAt: data.created_at,
      acceptedBy: null,
      acceptedAt: null,
      decidedNote: null,
      joinedAthleteId: null,
    };
  }

  /* ---------- privacy ---------- */

  async exportAthleteData(athleteId: UUID): Promise<Record<string, unknown>> {
    const { data, error } = await this.db.rpc('im_export_athlete_data', { target: athleteId });
    if (error) throw new Error(error.message);
    return data as Record<string, unknown>;
  }

  /* ================= the libraries ================= */

  private toWorkoutTemplate = (r: any): WorkoutTemplate => ({
    id: r.id,
    ownerId: r.owner_id ?? null,
    visibility: r.visibility,
    name: r.name,
    category: r.category,
    type: r.type,
    basis: r.basis,
    intensity: r.intensity,
    distanceKm: r.distance_km == null ? null : Number(r.distance_km),
    durationMinutes: r.duration_minutes ?? null,
    paceMinSecKm: r.pace_min_sec_km ?? null,
    paceMaxSecKm: r.pace_max_sec_km ?? null,
    hrZone: r.hr_zone ?? null,
    rpeTarget: r.rpe_target ?? null,
    warmUp: r.warm_up ?? null,
    mainSet: r.main_set ?? null,
    coolDown: r.cool_down ?? null,
    purpose: r.purpose ?? null,
    coachNotes: r.coach_notes ?? null,
    notes: r.notes ?? null,
    tags: r.tags ?? [],
    archivedAt: r.archived_at ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    ...(r.template_components
      ? { components: [...r.template_components].sort((a: any, b: any) => a.position - b.position).map(this.toTemplateComponent) }
      : {}),
  });

  private toStrengthExercise = (r: any): StrengthExercise => ({
    id: r.id,
    ownerId: r.owner_id ?? null,
    visibility: r.visibility,
    name: r.name,
    category: r.category,
    movementPattern: r.movement_pattern ?? null,
    description: r.description ?? null,
    muscleGroups: r.muscle_groups ?? [],
    cues: r.cues ?? [],
    regressions: r.regressions ?? [],
    progressions: r.progressions ?? [],
    equipment: r.equipment ?? [],
    videoUrl: r.video_url ?? null,
    defaultSets: r.default_sets ?? null,
    defaultReps: r.default_reps ?? null,
    loadGuidance: r.load_guidance ?? null,
    defaultTempo: r.default_tempo ?? null,
    defaultRestSeconds: r.default_rest_seconds ?? null,
    defaultRpe: r.default_rpe ?? null,
    isUnilateral: r.is_unilateral ?? false,
    tags: r.tags ?? [],
    archivedAt: r.archived_at ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  });

  private toStrengthTemplate = (r: any): StrengthTemplate => ({
    id: r.id,
    ownerId: r.owner_id ?? null,
    visibility: r.visibility,
    name: r.name,
    category: r.category,
    description: r.description ?? '',
    estimatedMinutes: r.estimated_minutes ?? 0,
    purpose: r.purpose ?? null,
    coachNotes: r.coach_notes ?? null,
    tags: r.tags ?? [],
    archivedAt: r.archived_at ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    ...(r.template_components
      ? { components: [...r.template_components].sort((a: any, b: any) => a.position - b.position).map(this.toTemplateComponent) }
      : {}),
  });

  /**
   * A template component maps onto the same shape as a session component —
   * they are the same columns, which is what lets a template be copied into a
   * session without translation.
   */
  private toTemplateComponent = (r: any): SessionComponent => ({
    id: r.id,
    scheduledWorkoutId: '',
    athleteId: '',
    position: r.position,
    kind: r.kind,
    label: r.label ?? null,
    notes: r.notes ?? null,
    repeats: r.repeats ?? null,
    rpeTarget: r.rpe_target ?? null,
    distanceKm: r.distance_km == null ? null : Number(r.distance_km),
    durationSeconds: r.duration_seconds ?? null,
    paceMinSecPerKm: r.pace_min_sec_km ?? null,
    paceMaxSecPerKm: r.pace_max_sec_km ?? null,
    hrZone: r.hr_zone ?? null,
    recoverySeconds: r.recovery_seconds ?? null,
    recoveryDescription: r.recovery_description ?? null,
    strengthExerciseId: r.strength_exercise_id ?? null,
    sets: r.sets ?? null,
    reps: r.reps ?? null,
    loadPrescription: r.load_prescription ?? null,
    tempo: r.tempo ?? null,
    restSeconds: r.rest_seconds ?? null,
  });

  private fromTemplateComponent = (c: TemplateComponentDraft, position: number, parent: Record<string, UUID>) => ({
    ...parent,
    position,
    kind: c.kind,
    label: c.label,
    notes: c.notes,
    repeats: c.repeats,
    rpe_target: c.rpeTarget,
    distance_km: c.distanceKm,
    duration_seconds: c.durationSeconds,
    pace_min_sec_km: c.paceMinSecPerKm,
    pace_max_sec_km: c.paceMaxSecPerKm,
    hr_zone: c.hrZone,
    recovery_seconds: c.recoverySeconds,
    recovery_description: c.recoveryDescription,
    strength_exercise_id: c.strengthExerciseId,
    sets: c.sets,
    reps: c.reps,
    load_prescription: c.loadPrescription,
    tempo: c.tempo,
    rest_seconds: c.restSeconds,
  });

  /** Shared filtering. RLS already decides what is visible; this narrows it. */
  private applyLibraryQuery(query: any, q: LibraryQuery = {}, searchColumns = 'name,purpose') {
    if (!q.includeArchived) query = query.is('archived_at', null);
    if (q.visibility) query = query.eq('visibility', q.visibility);
    if (q.category) query = query.eq('category', q.category);
    if (q.movementPattern) query = query.eq('movement_pattern', q.movementPattern);
    if (q.tags?.length) query = query.overlaps('tags', q.tags);
    if (q.search?.trim()) {
      const term = q.search.trim().replace(/[%,()]/g, ' ');
      const ors = searchColumns.split(',').map((c) => `${c}.ilike.%${term}%`);
      query = query.or(ors.join(','));
    }
    return query.order('name').limit(q.limit ?? 200);
  }

  listWorkoutTemplates(query?: LibraryQuery) {
    return this.rows(
      this.applyLibraryQuery(this.db.from('workout_templates').select('*'), query),
      this.toWorkoutTemplate,
    );
  }

  getWorkoutTemplate(id: UUID) {
    return this.one(
      this.db.from('workout_templates').select('*, template_components(*)').eq('id', id).single(),
      this.toWorkoutTemplate,
    );
  }

  async saveWorkoutTemplate(template: WorkoutTemplateDraft, components?: TemplateComponentDraft[]) {
    const row: Record<string, unknown> = {
      owner_id: template.ownerId,
      visibility: template.visibility,
      name: template.name,
      category: template.category,
      type: template.type,
      basis: template.basis,
      intensity: template.intensity,
      distance_km: template.distanceKm,
      duration_minutes: template.durationMinutes,
      pace_min_sec_km: template.paceMinSecKm,
      pace_max_sec_km: template.paceMaxSecKm,
      hr_zone: template.hrZone,
      rpe_target: template.rpeTarget,
      warm_up: template.warmUp,
      main_set: template.mainSet,
      cool_down: template.coolDown,
      purpose: template.purpose,
      coach_notes: template.coachNotes,
      notes: template.notes,
      tags: template.tags,
      archived_at: template.archivedAt,
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await this.db
      .from('workout_templates')
      .upsert(template.id ? { ...row, id: template.id } : row)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    if (components) await this.replaceTemplateComponents({ workout_template_id: data.id }, components);
    return this.toWorkoutTemplate(data);
  }

  listStrengthExercises(query?: LibraryQuery) {
    return this.rows(
      this.applyLibraryQuery(this.db.from('strength_exercises').select('*'), query, 'name,description'),
      this.toStrengthExercise,
    );
  }

  getStrengthExercise(id: UUID) {
    return this.one(this.db.from('strength_exercises').select('*').eq('id', id).single(), this.toStrengthExercise);
  }

  async saveStrengthExercise(exercise: StrengthExerciseDraft) {
    const row: Record<string, unknown> = {
      owner_id: exercise.ownerId,
      visibility: exercise.visibility,
      name: exercise.name,
      category: exercise.category,
      movement_pattern: exercise.movementPattern,
      description: exercise.description,
      muscle_groups: exercise.muscleGroups,
      cues: exercise.cues,
      regressions: exercise.regressions,
      progressions: exercise.progressions,
      equipment: exercise.equipment,
      video_url: exercise.videoUrl,
      default_sets: exercise.defaultSets,
      default_reps: exercise.defaultReps,
      load_guidance: exercise.loadGuidance,
      default_tempo: exercise.defaultTempo,
      default_rest_seconds: exercise.defaultRestSeconds,
      default_rpe: exercise.defaultRpe,
      is_unilateral: exercise.isUnilateral,
      tags: exercise.tags,
      archived_at: exercise.archivedAt,
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await this.db
      .from('strength_exercises')
      .upsert(exercise.id ? { ...row, id: exercise.id } : row)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return this.toStrengthExercise(data);
  }

  listStrengthTemplates(query?: LibraryQuery) {
    return this.rows(
      this.applyLibraryQuery(this.db.from('strength_templates').select('*, template_components(*)'), query, 'name,description'),
      this.toStrengthTemplate,
    );
  }

  getStrengthTemplate(id: UUID) {
    return this.one(
      this.db.from('strength_templates').select('*, template_components(*)').eq('id', id).single(),
      this.toStrengthTemplate,
    );
  }

  async saveStrengthTemplate(template: StrengthTemplateDraft, components?: TemplateComponentDraft[]) {
    const row: Record<string, unknown> = {
      owner_id: template.ownerId,
      visibility: template.visibility,
      name: template.name,
      category: template.category,
      description: template.description,
      estimated_minutes: template.estimatedMinutes,
      purpose: template.purpose,
      coach_notes: template.coachNotes,
      tags: template.tags,
      archived_at: template.archivedAt,
      updated_at: new Date().toISOString(),
    };
    const { data, error } = await this.db
      .from('strength_templates')
      .upsert(template.id ? { ...row, id: template.id } : row)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    if (components) await this.replaceTemplateComponents({ strength_template_id: data.id }, components);
    return this.toStrengthTemplate(data);
  }

  /** Replace wholesale — position is array order, and a partial write would strand positions. */
  private async replaceTemplateComponents(parent: Record<string, UUID>, components: TemplateComponentDraft[]) {
    const [column, id] = Object.entries(parent)[0];
    const { error: clearError } = await this.db.from('template_components').delete().eq(column, id);
    if (clearError) throw new Error(clearError.message);
    if (!components.length) return;
    const { error } = await this.db
      .from('template_components')
      .insert(components.map((c, i) => this.fromTemplateComponent(c, i, parent)));
    if (error) throw new Error(error.message);
  }

  private static readonly LIBRARY_TABLES: Record<LibraryKind, string> = {
    workout: 'workout_templates',
    exercise: 'strength_exercises',
    strength: 'strength_templates',
  };

  async setLibraryArchived(kind: LibraryKind, id: UUID, archived: boolean): Promise<void> {
    const { error } = await this.db
      .from(SupabaseRepo.LIBRARY_TABLES[kind])
      .update({ archived_at: archived ? new Date().toISOString() : null, updated_at: new Date().toISOString() })
      .eq('id', id);
    if (error) throw new Error(error.message);
  }

  async duplicateLibraryItem(kind: LibraryKind, id: UUID, name?: string): Promise<UUID> {
    if (kind === 'exercise') {
      const source = await this.getStrengthExercise(id);
      if (!source) throw new Error('That exercise is no longer available.');
      const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = source;
      const copy = await this.saveStrengthExercise({
        ...rest,
        name: name ?? `${source.name} (copy)`,
        visibility: 'private',
        ownerId: await this.currentUserId(),
        archivedAt: null,
      });
      return copy.id;
    }
    const fn = kind === 'workout' ? 'im_duplicate_workout_template' : 'im_duplicate_strength_template';
    const { data, error } = await this.db.rpc(fn, { p_source: id, p_name: name ?? null });
    if (error) throw new Error(error.message);
    return data as UUID;
  }

  async insertTemplateIntoProgramme(
    kind: 'workout' | 'strength',
    templateId: UUID,
    athleteId: UUID,
    date: ISODate,
    slot?: number,
  ): Promise<UUID> {
    const fn = kind === 'workout' ? 'im_insert_workout_template' : 'im_insert_strength_template';
    const { data, error } = await this.db.rpc(fn, {
      p_template: templateId,
      p_athlete: athleteId,
      p_date: date,
      p_slot: slot ?? (kind === 'strength' ? 1 : 0),
    });
    if (error) throw new Error(error.message);
    return data as UUID;
  }

  private toProgramTemplate = (r: any): ProgramTemplateItem => ({
    id: r.id,
    ownerId: r.owner_id ?? null,
    visibility: r.visibility,
    name: r.name,
    goalType: r.goal_type,
    weeks: r.weeks,
    description: r.description ?? '',
    tags: r.tags ?? [],
    archivedAt: r.archived_at ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  });

  listProgramTemplates(query?: LibraryQuery) {
    return this.rows(
      this.applyLibraryQuery(this.db.from('program_templates').select('*'), query, 'name,description'),
      this.toProgramTemplate,
    );
  }

  getProgramTemplate(id: UUID) {
    return this.one(this.db.from('program_templates').select('*').eq('id', id).single(), this.toProgramTemplate);
  }

  async getWeekVolume(weekId: UUID): Promise<WeekVolume> {
    const { data, error } = await this.db.rpc('im_week_volume', { p_week: weekId });
    if (error) throw new Error(error.message);
    const row = Array.isArray(data) ? data[0] : data;
    return {
      prescribedKm: Number(row?.prescribed_km ?? 0),
      targetKm: row?.target_km == null ? null : Number(row.target_km),
      sessionCount: Number(row?.session_count ?? 0),
    };
  }

  private async currentUserId(): Promise<UUID> {
    const { data } = await this.db.auth.getUser();
    const id = data.user?.id;
    if (!id) throw new Error('You need to be signed in to do that.');
    return id;
  }

  /* ================= the programme template builder ================= */

  private toTemplateBlock = (r: any): ProgramTemplateBlock => ({
    id: r.id,
    programTemplateId: r.program_template_id,
    blockIndex: r.block_index,
    name: r.name,
    phase: r.phase ?? null,
    focus: r.focus ?? null,
    description: r.description ?? null,
    createdAt: r.created_at,
  });

  private toTemplateWeek = (r: any): ProgramTemplateWeek => ({
    id: r.id,
    programTemplateId: r.program_template_id,
    blockId: r.block_id,
    weekIndex: r.week_index,
    templateWeekNo: r.template_week_no,
    targetVolumeKm: r.target_volume_km == null ? null : Number(r.target_volume_km),
    isRecoveryWeek: r.is_recovery_week ?? false,
    focus: r.focus ?? null,
    notes: r.notes ?? null,
    createdAt: r.created_at,
  });

  private toTemplateSlot = (r: any): ProgramTemplateSlot => ({
    id: r.id,
    programTemplateId: r.program_template_id,
    templateWeekId: r.template_week_id,
    weekday: r.weekday,
    slot: r.slot,
    workoutTemplateId: r.workout_template_id ?? null,
    strengthTemplateId: r.strength_template_id ?? null,
    isRest: r.is_rest ?? false,
    isOptional: r.is_optional ?? false,
    label: r.label ?? null,
    notes: r.notes ?? null,
    distanceKm: r.distance_km == null ? null : Number(r.distance_km),
    durationMinutes: r.duration_minutes ?? null,
    rpeTarget: r.rpe_target ?? null,
  });

  private toTemplateVolume = (r: any): TemplateWeekVolume => ({
    templateWeekNo: r.template_week_no,
    blockName: r.block_name,
    phase: r.phase ?? null,
    isRecoveryWeek: r.is_recovery_week ?? false,
    targetKm: r.target_km == null ? null : Number(r.target_km),
    prescribedKm: Number(r.prescribed_km ?? 0),
    sessionCount: Number(r.session_count ?? 0),
    restDays: Number(r.rest_days ?? 0),
    trainingDays: Number(r.training_days ?? 0),
  });

  async getProgramTemplateDetail(id: UUID): Promise<ProgramTemplateDetail | null> {
    const template = await this.getProgramTemplateRow(id);
    if (!template) return null;

    const [blocks, weeks, slots, volume] = await Promise.all([
      this.rows(
        this.db.from('program_template_blocks').select('*').eq('program_template_id', id).order('block_index'),
        this.toTemplateBlock,
      ),
      this.rows(
        this.db.from('program_template_weeks').select('*').eq('program_template_id', id).order('template_week_no'),
        this.toTemplateWeek,
      ),
      this.rows(
        this.db.from('program_template_slots').select('*').eq('program_template_id', id)
          .order('weekday').order('slot'),
        this.toTemplateSlot,
      ),
      this.getTemplateVolume(id),
    ]);

    const slotsByWeek = new Map<UUID, ProgramTemplateSlot[]>();
    for (const s of slots) {
      const list = slotsByWeek.get(s.templateWeekId) ?? [];
      list.push(s);
      slotsByWeek.set(s.templateWeekId, list);
    }

    return {
      ...template,
      volume,
      blocks: blocks.map((b) => ({
        ...b,
        weeks: weeks
          .filter((w) => w.blockId === b.id)
          .map((w) => ({ ...w, slots: slotsByWeek.get(w.id) ?? [] })),
      })),
    };
  }

  private toProgramTemplateFull = (r: any): ProgramTemplate => ({
    id: r.id,
    ownerId: r.owner_id ?? null,
    visibility: r.visibility,
    name: r.name,
    description: r.description ?? '',
    purpose: r.purpose ?? null,
    coachNotes: r.coach_notes ?? null,
    discipline: r.discipline ?? 'running',
    goalType: r.goal_type,
    targetDistanceKm: r.target_distance_km == null ? null : Number(r.target_distance_km),
    experienceLevel: r.experience_level ?? null,
    minDaysPerWeek: r.min_days_per_week ?? null,
    maxDaysPerWeek: r.max_days_per_week ?? null,
    weeks: r.weeks,
    tags: r.tags ?? [],
    archivedAt: r.archived_at ?? null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  });

  private getProgramTemplateRow(id: UUID) {
    return this.one(
      this.db.from('program_templates').select('*').eq('id', id).single(),
      this.toProgramTemplateFull,
    );
  }

  async saveProgramTemplate(template: ProgramTemplateDraft): Promise<ProgramTemplate> {
    const row: Record<string, unknown> = {
      owner_id: template.ownerId,
      visibility: template.visibility,
      name: template.name,
      description: template.description,
      purpose: template.purpose,
      coach_notes: template.coachNotes,
      discipline: template.discipline,
      goal_type: template.goalType,
      target_distance_km: template.targetDistanceKm,
      experience_level: template.experienceLevel,
      min_days_per_week: template.minDaysPerWeek,
      max_days_per_week: template.maxDaysPerWeek,
      tags: template.tags,
      archived_at: template.archivedAt,
      updated_at: new Date().toISOString(),
    };
    // weeks follows the structure once there is one; on create it is the
    // nominal length the coach typed
    if (!template.id) row.weeks = template.weeks ?? 1;

    const { data, error } = await this.db
      .from('program_templates')
      .upsert(template.id ? { ...row, id: template.id } : row)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return this.toProgramTemplateFull(data);
  }

  async saveTemplateBlock(block: TemplateBlockDraft): Promise<ProgramTemplateBlock> {
    const row: Record<string, unknown> = {
      program_template_id: block.programTemplateId,
      block_index: block.blockIndex,
      name: block.name,
      phase: block.phase,
      focus: block.focus,
      description: block.description,
    };
    const { data, error } = await this.db
      .from('program_template_blocks')
      .upsert(block.id ? { ...row, id: block.id } : row)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return this.toTemplateBlock(data);
  }

  async deleteTemplateBlock(blockId: UUID): Promise<void> {
    const { count, error: countError } = await this.db
      .from('program_template_weeks')
      .select('id', { count: 'exact', head: true })
      .eq('block_id', blockId);
    if (countError) throw new Error(countError.message);
    if (count) {
      throw new Error(
        `This block still holds ${count} week(s). Remove them first, or delete the weeks you no longer want.`,
      );
    }
    const { error } = await this.db.from('program_template_blocks').delete().eq('id', blockId);
    if (error) throw new Error(error.message);
  }

  async saveTemplateWeek(week: TemplateWeekDraft): Promise<ProgramTemplateWeek> {
    const row: Record<string, unknown> = {
      program_template_id: week.programTemplateId,
      block_id: week.blockId,
      week_index: week.weekIndex,
      template_week_no: week.templateWeekNo,
      target_volume_km: week.targetVolumeKm,
      is_recovery_week: week.isRecoveryWeek,
      focus: week.focus,
      notes: week.notes,
    };
    const { data, error } = await this.db
      .from('program_template_weeks')
      .upsert(week.id ? { ...row, id: week.id } : row)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return this.toTemplateWeek(data);
  }

  async deleteTemplateWeek(weekId: UUID): Promise<void> {
    const { error } = await this.db.from('program_template_weeks').delete().eq('id', weekId);
    if (error) throw new Error(error.message);
  }

  async saveTemplateSlot(slot: TemplateSlotDraft): Promise<ProgramTemplateSlot> {
    const row: Record<string, unknown> = {
      program_template_id: slot.programTemplateId,
      template_week_id: slot.templateWeekId,
      weekday: slot.weekday,
      slot: slot.slot,
      workout_template_id: slot.workoutTemplateId,
      strength_template_id: slot.strengthTemplateId,
      is_rest: slot.isRest,
      is_optional: slot.isOptional,
      label: slot.label,
      notes: slot.notes,
      distance_km: slot.distanceKm,
      duration_minutes: slot.durationMinutes,
      rpe_target: slot.rpeTarget,
    };
    const { data, error } = await this.db
      .from('program_template_slots')
      .upsert(slot.id ? { ...row, id: slot.id } : row)
      .select('*')
      .single();
    if (error) throw new Error(error.message);
    return this.toTemplateSlot(data);
  }

  async deleteTemplateSlot(slotId: UUID): Promise<void> {
    const { error } = await this.db.from('program_template_slots').delete().eq('id', slotId);
    if (error) throw new Error(error.message);
  }

  async duplicateProgramTemplate(id: UUID, name?: string): Promise<UUID> {
    const { data, error } = await this.db.rpc('im_duplicate_program_template', {
      p_source: id,
      p_name: name ?? null,
    });
    if (error) throw new Error(error.message);
    return data as UUID;
  }

  async getTemplateVolume(templateId: UUID): Promise<TemplateWeekVolume[]> {
    const { data, error } = await this.db.rpc('im_template_week_volume', { p_template: templateId });
    if (error) throw new Error(error.message);
    return (data ?? []).map(this.toTemplateVolume);
  }

  async getAssignmentConflicts(
    templateId: UUID,
    athleteId: UUID,
    startDate: ISODate,
  ): Promise<AssignmentConflict[]> {
    const { data, error } = await this.db.rpc('im_template_conflicts', {
      p_template: templateId,
      p_athlete: athleteId,
      p_start: startDate,
    });
    if (error) throw new Error(error.message);
    return (data ?? []) as AssignmentConflict[];
  }

  async previewAssignment(
    templateId: UUID,
    athleteId: UUID,
    startDate: ISODate,
  ): Promise<AssignmentPreview> {
    const [detail, profile, conflicts, goal, program, workouts, strength] = await Promise.all([
      this.getProgramTemplateDetail(templateId),
      this.getProfile(athleteId),
      this.getAssignmentConflicts(templateId, athleteId, startDate),
      this.getPrimaryGoal(athleteId),
      this.getProgram(athleteId),
      this.listWorkoutTemplates({ includeArchived: true }),
      this.listStrengthTemplates({ includeArchived: true }),
    ]);
    if (!detail) throw new Error('That programme template is no longer available.');

    const race = goal?.raceId ? await this.getRace(goal.raceId) : null;
    const sessionNames = new Map<string, string>([
      ...workouts.map((w) => [w.id, w.name] as const),
      ...strength.map((s) => [s.id, s.name] as const),
    ]);
    return buildAssignmentPreview({
      template: detail,
      athleteId,
      profile,
      conflicts,
      weeks: detail.volume,
      goal,
      race,
      program,
      detail,
      sessionNames,
      startDate,
    });
  }

  async assignProgramTemplate(
    templateId: UUID,
    athleteId: UUID,
    startDate: ISODate,
    options?: { name?: string; goalId?: UUID },
  ): Promise<UUID> {
    const { data, error } = await this.db.rpc('im_instantiate_program_template', {
      p_template: templateId,
      p_athlete: athleteId,
      p_start: startDate,
      p_name: options?.name ?? null,
      p_goal: options?.goalId ?? null,
    });
    if (error) throw new Error(error.message);
    return data as UUID;
  }

  /* ---- saving a live programme back out as a template ---- */

  async previewProgrammeExtraction(programId: UUID): Promise<ExtractionPreview> {
    const { data, error } = await this.db.rpc('im_extract_preview', { p_program: programId });
    if (error) throw new Error(error.message);
    const notes = ((data ?? []) as ExtractionNote[]).map((n) => ({ ...n, count: Number(n.count ?? 0) }));

    const [program, blocks] = await Promise.all([
      this.one(
        this.db.from('programs').select('id, name, athlete_id, goal_id').eq('id', programId).single(),
        (r: any) => r,
      ),
      this.rows(
        this.db.from('program_blocks').select('id').eq('program_id', programId),
        (r: any) => r.id as UUID,
      ),
    ]);
    if (!program) throw new Error('That programme no longer exists.');

    const [profile, weeks, sessions] = await Promise.all([
      this.getProfile(program.athlete_id),
      this.rows(this.db.from('program_weeks').select('id').eq('program_id', programId), (r: any) => r.id as UUID),
      this.rows(
        this.db.from('scheduled_workouts').select('date, type, program_week_id').eq('program_id', programId),
        (r: any) => r,
      ),
    ]);

    return buildExtractionPreview({
      programId,
      programName: program.name,
      athleteName: profile?.fullName ?? 'This athlete',
      blockCount: blocks.length,
      weekCount: weeks.length,
      sessions: sessions
        .filter((r: any) => r.program_week_id)
        .map((r: any) => ({ date: r.date as ISODate, type: r.type as string, weekId: r.program_week_id as UUID })),
      goalEventType: (await this.getPrimaryGoal(program.athlete_id))?.eventType ?? null,
      notes,
    });
  }

  async extractProgrammeTemplate(programId: UUID, metadata: ExtractionMetadata): Promise<UUID> {
    const { data, error } = await this.db.rpc('im_extract_program_template', {
      p_program: programId,
      p_name: metadata.name,
      p_visibility: metadata.visibility,
      p_discipline: metadata.discipline,
      p_goal_type: metadata.goalType,
      p_target_distance_km: metadata.targetDistanceKm,
      p_experience: metadata.experienceLevel,
      p_min_days: metadata.minDaysPerWeek,
      p_max_days: metadata.maxDaysPerWeek,
      p_purpose: metadata.purpose,
      p_coach_notes: metadata.coachNotes,
    });
    if (error) throw new Error(error.message);
    return data as UUID;
  }

  /* ================= adapting a live programme ================= */

  async moveSession(sessionId: UUID, date: ISODate, slot?: number): Promise<void> {
    const { error } = await this.db.rpc('im_move_session', {
      p_session: sessionId,
      p_date: date,
      p_slot: slot ?? null,
    });
    if (error) throw new Error(error.message);
  }

  async swapSessions(a: UUID, b: UUID): Promise<void> {
    const { error } = await this.db.rpc('im_swap_sessions', { p_a: a, p_b: b });
    if (error) throw new Error(error.message);
  }

  async shiftSessions(
    athleteId: UUID,
    from: ISODate,
    to: ISODate,
    days: number,
    apply: boolean,
  ): Promise<ShiftRow[]> {
    const { data, error } = await this.db.rpc('im_shift_sessions', {
      p_athlete: athleteId, p_from: from, p_to: to, p_days: days, p_apply: apply,
    });
    if (error) throw new Error(error.message);
    return (data ?? []).map((r: any) => ({
      sessionId: r.session_id,
      action: r.action,
      name: r.name,
      fromDate: r.from_date,
      toDate: r.to_date,
      status: r.status,
      detail: r.detail,
    }));
  }

  async scaleVolume(
    athleteId: UUID,
    from: ISODate,
    to: ISODate,
    factor: number,
    apply: boolean,
  ): Promise<VolumeRow[]> {
    const { data, error } = await this.db.rpc('im_scale_volume', {
      p_athlete: athleteId, p_from: from, p_to: to, p_factor: factor, p_apply: apply,
    });
    if (error) throw new Error(error.message);
    return (data ?? []).map((r: any) => ({
      sessionId: r.session_id,
      action: r.action,
      name: r.name,
      fromKm: r.from_km == null ? null : Number(r.from_km),
      toKm: r.to_km == null ? null : Number(r.to_km),
      status: r.status,
      detail: r.detail,
    }));
  }

  async getWeekAdaptationContext(weekId: UUID): Promise<WeekSession[]> {
    const { data, error } = await this.db.rpc('im_week_adaptation_context', { p_week: weekId });
    if (error) throw new Error(error.message);
    return (data ?? []).map((r: any) => ({
      sessionId: r.session_id,
      date: r.date,
      slot: r.slot,
      name: r.name,
      type: r.type,
      status: r.status,
      distanceKm: r.distance_km == null ? null : Number(r.distance_km),
      durationMinutes: r.duration_minutes ?? null,
      blocker: r.blocker ?? null,
      revisions: Number(r.revisions ?? 0),
      movedFrom: r.moved_from ?? null,
    }));
  }

  async getSessionHistory(sessionId: UUID): Promise<SessionHistory> {
    const { data, error } = await this.db.rpc('im_session_history', { p_session: sessionId });
    if (error) throw new Error(error.message);
    return buildSessionHistory((data ?? []).map((r: any) => ({
      revision: r.revision,
      kind: r.kind,
      changedAt: r.changed_at,
      changedBy: r.changed_by ?? null,
      changedByName: r.changed_by_name ?? null,
      session: r.session ?? {},
      note: r.note ?? null,
    })));
  }

  async getCheckInContext(athleteId: UUID): Promise<CheckInContext | null> {
    const [latest] = await this.listCheckIns(athleteId, 1);
    return latest ? toCheckInContext(latest) : null;
  }

  /* ================= the roster ================= */

  async listRoster(coachId: UUID, today: ISODate): Promise<RosterEntry[]> {
    const { data, error } = await this.db.rpc('im_coach_roster', { p_coach: coachId, p_today: today });
    if (error) throw new Error(error.message);

    return rankEntries(rosterFromRows((data ?? []) as Record<string, unknown>[], today));
  }

  /* ================= notifications ================= */

  /* ================= batches ================= */

  async openBatch(
    action: BatchAction, params: Record<string, unknown>, intended: number,
  ): Promise<UUID> {
    const { data, error } = await this.db.rpc('im_open_batch', {
      p_action: action, p_params: params, p_intended: intended,
    });
    if (error) throw new Error(error.message);
    return data as UUID;
  }

  async recordBatchItem(
    batchId: UUID, athleteId: UUID, outcome: BatchOutcome, detail: string,
    extra?: { programmeId?: UUID | null; sessionIds?: UUID[] },
  ): Promise<void> {
    const { error } = await this.db.rpc('im_record_batch_item', {
      p_batch: batchId,
      p_athlete: athleteId,
      p_outcome: outcome,
      p_detail: detail,
      p_program: extra?.programmeId ?? null,
      p_sessions: extra?.sessionIds ?? [],
    });
    if (error) throw new Error(error.message);
  }

  async listBatchHistory(athleteId: UUID, limit = 20): Promise<BatchHistoryRow[]> {
    const { data, error } = await this.db.rpc('im_batch_history', {
      p_athlete: athleteId, p_limit: limit,
    });
    if (error) throw new Error(error.message);
    return (data ?? []).map((r: any) => ({
      batchId: r.batch_id,
      action: r.action,
      params: r.params ?? {},
      outcome: r.outcome,
      detail: r.detail ?? null,
      athleteCount: r.athlete_count,
      createdAt: r.created_at,
    }));
  }

  async getNotificationPreferences(userId: UUID): Promise<NotificationPreferences> {
    const { data, error } = await this.db
      .from('notification_preferences').select('*').eq('user_id', userId).single();
    if (error && error.code !== 'PGRST116') throw new Error(error.message);
    // a coach who has never opened settings still gets a digest; opting in by
    // default is the point of the slice, and every switch is theirs to turn off
    if (!data) return { userId, ...DEFAULT_PREFERENCES };

    return {
      userId,
      digestEnabled: data.digest_enabled,
      digestHour: data.digest_hour,
      timezone: data.timezone,
      alertFlaggedCheckIn: data.alert_flagged_checkin,
      alertReportedPain: data.alert_reported_pain,
      quietFrom: data.quiet_from ?? null,
      quietUntil: data.quiet_until ?? null,
      channels: (data.channels ?? ['in_app']) as ChannelName[],
    };
  }

  async saveNotificationPreferences(prefs: NotificationPreferences): Promise<void> {
    const { error } = await this.db.from('notification_preferences').upsert({
      user_id: prefs.userId,
      digest_enabled: prefs.digestEnabled,
      digest_hour: prefs.digestHour,
      timezone: prefs.timezone,
      alert_flagged_checkin: prefs.alertFlaggedCheckIn,
      alert_reported_pain: prefs.alertReportedPain,
      quiet_from: prefs.quietFrom,
      quiet_until: prefs.quietUntil,
      channels: prefs.channels,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
  }

  async createNotification(draft: NotificationDraft): Promise<UUID | null> {
    const { data, error } = await this.db.rpc('im_notify', {
      p_user: draft.userId,
      p_kind: draft.kind,
      p_priority: draft.priority,
      p_title: draft.title,
      p_body: draft.body,
      p_href: draft.href,
      p_dedupe_key: draft.dedupeKey,
      p_athlete: draft.athleteId,
      p_signal_kind: draft.signalKind,
      p_deliver_after: draft.deliverAfter,
      p_payload: draft.payload,
      p_channels: draft.channels,
    });
    if (error) throw new Error(error.message);
    return (data as UUID | null) ?? null;
  }

  async listNotificationFeed(userId: UUID, limit = 40): Promise<NotificationItem[]> {
    const { data, error } = await this.db
      .from('notifications')
      .select('*, notification_deliveries(*), athlete:profiles!notifications_athlete_id_fkey(full_name)')
      .eq('user_id', userId)
      .neq('state', 'dismissed')
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) throw new Error(error.message);

    return (data ?? []).map((r: any) => ({
      id: r.id,
      kind: r.notification_kind,
      priority: r.priority,
      athleteId: r.athlete_id ?? null,
      athleteName: r.athlete?.full_name ?? null,
      signalKind: r.signal_kind ?? null,
      title: r.title,
      body: r.body,
      href: r.href,
      state: r.state,
      createdAt: r.created_at,
      deliveries: (r.notification_deliveries ?? []).map((d: any) => ({
        channel: d.channel,
        state: d.state,
        detail: d.detail ?? null,
      })),
    }));
  }

  async setNotificationState(id: UUID, state: 'pending' | 'read' | 'dismissed'): Promise<void> {
    const { error } = await this.db.rpc('im_notification_state', {
      p_notification: id, p_state: state,
    });
    if (error) throw new Error(error.message);
  }

  async listPendingDeliveries(limit = 100, now = new Date().toISOString()): Promise<PendingDelivery[]> {
    const { data, error } = await this.db
      .from('notification_deliveries')
      .select('*, notification:notifications(*, athlete:profiles!notifications_athlete_id_fkey(full_name)), recipient:profiles!notification_deliveries_user_id_fkey(email, full_name)')
      // 'failed' is included on purpose: it means "failed, and worth another
      // go". Anything given up on is 'failed_permanent' and never returns here.
      .in('state', ['pending', 'failed'])
      .lt('attempts', MAX_ATTEMPTS)
      .order('created_at')
      .limit(limit);
    if (error) throw new Error(error.message);

    return (data ?? [])
      // held by quiet hours, or backing off after a failure
      .filter((r: any) => !r.notification?.deliver_after || r.notification.deliver_after <= now)
      .filter((r: any) => !r.next_attempt_at || r.next_attempt_at <= now)
      .map((r: any) => ({
        deliveryId: r.id,
        notificationId: r.notification_id,
        channel: r.channel,
        attempts: r.attempts,
        userId: r.user_id,
        recipientEmail: r.recipient?.email ?? null,
        recipientName: r.recipient?.full_name ?? null,
        athleteName: r.notification?.athlete?.full_name ?? null,
        draft: {
          userId: r.user_id,
          kind: r.notification?.notification_kind,
          priority: r.notification?.priority,
          athleteId: r.notification?.athlete_id ?? null,
          signalKind: r.notification?.signal_kind ?? null,
          title: r.notification?.title ?? '',
          body: r.notification?.body ?? '',
          href: r.notification?.href ?? '/coach',
          dedupeKey: r.notification?.dedupe_key ?? '',
          deliverAfter: r.notification?.deliver_after ?? null,
          payload: (r.notification?.payload ?? null) as NotificationPayload | null,
        },
      }));
  }

  async recordAttempt(deliveryId: UUID, attempt: DeliveryAttempt): Promise<void> {
    const { error } = await this.db.rpc('im_record_attempt', {
      p_delivery: deliveryId,
      p_state: attempt.state,
      p_detail: attempt.detail,
      p_provider: attempt.provider ?? null,
      p_message_id: attempt.providerMessageId ?? null,
      p_retry_at: attempt.nextAttemptAt ?? null,
    });
    if (error) throw new Error(error.message);
  }

  async recordProviderStatus(
    providerMessageId: string, status: string, detail?: string,
  ): Promise<boolean> {
    const { data, error } = await this.db.rpc('im_record_provider_status', {
      p_message_id: providerMessageId,
      p_status: status,
      p_detail: detail ?? null,
    });
    if (error) throw new Error(error.message);
    return data === true;
  }

  async listCoachesForDigest(): Promise<{ userId: UUID; email: string | null }[]> {
    const { data, error } = await this.db
      .from('profiles').select('id, email').in('role', ['coach', 'admin']);
    if (error) throw new Error(error.message);
    return (data ?? []).map((r: any) => ({ userId: r.id, email: r.email ?? null }));
  }

  async markDigestSent(userId: UUID, localDate: ISODate): Promise<void> {
    // An upsert of just the date created the row for a coach who had never
    // saved settings — with the table's defaults (in-app only, no quiet
    // hours), not the app's (email on, quiet 22–07). From the second day
    // their email stopped. Update the row if there is one; otherwise write
    // the defaults they were already getting, and the date.
    const { data, error } = await this.db
      .from('notification_preferences')
      .update({ last_digest_local_date: localDate })
      .eq('user_id', userId)
      .select('user_id');
    if (error) throw new Error(error.message);
    if (data?.length) return;
    await this.saveNotificationPreferences({ userId, ...DEFAULT_PREFERENCES });
    const { error: e2 } = await this.db
      .from('notification_preferences')
      .update({ last_digest_local_date: localDate })
      .eq('user_id', userId);
    if (e2) throw new Error(e2.message);
  }

  /** The coach's own local date of their last digest, for the once-a-day rule. */
  async lastDigestDate(userId: UUID): Promise<ISODate | null> {
    const { data, error } = await this.db
      .from('notification_preferences').select('last_digest_local_date').eq('user_id', userId).single();
    if (error && error.code !== 'PGRST116') throw new Error(error.message);
    return (data?.last_digest_local_date as ISODate | null) ?? null;
  }

  async deleteAthleteData(athleteId: UUID): Promise<void> {
    // deleting the auth user cascades through profiles to every owned row
    const { error } = await this.db.from('profiles').delete().eq('id', athleteId);
    if (error) throw new Error(error.message);
  }
}
