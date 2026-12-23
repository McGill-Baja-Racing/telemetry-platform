import { expect, test } from "vitest";
import { csvFields } from "./formats.ts";

test("splits a CSV line, quoted fields included", () => {
  expect(csvFields('a,"b""c","d,e",,3')).toEqual(["a", 'b"c', "d,e", "", "3"]);
  expect(csvFields("")).toEqual([""]);
});

test("with a decimal comma, semicolons part the fields", () => {
  expect(csvFields('0,5;"a;b";Heading, unit', ",")).toEqual(["0,5", "a;b", "Heading, unit"]);
});
