import type { ContentManifest, TopicEntry, TopicStrings } from '@code-nybbles/content-build/schema'
import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import { activeTopicId, loadManifest, loadTopics, TOPIC_KEY } from '@/content/loader'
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
  compilesPrompt: 'Does this compile?',
}

export const topicText = (strings: TopicStrings, title: string, key: keyof TopicStrings) =>
  (strings[key] ?? DEFAULT_STRINGS[key]).replaceAll('{title}', title)

/**
 * The topics in this build and the active one's config (plans/04 §6.1). Empty until `load()` resolves.
 * With one topic, the switcher is hidden and the app behaves as a single-topic app.
 */
export const useTopicStore = defineStore('topic', () => {
  const topics = shallowRef<TopicEntry[]>([])
  const activeId = ref<string>()
  const manifest = shallowRef<ContentManifest>()
  let loading: Promise<void> | undefined
  /** Safe to call from anywhere; loads once. */
  const load = () =>
    (loading ??= (async () => {
      const [list, id] = await Promise.all([loadTopics(), activeTopicId()])
      manifest.value = await loadManifest(id)
      topics.value = list
      activeId.value = id
    })())

  /** Make `id` the active topic. Views are keyed by `activeId`, so they reload their content. */
  async function switchTo(id: string) {
    await load()
    const m = await loadManifest(id)
    localStorage.setItem(TOPIC_KEY, id)
    manifest.value = m
    activeId.value = id
  }

  const config = computed(() => manifest.value?.topic)
  const title = computed(() => manifest.value?.course.title ?? '')
  const multi = computed(() => topics.value.length > 1)
  const text = (key: keyof TopicStrings) => topicText(config.value?.strings ?? {}, title.value, key)
  const colour = computed(() => `var(--c-section-${config.value?.colour ?? 'purple'})`)
  const highlighter = computed(() => config.value?.language?.highlighter ?? config.value?.language?.adapter)
  const runner = computed(() => config.value?.language?.runner)
  /** Placement only makes sense when there is a later section to skip to (plans/04 §6.5). */
  const hasPlacement = computed(() => (manifest.value?.sections.length ?? 0) >= 2)
  const achievements = computed<Achievement[]>(() => {
    const c = config.value?.courseComplete
    return c && activeId.value ? [courseAchievement({ ...c, course: activeId.value })] : []
  })

  return { topics, activeId, manifest, load, switchTo, config, title, multi, text, colour, highlighter, runner, hasPlacement, achievements }
})
