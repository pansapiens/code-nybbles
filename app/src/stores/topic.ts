import type { ContentManifest, TopicStrings } from '@code-nybbles/content-build/schema'
import { defineStore } from 'pinia'
import { computed, shallowRef } from 'vue'
import { loadManifest } from '@/content/loader'
import { courseAchievement, type Achievement } from '@/domain/progress'

/** Generic wording; a topic overrides any of these in topic.yaml `strings:` (plans/04 §4). */
export const DEFAULT_STRINGS: Required<TopicStrings> = {
  intro: 'Learn {title} in small, friendly steps. A few quick questions first, then your first lesson.',
  experienceQuestion: 'How much {title} do you know?',
  experienceNew: 'I am new to {title}',
  experienceRelated: 'I know something similar',
  experienceSome: 'I know some {title}',
  placementHint: 'Already know some {title}? Answer a few questions to skip ahead.',
  bookRef: 'Read more',
}

export const topicText = (strings: TopicStrings, title: string, key: keyof TopicStrings) =>
  (strings[key] ?? DEFAULT_STRINGS[key]).replaceAll('{title}', title)

/** The active topic's config, from its manifest (plans/04 §6.1). Empty until `load()` resolves. */
export const useTopicStore = defineStore('topic', () => {
  const manifest = shallowRef<ContentManifest>()
  let loading: Promise<void> | undefined
  /** Safe to call from anywhere; loads once. */
  const load = () => (loading ??= loadManifest().then((m) => void (manifest.value = m)))

  const config = computed(() => manifest.value?.topic)
  const title = computed(() => manifest.value?.course.title ?? '')
  const text = (key: keyof TopicStrings) => topicText(config.value?.strings ?? {}, title.value, key)
  const colour = computed(() => `var(--c-section-${config.value?.colour ?? 'purple'})`)
  const highlighter = computed(() => config.value?.language?.highlighter ?? config.value?.language?.adapter)
  const runner = computed(() => config.value?.language?.runner)
  const achievements = computed<Achievement[]>(() => {
    const c = config.value?.courseComplete
    return c ? [courseAchievement(c)] : []
  })

  return { manifest, load, config, title, text, colour, highlighter, runner, achievements }
})
