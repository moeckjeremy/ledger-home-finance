// One cell of a spreadsheet file (CSV). Quoted when it holds a quote, comma or line break. Text that a spreadsheet
// program would run as a formula (starting with = + - @, a tab or a return) is written with a leading apostrophe,
// so a shop's name or a note opens as the words it is. A plain number, negative ones included, is left as it is.
export function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
