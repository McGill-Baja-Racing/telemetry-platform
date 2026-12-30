<script setup lang="ts">
import { Moon, Sun } from "@lucide/vue";
import { useDarkTheme } from "../../composables/useDarkTheme.ts";
import UiIconButton from "../ui/UiIconButton.vue";

const isDark = useDarkTheme();
</script>

<template>
  <UiIconButton
    :label="isDark ? 'Light theme' : 'Dark theme'"
    size="sm"
    class="pointer-fine:bg-hover"
    @click="isDark = !isDark"
  >
    <Sun class="col-start-1 row-start-1 transition duration-200 dark:scale-0 dark:rotate-90" />
    <Moon class="col-start-1 row-start-1 transition duration-200 not-dark:scale-0 not-dark:-rotate-90" />
  </UiIconButton>
</template>
