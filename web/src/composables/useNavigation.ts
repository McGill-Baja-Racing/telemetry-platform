import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useCar } from "../components/shell/car.ts";
import { mainNav, type NavItem, teamNav } from "../navigation.ts";

/** The navigation entries that have something to show, and whether an entry is the current page. */
export function useNavigation() {
  const router = useRouter();
  const route = useRoute();
  const { car } = useCar();

  const exists = (item: NavItem) => {
    // Null once the server has answered that it follows no car, such as the online one.
    if (item.to === "/live" && car.value === null) return false;
    const record = router.resolve(item.to).matched.at(-1);
    return record !== undefined && !record.redirect;
  };

  return {
    main: computed(() => mainNav.filter(exists)),
    teams: computed(() => teamNav.filter(exists)),
    phone: computed(() => mainNav.filter((item) => item.phone && exists(item))),
    isActive: (item: NavItem) =>
      route.path === item.to || (item.to !== "/" && route.path.startsWith(`${item.to}/`)),
  };
}
