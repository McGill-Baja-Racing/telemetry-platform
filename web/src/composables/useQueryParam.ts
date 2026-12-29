import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";

export function useQueryParam(name: string, none = "") {
  const route = useRoute();
  const router = useRouter();
  return computed({
    get: () => String(route.query[name] ?? none),
    set: (value) =>
      router.replace({ query: { ...route.query, [name]: value === none ? undefined : value } }),
  });
}
