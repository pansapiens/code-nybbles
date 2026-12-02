import Dexie, { type Table } from 'dexie'
import type { LocalDate } from '@/domain/dates'
import { type DailyGoal, type DomainEvent, LEGACY_COURSE, type Progress } from '@/domain/progress'

/** Append-only source of truth, designed for v2 sync (plans/01 §6, §9.4). Never mutated. */
export type ActivityEvent = DomainEvent & {
  id: string // uuidv7
  deviceId: string
  syncedAt?: number
}

/** How much the learner knew at the start. Before plans/04 these were 'other-lang' and 'some-rust'. */
export type Experience = 'new' | 'related' | 'some'
const OLD_EXPERIENCE: Record<string, Experience> = { 'other-lang': 'related', 'some-rust': 'some' }
export const migrateExperience = (e: string): Experience => OLD_EXPERIENCE[e] ?? (e as Experience)

export interface CourseStart {
  experience: Experience
  addedAt: number
}

/** A profile from before plans/04 has one top-level `experience`, for the only course there was. */
export function migrateProfile<P extends { experience?: string; courses?: Record<string, CourseStart>; createdAt: number }>(p: P): P {
  if (p.courses) return p
  const { experience, ...rest } = p
  return { ...rest, courses: experience ? { [LEGACY_COURSE]: { experience: migrateExperience(experience), addedAt: p.createdAt } } : {} } as P
}

export interface Profile {
  id: 'me'
  createdAt: number
  deviceId: string
  displayName?: string
  /** Before plans/04: the experience for the only course. Read through `migrateProfile`. */
  experience?: string
  /** The courses (topics) the learner has started, with what they knew at the start. */
  courses?: Record<string, CourseStart>
  dailyGoalXp: DailyGoal
  reminderTime?: string // 'HH:mm'
  /** Set when the first-launch onboarding finishes (or is abandoned for the placement test). */
  onboardedAt?: number
  mascotOutfit?: string
}

/**
 * Derived state: `fold(events)` cached as one row (plans/01 §6 "derived tables").
 * ponytail: a single snapshot row instead of a table per entity; fine while Progress is a few hundred KB
 * (it grows by one `days` entry per day). Split it into tables if it ever gets large.
 */
export interface Derived {
  id: 'progress'
  /** Bump `DERIVED_VERSION` when the reducer changes; stale snapshots are rebuilt from events. */
  version: number
  state: Progress
}

export interface ConceptStrength {
  conceptId: string
  box: number // Leitner box 0..6
  dueDate: LocalDate
  correct: number
  incorrect: number
  lastSeenAt: number
}

export interface MistakeRecord {
  id: string
  exerciseId: string
  lessonId: string
  answeredAt: number
  given: unknown
  resolved: boolean
}

export const DB_NAME = 'code-nybbles'

export class CodeNybblesDB extends Dexie {
  events!: Table<ActivityEvent, string>
  profile!: Table<Profile, string>
  derived!: Table<Derived, string>
  concepts!: Table<ConceptStrength, string>
  mistakes!: Table<MistakeRecord, string>

  constructor(name = DB_NAME) {
    super(name)
    this.version(1).stores({
      events: 'id, type, localDate, ts, syncedAt',
      profile: 'id',
      levelProgress: 'levelId',
      dailyStats: 'localDate',
      streak: 'id',
      wallet: 'id',
      concepts: 'conceptId, dueDate',
      mistakes: 'id, exerciseId, resolved, answeredAt',
      settings: 'key',
    })
    // v2: per-entity derived tables replaced by one snapshot row; settings live in localStorage.
    this.version(2).stores({
      levelProgress: null,
      dailyStats: null,
      streak: null,
      wallet: null,
      settings: null,
      derived: 'id',
    })
  }
}

export const db = new CodeNybblesDB()
