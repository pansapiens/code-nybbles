<template>
  <section class="view stack">
    <h1>Playground</h1>
    <p v-if="!runner" class="note">There's no Playground for {{ topic.title }}.</p>
    <template v-else>
    <label for="editor" class="note">{{ topic.title }} code</label>
    <textarea
      id="editor"
      ref="editor"
      v-model="code"
      class="editor"
      rows="14"
      spellcheck="false"
      autocapitalize="off"
      autocorrect="off"
      @keydown.tab.prevent="insert('    ')"
    />
    <!-- mousedown.prevent keeps focus (and the soft keyboard) in the editor. -->
    <div class="keys" role="toolbar" :aria-label="`${topic.title} symbols`">
      <button v-for="k in runner.symbols" :key="k" type="button" class="key" @mousedown.prevent @click="insert(k === 'Tab' ? '    ' : k)">{{ k }}</button>
    </div>
    <div class="actions">
      <DuoButton block :disabled="!!blocked" @click="runCode('run')">{{ running ? 'Running...' : 'RUN' }}</DuoButton>
      <DuoButton v-if="hasTests" block variant="secondary" :disabled="!!blocked" @click="runCode('test')">TEST</DuoButton>
    </div>
    <p v-if="blocked" class="note" role="status">{{ blocked }}</p>
    <pre v-if="result" class="output" aria-label="Output" aria-live="polite"><template v-if="result.stdout">{{ result.stdout }}</template><span v-if="result.stderr" class="err">{{ result.stderr }}</span></pre>
    <p class="note">Runs on {{ kind!.host }}</p>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import DuoButton from '@/components/DuoButton.vue'
import { retryIn, RUNNERS, type RunResult } from '@/services/code-runner'
import { useTopicStore } from '@/stores/topic'

const topic = useTopicStore()
const runner = computed(() => topic.runner)
const kind = computed(() => (runner.value ? RUNNERS[runner.value.kind] : undefined))
// One saved program per topic (plans/04 §6.3).
const key = computed(() => `playground-code:${topic.manifest?.course.id}`)
const code = ref('')
const editor = ref<HTMLTextAreaElement>()
const hasTests = computed(() => !!kind.value?.hasTests(code.value))
void topic.load().then(() => {
  const legacy = kind.value?.legacyKey
  code.value = localStorage.getItem(key.value) ?? (legacy && localStorage.getItem(legacy)) ?? runner.value?.starter ?? ''
  watch(code, (c) => localStorage.setItem(key.value, c))
})

const running = ref(false)
const result = ref<RunResult>()
const wait = ref(0)
const online = ref(navigator.onLine)
const setOnline = () => (online.value = navigator.onLine)
addEventListener('online', setOnline)
addEventListener('offline', setOnline)

const blocked = computed(() => {
  if (!online.value) return "You're offline. The Playground needs a connection."
  if (wait.value) return `Too many runs. Try again in ${wait.value} s.`
  return ''
})

let timer: ReturnType<typeof setInterval> | undefined
async function runCode(mode: 'run' | 'test') {
  running.value = true
  const edition = topic.config?.language?.options.edition
  result.value = await kind.value!.run(code.value, { mode, edition: typeof edition === 'string' ? edition : undefined })
  running.value = false
  wait.value = retryIn()
  clearInterval(timer)
  if (wait.value) timer = setInterval(() => ((wait.value = retryIn()) || clearInterval(timer)), 1000)
}
onBeforeUnmount(() => {
  clearInterval(timer)
  removeEventListener('online', setOnline)
  removeEventListener('offline', setOnline)
})

function insert(text: string) {
  const t = editor.value!
  t.setRangeText(text, t.selectionStart, t.selectionEnd, 'end')
  code.value = t.value
}
</script>

<style scoped>
.editor,
.output {
  box-sizing: border-box;
  width: 100%;
  margin: 0;
  padding: var(--s-3);
  border-radius: var(--radius-card);
  font: var(--code-size) / 1.5 var(--font-code);
  tab-size: 4;
}
.editor {
  border: 2px solid var(--c-border);
  background: var(--c-surface);
  color: var(--c-text);
  resize: vertical;
}
.output {
  overflow-x: auto;
  background: var(--c-terminal);
  color: var(--c-terminal-text);
}
.keys {
  display: flex;
  gap: var(--s-1);
  overflow-x: auto;
}
.key {
  flex: none;
  min-width: 44px;
  min-height: 44px;
  border: 2px solid var(--c-border);
  border-radius: var(--radius-card);
  background: var(--c-surface);
  color: var(--c-text);
  font: var(--code-size) var(--font-code);
}
.actions {
  display: flex;
  gap: var(--s-2);
}
.err {
  color: var(--c-wrong);
}
.note {
  margin: 0;
  color: var(--c-text-2);
  font-size: 0.9rem;
}
</style>
