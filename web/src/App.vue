<script setup lang="ts">
import { signedOut } from "./api.ts";
import { useFormulas } from "./components/formulas/formulas.ts";
import { useSharedViews } from "./components/run/sharedViews.ts";
import AppSidebar from "./components/shell/AppSidebar.vue";
import CarBar from "./components/shell/CarBar.vue";
import { useCar } from "./components/shell/car.ts";
import PhoneTabBar from "./components/shell/PhoneTabBar.vue";
import PhoneTopBar from "./components/shell/PhoneTopBar.vue";
import SignIn from "./components/shell/SignIn.vue";

const { hasCar } = useCar();

/** Calculated signals are named by their formula on every page. */
useFormulas();
/** Signals and boards have the names people gave them, too. */
useSharedViews();
</script>

<template>
  <SignIn v-if="signedOut" />
  <div v-else class="flex h-dvh flex-col bg-screen lg:bg-chrome">
    <div class="flex min-h-0 flex-1">
      <AppSidebar class="max-lg:hidden" />
      <div class="flex min-w-0 flex-1 flex-col lg:pt-2 lg:pr-2">
        <PhoneTopBar class="lg:hidden" />
        <main class="min-h-0 flex-1 overflow-y-auto scrollbar-gutter-stable lg:rounded-2xl lg:bg-screen lg:shadow-screen">
          <RouterView />
        </main>
      </div>
    </div>
    <CarBar v-if="hasCar" />
    <PhoneTabBar class="lg:hidden" />
  </div>
</template>
