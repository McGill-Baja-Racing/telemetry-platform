<script setup lang="ts">
import { useCars } from "../../composables/useCars.ts";

const { picked, isNarrowed } = useCars();
</script>

<template>
  <button
    v-if="isNarrowed"
    type="button"
    class="ml-3 cursor-pointer text-fg hover:underline"
    @click="picked = 'all'"
  >
    Show all cars
  </button>
</template>
