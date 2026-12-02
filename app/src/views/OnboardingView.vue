<template>
  <main class="view stack onboarding">
    <template v-if="step === 'welcome'">
      <h1>Welcome to {{ APP_NAME }}</h1>
      <p>{{ topic.multi ? APP_DESCRIPTION : topic.text('intro') }}</p>
      <DuoButton block @click="step = topic.multi ? 'topic' : 'experience'">Get started</DuoButton>
    </template>

    <template v-else-if="step === 'topic'">
      <h1>What do you want to learn?</h1>
      <DuoButton v-for="t in choices" :key="t.id" block variant="secondary" @click="chooseTopic(t.id)">{{ t.title }}</DuoButton>
      <DuoButton v-if="add" block variant="ghost" @click="router.back()">Cancel</DuoButton>
    </template>

    <template v-else-if="step === 'experience'">
      <h1>{{ topic.text('experienceQuestion') }}</h1>
      <DuoButton v-for="o in EXPERIENCE" :key="o.value" block variant="secondary" @click="chooseExperience(o.value)">
        {{ topic.text(o.label) }}
      </DuoButton>
    </template>

    <template v-else-if="step === 'goal'">
      <h1>Pick a daily goal</h1>
      <p>A little every day beats a lot once a week. You can change this in Settings.</p>
      <div class="row">
        <AnswerTile v-for="g in DAILY_GOALS" :key="g" :state="game.dailyGoal === g ? 'selected' : 'idle'" @click="game.setDailyGoal(g)">
          {{ g }} XP
        </AnswerTile>
      </div>
      <DuoButton block @click="step = 'reminder'">Continue</DuoButton>
    </template>

    <template v-else-if="step === 'reminder'">
      <h1>When should we remind you?</h1>
      <p>Pick a time you could do a lesson each day. It is optional.</p>
      <label class="stack">
        Reminder time
        <input v-model="reminder" type="time" class="time" />
      </label>
      <DuoButton block :disabled="!reminder" @click="setReminder(reminder)">Continue</DuoButton>
      <DuoButton block variant="ghost" @click="setReminder('')">Skip</DuoButton>
    </template>

    <template v-else>
      <h1>Want to skip the basics?</h1>
      <p>A short test can unlock the sections you already know. You can take it later from Settings.</p>
      <DuoButton block @click="finish('/placement')">Take a short test</DuoButton>
      <DuoButton block variant="ghost" @click="finish()">Start from the beginning</DuoButton>
    </template>
  </main>
</template>

<script setup lang="ts">
import { APP_DESCRIPTION, APP_NAME } from '@/flavour'
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import AnswerTile from '@/components/AnswerTile.vue'
import DuoButton from '@/components/DuoButton.vue'
import { loadCourse } from '@/content/loader'
import { unitNodes } from '@/domain/path'
import { DAILY_GOALS } from '@/domain/progress'
import type { Experience } from '@/db/schema'
import { useProgressStore } from '@/stores/progress'
import { useTopicStore } from '@/stores/topic'

const EXPERIENCE = [
  { value: 'new', label: 'experienceNew' },
  { value: 'related', label: 'experienceRelated' },
  { value: 'some', label: 'experienceSome' },
] as const
const topic = useTopicStore()
void topic.load()

/** `add`: "Add a course" from the course switcher; only the course questions, not the first-launch ones. */
const props = defineProps<{ add?: boolean }>()
const router = useRouter()
const game = useProgressStore()
void game.load()
const step = ref<'welcome' | 'topic' | 'experience' | 'goal' | 'reminder' | 'placement'>(props.add ? 'topic' : 'welcome')
const reminder = ref('')
const experience = ref<Experience>('new')
/** Adding a course offers the topics not started yet; first launch offers them all. */
const choices = computed(() => topic.topics.filter((t) => !props.add || !game.profile?.courses?.[t.id]))

async function chooseTopic(id: string) {
  await topic.switchTo(id)
  step.value = 'experience'
}

async function chooseExperience(e: Experience) {
  experience.value = e
  await topic.load()
  // Plain objects: IndexedDB can't store Vue's reactive proxies.
  const courses = { ...JSON.parse(JSON.stringify(game.profile?.courses ?? {})), [topic.activeId!]: { experience: e, addedAt: Date.now() } }
  await game.saveProfile({ courses })
  if (props.add) await placementOrFinish()
  else step.value = 'goal'
}

async function setReminder(time: string) {
  if (time) await game.saveProfile({ reminderTime: time })
  await placementOrFinish()
}

/** A placement test needs something to skip to: a learner who knows some, and a course of 2+ sections. */
async function placementOrFinish() {
  if (experience.value === 'new' || !topic.hasPlacement) await finish()
  else step.value = 'placement'
}

/** Marks onboarding done, then goes to `to`, or straight into the first lesson. */
async function finish(to?: string) {
  if (!props.add) await game.saveProfile({ onboardedAt: Date.now() })
  void navigator.storage?.persist?.() // makes eviction of IndexedDB less likely (plans/01 §5)
  if (to) return void router.push(to)
  const first = (await loadCourse()).sections[0]!.units[0]!
  const level = unitNodes(first)[0]!.id
  void router.push({ name: 'lesson', params: { levelId: level, lessonId: first.levels[level]!.lessons[0]!.id } })
}
</script>

<style scoped>
.onboarding {
  max-width: var(--path-max);
  margin: 0 auto;
  justify-content: center;
  min-height: 100dvh;
  padding-top: calc(var(--s-4) + var(--safe-top));
}
.time {
  min-height: var(--touch-min);
  padding: var(--s-2) var(--s-3);
  border: 2px solid var(--c-border);
  border-radius: var(--radius-tile);
  background: var(--c-canvas);
  color: var(--c-text);
  font: inherit;
}
</style>
