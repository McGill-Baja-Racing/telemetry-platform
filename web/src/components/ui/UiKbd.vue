<script setup lang="ts">
/** A keyboard shortcut, such as "⌘K". `inverse` is for coloured buttons. */
const { inverse = false } = defineProps<{ inverse?: boolean }>();
</script>

<template>
  <kbd
    class="inline-flex flex-none items-center rounded-sm px-1.25 py-0.75 font-sans text-2xs leading-none font-medium"
    :class="inverse ? 'inset-ring inset-ring-current/60' : 'text-faint inset-ring inset-ring-line-strong'"
  >
    <slot />
  </kbd>
</template>
