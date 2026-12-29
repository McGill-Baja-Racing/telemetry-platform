<script setup lang="ts">
import { Check, Link } from "@lucide/vue";
import { useClipboard } from "@vueuse/core";
import UiButton from "./UiButton.vue";

const { copy, copied } = useClipboard({ legacy: true, copiedDuring: 2000 });
const copyLink = () => copy(location.href);
</script>

<template>
  <UiButton @click="copyLink">
    <component :is="copied ? Check : Link" />
    <!-- Both labels in one place: the button keeps its width. -->
    <span class="grid max-sm:sr-only">
      <span class="col-start-1 row-start-1" :class="{ invisible: copied }">Copy link</span>
      <span class="col-start-1 row-start-1" :class="{ invisible: !copied }">Copied</span>
    </span>
  </UiButton>
</template>
