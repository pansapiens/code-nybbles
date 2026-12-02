<!-- One line, no whitespace between tags: this renders inside <pre>. -->
<template><template v-for="(t, i) in tokens" :key="i"><span v-if="t.c" :class="`syn-${t.c}`">{{ t.text }}</span><template v-else>{{ t.text }}</template></template></template>

<script setup lang="ts">
import { computed } from 'vue'
import { highlight } from './highlight'
import { useTopicStore } from '@/stores/topic'

const props = defineProps<{ line: string }>()
const topic = useTopicStore()
const tokens = computed(() => highlight(props.line, topic.highlighter))
</script>
