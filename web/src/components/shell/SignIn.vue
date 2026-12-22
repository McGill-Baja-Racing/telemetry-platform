<script setup lang="ts">
import { useMutation } from "@tanstack/vue-query";
import { ref } from "vue";
import { useFailure } from "../../api.ts";
import { signIn } from "../../composables/useSession.ts";
import UiButton from "../ui/UiButton.vue";
import UiFormRow from "../ui/UiFormRow.vue";
import UiTextField from "../ui/UiTextField.vue";
import AppWordmark from "./AppWordmark.vue";

/** In place of the whole app until the club's password is given. */
const password = ref("");
const { mutate, isPending, error } = useMutation({ mutationFn: signIn });
const failure = useFailure(error);
</script>

<template>
  <main class="grid h-dvh place-items-center overflow-y-auto bg-screen px-4.5 py-8">
    <form class="grid w-full max-w-80 grid-cols-1 gap-1.5" @submit.prevent="mutate(password)">
      <h1 class="pb-4.5"><AppWordmark /></h1>
      <UiFormRow label="Password"><UiTextField v-model="password" type="password" /></UiFormRow>
      <p role="alert" class="min-h-4.5 text-sm text-crit">{{ failure }}</p>
      <UiButton variant="primary" type="submit" class="justify-center" :disabled="!password || isPending">
        Sign in
      </UiButton>
    </form>
  </main>
</template>
