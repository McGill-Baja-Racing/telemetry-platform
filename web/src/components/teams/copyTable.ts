import { cellOf } from "../ui/table.ts";

export type SheetColumn<Row> = {
  label: string;
  value: (row: Row) => unknown;
  digits?: number;
};

type TableColumn<Row> = {
  key: string;
  label: string;
  digits?: number;
  value?: (row: Row) => unknown;
  text?: (row: Row) => string;
  parts?: SheetColumn<Row>[];
};

/** A time such as "1:38.234" or "124:32", which a spreadsheet must be given with its hours. */
const CLOCK = /^(\d+)(:\d\d(\.\d+)?)$/;
const DECIMAL_NUMBER = /^\d+\.\d+$/;

function cellText(value: unknown, digits: number | undefined, decimal: string) {
  if (typeof value === "number") {
    const options = { useGrouping: false, maximumFractionDigits: digits };
    const number =
      digits === undefined
        ? String(value)
        : value.toLocaleString("en-US", { ...options, minimumFractionDigits: digits });
    return number.replace(".", decimal);
  }
  // A dash is no value, dots one still being worked out: both paste as an empty cell.
  if (typeof value !== "string" || value === "–" || value === "…") return "";
  const [, minutes, seconds] = CLOCK.exec(value) ?? [];
  if (minutes) {
    const hours = Math.floor(Number(minutes) / 60);
    const rest = String(Number(minutes) % 60).padStart(2, "0");
    return `${hours}:${rest}${seconds}`.replace(".", decimal);
  }
  if (DECIMAL_NUMBER.test(value)) return value.replace(".", decimal);
  // What someone typed must not break the columns, nor run as a formula.
  return value.replace(/[\t\r\n]+/g, " ").replace(/^[=+@-]+/, "");
}

const escaped = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/**
 * A table as a spreadsheet pastes it: tab-separated text, and the same as HTML. A column gives its
 * `parts`, or else its value, the text it shows or `row[key]`, in that order.
 */
export function tableCopy<Row extends object>(
  columns: TableColumn<Row>[],
  rows: Row[],
  decimal: "." | ",",
) {
  const sheet = columns.flatMap(
    ({ key, label, digits, value, text, parts }): SheetColumn<Row>[] =>
      parts ?? [
        value
          ? { label, value, digits: digits ?? 0 }
          : { label, value: (row) => text?.(row) ?? cellOf(row, key) },
      ],
  );
  const lines = [
    sheet.map((column) => column.label),
    ...rows.map((row) =>
      sheet.map((column) => cellText(column.value(row), column.digits, decimal)),
    ),
  ];
  const html = lines.map((line, i) => {
    const tag = i === 0 ? "th" : "td";
    return `<tr>${line.map((cell) => `<${tag}>${escaped(cell)}</${tag}>`).join("")}</tr>`;
  });
  return {
    "text/plain": lines.map((line) => line.join("\t")).join("\n"),
    "text/html": `<meta charset="utf-8"><table>${html.join("")}</table>`,
  };
}

/**
 * Puts each format on the clipboard, and says whether it could. Through the copy event rather than
 * `navigator.clipboard`, which a page served over http by another computer does not have.
 */
export function copyFormats(formats: Record<string, string>) {
  const write = (event: ClipboardEvent) => {
    for (const [type, data] of Object.entries(formats)) event.clipboardData?.setData(type, data);
    event.preventDefault();
  };
  document.addEventListener("copy", write);
  // Some browsers copy only when something is selected.
  getSelection()?.selectAllChildren(document.body);
  const copied = document.execCommand("copy");
  getSelection()?.removeAllRanges();
  document.removeEventListener("copy", write);
  return copied;
}
