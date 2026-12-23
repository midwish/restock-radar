import { readFileSync } from "node:fs";

export type Row = Record<string, string>;

function splitLine(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let insideQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const letter = line[i];
    if (letter === '"') {
      if (insideQuotes && line[i + 1] === '"') {
        cell = cell + '"';
        i = i + 1;
      } else {
        insideQuotes = !insideQuotes;
      }
    } else if (letter === "," && !insideQuotes) {
      cells.push(cell);
      cell = "";
    } else {
      cell = cell + letter;
    }
  }
  cells.push(cell);
  return cells;
}

// Reads a CSV file. Cells may contain commas inside quotes, but not line breaks.
export function readCsv(path: string): Row[] {
  const lines = readFileSync(path, "utf8").split(/\r?\n/);
  const names = splitLine(lines[0]);
  const rows: Row[] = [];
  for (let i = 1; i < lines.length; i++) {
    if (lines[i] === "") {
      continue;
    }
    const cells = splitLine(lines[i]);
    const row: Row = {};
    for (let c = 0; c < names.length; c++) {
      row[names[c]] = cells[c] ?? "";
    }
    rows.push(row);
  }
  return rows;
}

export function toCsv(names: string[], rows: (string | number)[][]): string {
  let text = names.join(",") + "\n";
  for (const row of rows) {
    const cells: string[] = [];
    for (const value of row) {
      const cell = String(value);
      if (cell.includes(",") || cell.includes('"')) {
        cells.push('"' + cell.replaceAll('"', '""') + '"');
      } else {
        cells.push(cell);
      }
    }
    text = text + cells.join(",") + "\n";
  }
  return text;
}
