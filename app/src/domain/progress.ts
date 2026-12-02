/**
 * Progress: the derived game state, folded from the append-only event log (plans/01 §3, §6).
 *
 * Commands (`completeLesson`, `buy`, ...) decide which events to write; `apply` folds one event into the
 * state. Before each event the streak is settled up to that event's local date, so freeze use and streak
 * loss are derived on replay rather than stored, and a live run and `fold(allEvents)` always agree.
 * Rewards (XP, gems) are written into events at the time, so later rule changes don't rewrite history.
 */
import { addDays, daysBetween, localHour, toLocalDate, type LocalDate } from './dates'
import {
  canRepair,
  equipFreeze,
  initialStreak,
  MAX_FREEZES,
  onSessionCompleted,
  reconcileStreak,
  repairCost,
  repairStreak,
  type StreakEvent,
  type StreakState,
} from './streak'

// ---- Rules (plans/01 §3.2, §3.8, §3.9) ----

export const XP = { lesson: 10, perfectBonus: 5, combo: 2, checkpoint: 30, codeRead: 15, build: 15, buildDone: 20, practice: 10 }
export const GEMS = { perfectLesson: 5, checkpoint: 50, dailyChest: [10, 30], pathChest: [20, 50] } as const
export const PRICES = { freeze: 200, hearts: 350 } as const
export const MAX_HEARTS = 5
export const HEART_REGEN_MS = 4 * 60 * 60 * 1000
export const DAILY_GOALS = [10, 20, 30, 50] as const
export type DailyGoal = (typeof DAILY_GOALS)[number]

export function milestoneGems(streak: number): number {
  return streak < 7 ? 50 : streak < 30 ? 100 : streak < 100 ? 200 : streak < 365 ? 300 : 500
}

// ---- Events ----

/** One graded exercise in a session: `ok` = right on the first attempt. Concept cards aren't graded, so aren't listed. */
export interface AnswerResult {
  ref: string
  concepts: string[]
  ok: boolean
}

export type EventBody =
  | {
      type: 'lesson_completed'
      payload: {
        /** The topic (plans/04 §7.2). Absent on events from before topics: LEGACY_COURSE. */
        course?: string
        levelId: string
        lessonId: string
        checkpoint: boolean
        codeRead?: boolean
        /** A Build step; `final` when it completes the Build. */
        build?: 'step' | 'final'
        xp: number
        accuracy: number
        mistakes: number
        durationMs: number
        /** A hint was used, so the lesson is not perfect. Absent on older events. */
        hinted?: boolean
        /** XP from 10-in-a-row combos, already included in `xp`. Absent on older events. */
        comboXp?: number
        /** Absent on events written before M4. */
        results?: AnswerResult[]
      }
    }
  | { type: 'practice_completed'; payload: { course?: string; kind: 'smart' | 'mistakes' | 'unit'; xp: number; results: AnswerResult[] } }
  | {
      type: 'gems_awarded'
      payload: {
        gems: number
        reason: 'perfect-lesson' | 'checkpoint' | 'daily-goal' | 'path-chest' | 'milestone' | 'achievement'
        ref?: string
        /** Set on path chests, which belong to a course. */
        course?: string
      }
    }
  | { type: 'gems_spent'; payload: { gems: number; item: ShopItem } }
  | { type: 'placement_completed'; payload: PlacementPayload }
  | { type: 'heart_lost'; payload: Record<string, never> }
  | { type: 'achievement_unlocked'; payload: { id: string } }
  | { type: 'progress_rewound'; payload: RewindPayload }

/** Clears path progress from one unit through the end of the course. XP, gems and the streak stay. */
export type RewindPayload = {
  course?: string
  unitId: string
  levelIds: string[]
  chestIds: string[]
  conceptIds: string[]
}

/** Levels (with their lesson counts) and chests skipped by the placement test or a "Jump here" checkpoint. */
export type PlacementPayload = { // a type, not an interface, so it fits the backup schema's Record payload
  course?: string
  source: 'placement' | 'jump'
  levels: { id: string; lessons: number }[]
  chests: string[]
}

export type ShopItem = 'freeze' | 'repair' | 'hearts'
export type EventType = EventBody['type']
export type DomainEvent = EventBody & { ts: number; localDate: LocalDate; tz: string }

/** Things the UI may want to celebrate or explain, produced while folding. */
export type Notice =
  | StreakEvent
  | { type: 'daily_goal_reached'; gems: number }
  | { type: 'gems'; gems: number; reason: string }
  | { type: 'achievement'; id: string }

// ---- State ----

export interface LevelStats {
  /** Completed lessons (replays count too); the ring is full at the level's lesson count. */
  lessons: number
  bestAccuracy: number
  firstCompletedAt: number
  /** Set when placement raised this level and it hasn't been played to completion since. */
  viaPlacement?: boolean
}

/** Leitner box 0-6; `due` is the first local date the concept should be practised again. */
export interface ConceptStrength {
  box: number
  due: LocalDate
  correct: number
  incorrect: number
}

/** Days until a concept is due again, indexed by the box it just moved into, minus one. */
const BOX_DAYS = [1, 2, 4, 8, 16, 32]
/** ponytail: the log keeps every mistake but the derived state only the latest 50; a longer queue needs paging in the UI. */
const MAX_MISTAKES = 50

/**
 * One course's (topic's) state (plans/04 §7.1). Level, chest, exercise and concept ids are only unique within a
 * course, so each course keeps its own.
 */
export interface CourseProgress {
  levels: Record<string, LevelStats>
  openedChests: string[]
  concepts: Record<string, ConceptStrength>
  /** Exercise refs last answered wrongly and not yet answered right, oldest first. */
  mistakes: Record<string, { at: number }>
  /** XP earned in this course; `Progress.xp` is the total. */
  xp: number
}

/** Streak, gems, hearts, daily XP and achievements are shared by every course, as in Duolingo. */
export interface Progress {
  streak: StreakState
  xp: number
  gems: number
  hearts: { count: number; updatedAt: number }
  daily: Record<LocalDate, { xp: number; sessions: number; chest?: boolean }>
  achievements: Record<string, number>
  perfectLessons: number
  checkpointsPassed: number
  courses: Record<string, CourseProgress>
  /** The last event folded in; used for timezone-travel forgiveness. */
  last?: { ts: number; tz: string; localDate: LocalDate }
}

/** Every event from before topics (plans/04) belongs to the first course. */
export const LEGACY_COURSE = 'rust'

export const emptyCourse = (): CourseProgress => ({ levels: {}, openedChests: [], concepts: {}, mistakes: {}, xp: 0 })
const NO_COURSE: CourseProgress = Object.freeze(emptyCourse())

/** A course's state, empty for a course not started. Read-only. */
export const courseProgress = (p: Progress, course: string): CourseProgress => p.courses[course] ?? NO_COURSE

/** Copy-on-write: a fresh copy of one course's state, put into `s` (itself a fresh copy). */
function editCourse(s: Progress, course: string | undefined): CourseProgress {
  const id = course ?? LEGACY_COURSE
  const c = { ...(s.courses[id] ?? emptyCourse()) }
  s.courses = { ...s.courses, [id]: c }
  return c
}

export function initialProgress(): Progress {
  return {
    streak: initialStreak('1970-01-02'),
    xp: 0,
    gems: 0,
    hearts: { count: MAX_HEARTS, updatedAt: 0 },
    daily: {},
    achievements: {},
    perfectLessons: 0,
    checkpointsPassed: 0,
    courses: {},
  }
}

// ---- Hearts ----

export function heartsAt(h: Progress['hearts'], now: number): number {
  if (h.count >= MAX_HEARTS) return MAX_HEARTS
  return Math.min(MAX_HEARTS, h.count + Math.floor(Math.max(0, now - h.updatedAt) / HEART_REGEN_MS))
}

function loseHeart(h: Progress['hearts'], now: number): Progress['hearts'] {
  const current = heartsAt(h, now)
  if (current >= MAX_HEARTS) return { count: MAX_HEARTS - 1, updatedAt: now } // regen timer starts now
  const regenerated = current - h.count
  return { count: Math.max(0, current - 1), updatedAt: h.updatedAt + regenerated * HEART_REGEN_MS }
}

// ---- Concept strength and mistakes (plans/01 §3.11) ----

function applyResults(s: CourseProgress, results: AnswerResult[], ev: DomainEvent) {
  const byConcept = new Map<string, boolean[]>()
  const mistakes = { ...s.mistakes }
  for (const r of results) {
    for (const c of r.concepts) byConcept.set(c, [...(byConcept.get(c) ?? []), r.ok])
    delete mistakes[r.ref] // re-added last so insertion order is recency
    if (!r.ok) mistakes[r.ref] = { at: ev.ts }
  }
  s.mistakes = Object.fromEntries(Object.entries(mistakes).slice(-MAX_MISTAKES))
  s.concepts = { ...s.concepts }
  for (const [c, oks] of byConcept) {
    const prev = s.concepts[c]
    const right = oks.filter(Boolean).length
    // Leitner: only a review on or after the due date moves a concept up; earlier successes leave it where it is.
    const early = !!prev && prev.due > ev.localDate
    const box = oks.length !== right ? 0 : early ? prev.box : Math.min(6, (prev?.box ?? 0) + 1)
    s.concepts[c] = {
      box,
      due: early && box ? prev.due : addDays(ev.localDate, box ? BOX_DAYS[box - 1]! : 0),
      correct: (prev?.correct ?? 0) + right,
      incorrect: (prev?.incorrect ?? 0) + oks.length - right,
    }
  }
}

// ---- Streak settling ----

/**
 * Flying east across the date line can skip a local date entirely. If the previous and next moments map
 * to a date in between under the other timezone, that date is forgiven (kept alive, not counted)
 * (plans/01 §3.7: "accept the day if any event exists on either local date").
 */
export function forgiveTravel(
  s: StreakState,
  prev: { ts: number; tz: string; localDate: LocalDate } | undefined,
  next: { ts: number; tz: string; localDate: LocalDate },
): StreakState {
  if (!prev || prev.tz === next.tz || daysBetween(prev.localDate, next.localDate) < 2) return s
  const days = { ...s.days }
  for (const d of [toLocalDate(next.ts, prev.tz), toLocalDate(prev.ts, next.tz)])
    if (d > prev.localDate && d < next.localDate && !days[d]) days[d] = 'repaired'
  return { ...s, days }
}

/** Drops level, chest, mistake and newly taught concept state. Does not settle the streak or move `last`. */
function applyRewind(p: Progress, payload: RewindPayload): Progress {
  const levels = new Set(payload.levelIds)
  const chests = new Set(payload.chestIds)
  const concepts = new Set(payload.conceptIds)
  const s = { ...p }
  const c = editCourse(s, payload.course)
  c.levels = Object.fromEntries(Object.entries(c.levels).filter(([id]) => !levels.has(id)))
  c.openedChests = c.openedChests.filter((id) => !chests.has(id))
  c.mistakes = Object.fromEntries(Object.entries(c.mistakes).filter(([ref]) => !levels.has(ref.split('/')[0] ?? '')))
  c.concepts = Object.fromEntries(Object.entries(c.concepts).filter(([id]) => !concepts.has(id)))
  return s
}

function settle(p: Progress, at: { ts: number; tz: string; localDate: LocalDate }) {
  // The first event starts the streak calendar; nothing before it can be missed.
  const start = p.last ? p.streak : { ...p.streak, lastSettledDate: addDays(at.localDate, -1) }
  return reconcileStreak(forgiveTravel(start, p.last, at), at.localDate)
}

// ---- Fold ----

export function apply(p: Progress, ev: DomainEvent): { state: Progress; notices: Notice[] } {
  if (ev.type === 'progress_rewound') return { state: applyRewind(p, ev.payload), notices: [] }
  const r = settle(p, ev)
  const notices: Notice[] = [...r.events]
  const s: Progress = { ...p, streak: r.state, last: { ts: ev.ts, tz: ev.tz, localDate: ev.localDate } }
  const day = { ...(s.daily[ev.localDate] ?? { xp: 0, sessions: 0 }) }

  switch (ev.type) {
    case 'lesson_completed': {
      const { levelId, xp, accuracy, mistakes, checkpoint, hinted } = ev.payload
      const c = editCourse(s, ev.payload.course)
      const prev = c.levels[levelId]
      c.levels = {
        ...c.levels,
        [levelId]: {
          lessons: (prev?.lessons ?? 0) + 1,
          bestAccuracy: Math.max(prev?.bestAccuracy ?? 0, accuracy),
          firstCompletedAt: prev?.firstCompletedAt ?? ev.ts,
        },
      }
      s.xp += xp
      c.xp += xp
      day.xp += xp
      day.sessions += 1
      if (!mistakes && !hinted) s.perfectLessons += 1
      if (checkpoint && !prev) s.checkpointsPassed += 1
      const st = onSessionCompleted(s.streak, ev.localDate)
      s.streak = st.state
      notices.push(...st.events)
      applyResults(c, ev.payload.results ?? [], ev)
      break
    }
    case 'practice_completed': {
      const c = editCourse(s, ev.payload.course)
      s.xp += ev.payload.xp
      c.xp += ev.payload.xp
      day.xp += ev.payload.xp
      day.sessions += 1
      // Practice never costs hearts and always gives one back (plans/01 §3.8); regen progress is kept.
      const current = heartsAt(s.hearts, ev.ts)
      s.hearts = { count: Math.min(MAX_HEARTS, current + 1), updatedAt: s.hearts.updatedAt + (current - s.hearts.count) * HEART_REGEN_MS }
      const st = onSessionCompleted(s.streak, ev.localDate)
      s.streak = st.state
      notices.push(...st.events)
      applyResults(c, ev.payload.results, ev)
      break
    }
    case 'gems_awarded':
      s.gems += ev.payload.gems
      if (ev.payload.reason === 'daily-goal') day.chest = true
      if (ev.payload.reason === 'path-chest' && ev.payload.ref) {
        const c = editCourse(s, ev.payload.course)
        c.openedChests = [...c.openedChests, ev.payload.ref]
      }
      notices.push({ type: 'gems', gems: ev.payload.gems, reason: ev.payload.reason })
      break
    case 'placement_completed': {
      // No XP, gems, achievements, session or streak: skipped content isn't earned. Never lowers progress.
      const c = editCourse(s, ev.payload.course)
      c.levels = { ...c.levels }
      for (const { id, lessons } of ev.payload.levels) {
        const prev = c.levels[id]
        if ((prev?.lessons ?? 0) >= lessons) continue
        c.levels[id] = { bestAccuracy: 0, firstCompletedAt: ev.ts, ...prev, lessons, viaPlacement: true }
      }
      c.openedChests = [...new Set([...c.openedChests, ...ev.payload.chests])]
      break
    }
    case 'gems_spent':
      s.gems -= ev.payload.gems
      if (ev.payload.item === 'freeze') s.streak = equipFreeze(s.streak) ?? s.streak
      if (ev.payload.item === 'hearts') s.hearts = { count: MAX_HEARTS, updatedAt: ev.ts }
      if (ev.payload.item === 'repair') {
        const rep = repairStreak(s.streak, ev.localDate, 'gems')
        s.streak = rep.state
        notices.push(...rep.events)
      }
      break
    case 'heart_lost':
      s.hearts = loseHeart(s.hearts, ev.ts)
      break
    case 'achievement_unlocked':
      s.achievements = { ...s.achievements, [ev.payload.id]: ev.ts }
      notices.push({ type: 'achievement', id: ev.payload.id })
      break
  }
  s.daily = { ...s.daily, [ev.localDate]: day }
  return { state: s, notices }
}

export function fold(events: DomainEvent[]): Progress {
  return events.reduce((p, ev) => apply(p, ev).state, initialProgress())
}

// ---- Read model for "now" ----

/** The state as of `now`: streak settled to today (without writing anything), hearts regenerated. */
export function viewAt(p: Progress, now: number, tz: string) {
  const today = toLocalDate(now, tz)
  const streak = p.last ? settle(p, { ts: now, tz, localDate: today }).state : initialStreak(today)
  return {
    today,
    streak,
    hearts: heartsAt(p.hearts, now),
    todayXp: p.daily[today]?.xp ?? 0,
    extendedToday: streak.days[today] === 'active',
    canRepair: canRepair(streak, today),
    repairCost: streak.lostStreak ? repairCost(streak.lostStreak.length) : 0,
  }
}
export type ProgressView = ReturnType<typeof viewAt>

// ---- Achievements (plans/01 §3.10) ----

export interface Achievement {
  id: string
  title: string
  description: string
  gems: number
  earned: (p: Progress, ev: DomainEvent) => boolean
}

const lessonAt = (ev: DomainEvent, test: (hour: number) => boolean) =>
  ev.type === 'lesson_completed' && test(localHour(ev.ts, ev.tz))

/** Global achievements: they count across every course. Ids are stored in events, so never rename one. */
export const ACHIEVEMENTS: Achievement[] = [
  { id: 'hello-world', title: 'Hello, World!', description: 'Finish your first lesson', gems: 25, earned: (p) => Object.values(p.courses).some((c) => Object.keys(c.levels).length > 0) },
  { id: 'perfectionist', title: 'Perfectionist', description: 'Finish 10 lessons without a mistake', gems: 50, earned: (p) => p.perfectLessons >= 10 },
  { id: 'checkpoint', title: 'Checked', description: 'Pass a unit checkpoint', gems: 25, earned: (p) => p.checkpointsPassed >= 1 },
  { id: 'streak-7', title: 'Week one', description: 'Reach a 7-day streak', gems: 50, earned: (p) => p.streak.longestStreak >= 7 },
  { id: 'streak-30', title: 'Habit', description: 'Reach a 30-day streak', gems: 100, earned: (p) => p.streak.longestStreak >= 30 },
  { id: 'streak-100', title: 'Centurion', description: 'Reach a 100-day streak', gems: 100, earned: (p) => p.streak.longestStreak >= 100 },
  { id: 'streak-365', title: 'Year of practice', description: 'Reach a 365-day streak', gems: 100, earned: (p) => p.streak.longestStreak >= 365 },
  { id: 'night-owl', title: 'Night Owl', description: 'Finish a lesson after 10pm', gems: 25, earned: (_p, ev) => lessonAt(ev, (h) => h >= 22) },
  { id: 'early-crab', title: 'Early Bird', description: 'Finish a lesson before 7am', gems: 25, earned: (_p, ev) => lessonAt(ev, (h) => h < 7) },
  { id: 'xp-500', title: 'Five hundred', description: 'Earn 500 XP', gems: 50, earned: (p) => p.xp >= 500 },
]

/** A topic's `courseComplete` (plans/04 §6.4): earned by passing its final level, not by placing past it. */
export interface CourseComplete {
  /** The course (topic id) it belongs to. */
  course: string
  id: string
  title: string
  description: string
  level: string
}
export const courseAchievement = ({ course, level, ...c }: CourseComplete): Achievement => ({
  ...c,
  gems: 100,
  earned: (p) => {
    const l = courseProgress(p, course).levels[level]
    return !!l && !l.viaPlacement
  },
})

// ---- Commands ----

export interface Ctx {
  now: number
  tz: string
  dailyGoalXp: number
  /** The course being played: stamped on the events that change course state (plans/04 §7.2). */
  course: string
  /** Course achievements of the topic(s), from topic config, on top of the global ACHIEVEMENTS. */
  courseAchievements?: Achievement[]
  /** Injected for tests; returns [0, 1). */
  random?: () => number
}

/** Builds a batch of events, folding each so later decisions see earlier effects. */
function batch(p: Progress, ctx: Ctx) {
  let state = p
  const events: DomainEvent[] = []
  const notices: Notice[] = []
  const localDate = toLocalDate(ctx.now, ctx.tz)
  const push = (body: EventBody) => {
    const ev = { ...body, ts: ctx.now, localDate, tz: ctx.tz } as DomainEvent
    const r = apply(state, ev)
    state = r.state
    events.push(ev)
    notices.push(...r.notices)
    return { ev, notices: r.notices }
  }
  return { push, get state() { return state }, events, notices, localDate }
}

const between = ([lo, hi]: readonly [number, number], random: () => number) => lo + Math.floor(random() * (hi - lo + 1))

function unlockAchievements(b: ReturnType<typeof batch>, trigger: DomainEvent, ctx: Ctx) {
  for (const a of [...ACHIEVEMENTS, ...(ctx.courseAchievements ?? [])]) {
    if (b.state.achievements[a.id] || !a.earned(b.state, trigger)) continue
    b.push({ type: 'achievement_unlocked', payload: { id: a.id } })
    b.push({ type: 'gems_awarded', payload: { gems: a.gems, reason: 'achievement', ref: a.id } })
  }
}

/** Milestone, daily-goal chest: what any XP-earning session can trigger. */
function sessionRewards(b: ReturnType<typeof batch>, notices: Notice[], goalBefore: boolean, ctx: Ctx, random: () => number) {
  for (const n of notices)
    if (n.type === 'streak_milestone')
      b.push({ type: 'gems_awarded', payload: { gems: milestoneGems(n.length), reason: 'milestone', ref: String(n.length) } })
  const day = b.state.daily[b.localDate]
  if (!goalBefore && (day?.xp ?? 0) >= ctx.dailyGoalXp && !day?.chest) {
    const gems = between(GEMS.dailyChest, random)
    b.push({ type: 'gems_awarded', payload: { gems, reason: 'daily-goal', ref: b.localDate } })
    b.notices.push({ type: 'daily_goal_reached', gems })
  }
}

export interface LessonResult {
  levelId: string
  lessonId: string
  checkpoint: boolean
  codeRead?: boolean
  build?: 'step' | 'final'
  accuracy: number
  mistakes: number
  durationMs: number
  /** Set when the learner revealed a hint. The lesson is not perfect, and no heart is lost. */
  hinted?: boolean
  /** Extra XP from 10-in-a-row combos, added on top of the lesson's base XP. */
  comboXp?: number
  results?: AnswerResult[]
}

export function completeLesson(p: Progress, r: LessonResult, ctx: Ctx) {
  const random = ctx.random ?? Math.random
  const b = batch(p, ctx)
  const goalBefore = (p.daily[b.localDate]?.xp ?? 0) >= ctx.dailyGoalXp
  const firstPass = !courseProgress(p, ctx.course).levels[r.levelId]
  const perfect = !r.mistakes && !r.hinted
  const base = r.checkpoint ? XP.checkpoint : r.codeRead ? XP.codeRead : r.build ? XP.build + (r.build === 'final' ? XP.buildDone : 0) : XP.lesson + (perfect ? XP.perfectBonus : 0)
  const xp = base + (r.comboXp ?? 0)
  const { ev, notices } = b.push({ type: 'lesson_completed', payload: { ...r, xp, course: ctx.course } })

  if (perfect) b.push({ type: 'gems_awarded', payload: { gems: GEMS.perfectLesson, reason: 'perfect-lesson' } })
  if (r.checkpoint && firstPass)
    b.push({ type: 'gems_awarded', payload: { gems: GEMS.checkpoint, reason: 'checkpoint', ref: r.levelId } })
  sessionRewards(b, notices, goalBefore, ctx, random)
  unlockAchievements(b, ev, ctx)
  return { events: b.events, notices: b.notices, state: b.state, xp }
}

export function completePractice(p: Progress, kind: 'smart' | 'mistakes' | 'unit', results: AnswerResult[], ctx: Ctx, comboXp = 0) {
  const b = batch(p, ctx)
  const goalBefore = (p.daily[b.localDate]?.xp ?? 0) >= ctx.dailyGoalXp
  const xp = XP.practice + comboXp
  const { ev, notices } = b.push({ type: 'practice_completed', payload: { kind, xp, results, course: ctx.course } })
  sessionRewards(b, notices, goalBefore, ctx, ctx.random ?? Math.random)
  unlockAchievements(b, ev, ctx)
  return { events: b.events, notices: b.notices, state: b.state, xp }
}

export function rewindProgress(p: Progress, payload: RewindPayload, ctx: Ctx) {
  const b = batch(p, ctx)
  b.push({ type: 'progress_rewound', payload: { ...payload, course: ctx.course } })
  return { events: b.events, state: b.state }
}

export function completePlacement(p: Progress, payload: PlacementPayload, ctx: Ctx) {
  const b = batch(p, ctx)
  b.push({ type: 'placement_completed', payload: { ...payload, course: ctx.course } })
  return { events: b.events, state: b.state }
}

export type BuyError = 'not-enough-gems' | 'freezes-full' | 'nothing-to-repair' | 'hearts-full'

export function buy(p: Progress, item: ShopItem, ctx: Ctx): { events: DomainEvent[]; state: Progress } | { error: BuyError } {
  const v = viewAt(p, ctx.now, ctx.tz)
  const price = item === 'repair' ? v.repairCost : PRICES[item]
  if (item === 'freeze' && v.streak.freezesEquipped >= MAX_FREEZES) return { error: 'freezes-full' }
  if (item === 'repair' && !v.canRepair) return { error: 'nothing-to-repair' }
  if (item === 'hearts' && v.hearts >= MAX_HEARTS) return { error: 'hearts-full' }
  if (p.gems < price) return { error: 'not-enough-gems' }
  const b = batch(p, ctx)
  b.push({ type: 'gems_spent', payload: { gems: price, item } })
  return { events: b.events, state: b.state }
}

export function openChest(p: Progress, chestId: string, ctx: Ctx) {
  if (courseProgress(p, ctx.course).openedChests.includes(chestId)) return { events: [], state: p, gems: 0 }
  const b = batch(p, ctx)
  const gems = between(GEMS.pathChest, ctx.random ?? Math.random)
  b.push({ type: 'gems_awarded', payload: { gems, reason: 'path-chest', ref: chestId, course: ctx.course } })
  return { events: b.events, state: b.state, gems }
}

/** Hearts mode only, new lessons only (plans/01 §3.8). */
export function wrongAnswer(p: Progress, ctx: Ctx) {
  const b = batch(p, ctx)
  b.push({ type: 'heart_lost', payload: {} })
  return { events: b.events, state: b.state }
}
