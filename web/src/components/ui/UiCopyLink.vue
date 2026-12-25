<script setup lang="ts">
import { Check, Link } from "@lucide/vue";
import { useClipboard } from "@vueuse/core";
import UiButton from "./UiButton.vue";

/** Copies the page's address, which shows what is shown here. */
const { copy, copied } = useClipboard({ legacy: true, copiedDuring: 2000 });
const copyLink = () => copy(location.href);
</script>

<template>
  <UiButton @click="copyLink">
    <component :is="copied ? Check : Link" /><span class="max-sm:sr-only">{{ copied ? "Copied" : "Copy link" }}</span>
  </UiButton>
</template>
