import {
  CarFront,
  Cog,
  Cpu,
  Disc3,
  MessageSquare,
  MoveVertical,
  Radio,
  Route,
  Rows3,
  Wrench,
} from "@lucide/vue";
import type { Component } from "vue";

/** `phone` puts the entry in the phone's tab bar too. */
export type NavItem = {
  label: string;
  to: string;
  icon: Component;
  color?: string;
  phone?: boolean;
  /** Pages reached from this one, on which it stays selected. */
  also?: string[];
};

/** An entry shows up once its page exists in src/pages. */
export const mainNav: NavItem[] = [
  { label: "Live", to: "/live", icon: Radio, phone: true },
  { label: "Runs", to: "/runs", icon: Rows3, phone: true, also: ["/compare", "/export"] },
  { label: "Notes", to: "/notes", icon: MessageSquare, phone: true },
  { label: "Car", to: "/car", icon: CarFront, phone: true },
];

export const teamNav: NavItem[] = [
  { label: "Suspension", to: "/teams/suspension", icon: MoveVertical, color: "suspension" },
  { label: "Powertrain", to: "/teams/powertrain", icon: Cog, color: "powertrain" },
  { label: "Brakes", to: "/teams/brakes", icon: Disc3, color: "brakes" },
  { label: "Drivers", to: "/teams/drivers", icon: Route, color: "drivers" },
  { label: "Electronics", to: "/teams/electronics", icon: Cpu, color: "electronics" },
  { label: "Chassis", to: "/teams/chassis", icon: Wrench, color: "chassis" },
];

/** The team named `label`, such as "Powertrain". */
export function teamNamed(label: string | undefined) {
  return teamNav.find((each) => each.label === label);
}

export const teamOptions = teamNav.map(({ label }) => ({ label, value: label }));
