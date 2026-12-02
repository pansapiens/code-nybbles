<template>
  <header class="top-hud">
    <!-- The switcher only exists when this build has more than one topic (plans/04 §6.6). -->
    <button v-if="topic.multi" type="button" class="course-badge" :style="{ background: topic.colour }" :aria-label="`${topic.title} course. Switch course`" @click="sheet = true">
      {{ topic.title }}
    </button>
    <span v-else class="course-badge" :style="{ background: topic.colour }" :title="`${topic.title} course`">{{ topic.title }}</span>
    <BottomSheet v-if="topic.multi" v-model:open="sheet" title="Your courses">
      <div class="stack">
        <DuoButton
          v-for="t in mine"
          :key="t.id"
          block
          :variant="t.id === topic.activeId ? 'primary' : 'secondary'"
          :aria-current="t.id === topic.activeId ? 'true' : undefined"
          @click="choose(t.id)"
        >
          {{ t.title }} · {{ courseProgress(progress.state, t.id).xp }} XP
        </DuoButton>
        <DuoButton v-if="mine.length < topic.topics.length" block variant="ghost" @click="addCourse">Add a course</DuoButton>
      </div>
    </BottomSheet>
    <div class="row chips">
      <HudChip
        kind="streak"
        :value="progress.view.streak.currentStreak"
        :dim="!progress.view.extendedToday"
        @click="router.push('/streak')"
      />
      <HudChip kind="gems" :value="progress.state.gems" @click="router.push('/shop')" />
      <HudChip kind="hearts" :value="progress.view.hearts" :infinite="!settings.heartsMode" />
    </div>
  </header>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import BottomSheet from './BottomSheet.vue'
import DuoButton from './DuoButton.vue'
import HudChip from './HudChip.vue'
import { courseProgress } from '@/domain/progress'
import { useProgressStore } from '@/stores/progress'
import { useSettingsStore } from '@/stores/settings'
import { useTopicStore } from '@/stores/topic'

const router = useRouter()
const progress = useProgressStore()
const settings = useSettingsStore()
const topic = useTopicStore()
void topic.load()
const sheet = ref(false)

/** Courses the learner has started: chosen in onboarding, played, or open now. */
const mine = computed(() => {
  const started = new Set([...Object.keys(progress.profile?.courses ?? {}), ...Object.keys(progress.state.courses), topic.activeId])
  return topic.topics.filter((t) => started.has(t.id))
})

async function choose(id: string) {
  sheet.value = false
  if (id !== topic.activeId) await topic.switchTo(id)
  void router.push('/')
}
function addCourse() {
  sheet.value = false
  void router.push({ name: 'add-course' })
}
</script>

<style scoped>
.top-hud {
  position: sticky;
  top: 0;
  z-index: 5;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: calc(var(--hud-h) + var(--safe-top));
  padding: var(--safe-top) var(--s-3) 0;
  border-bottom: 2px solid var(--c-border);
  background: var(--c-canvas);
}
.course-badge {
  min-height: var(--touch-min);
  border: 0;
  font: inherit;
  padding: var(--s-1) var(--s-3);
  border-radius: var(--radius-tile);
  color: var(--c-on-primary);
  font-weight: 900;
}
</style>
