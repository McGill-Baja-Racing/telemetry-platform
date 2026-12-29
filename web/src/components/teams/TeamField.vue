<script setup lang="ts">
import { teamOptions } from "../../navigation.ts";
import UiFormRow from "../ui/UiFormRow.vue";
import UiSelect from "../ui/UiSelect.vue";

const team = defineModel<string>({ required: true });
</script>

<template>
  <UiFormRow label="Team"><UiSelect v-model="team" :options="teamOptions" /></UiFormRow>
</template>
