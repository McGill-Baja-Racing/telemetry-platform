import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";

/**
 * A value kept in the address as `?name=`, or `none` without it, so that coming back to a page, or
 * a link to it, shows the same.
 */
export function useQueryParam(name: string, none = "") {
  const route = useRoute();
  const router = useRouter();
  return computed({
    get: () => String(route.query[name] ?? none),
    set: (value) =>
      router.replace({ query: { ...route.query, [name]: value === none ? undefined : value } }),
  });
}
