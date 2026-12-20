/**
 * What was typed into an amount box, as the plain number text Number() reads ("1234.56").
 * Where the language writes a comma as its decimal mark, a dot is read as one too: the keypad shows the device
 * region's mark whatever Ledger's language, and that language never groups thousands with a dot (it uses a space),
 * so "12.50" and "12,50" are both twelve and a half. One key at a time (`keyed`), the first mark counts, with two
 * digits after it at most, which the box shows at once. Anything else (a paste, a drop, autofill, an input the
 * browser doesn't name) is read as it was meant: with both marks the last one is the decimal ("1,500.00" and
 * "1.500,00" are fifteen hundred), and a mark before groups of three is grouping ("1,500,000", "1,234": money has two
 * decimals) when what comes before the first mark could start a grouped number (one to three digits, not 0).
 */
export function readTyped(text: string, point: string, keyed = false) {
  let v: string;
  if (point === ',' && !keyed) {
    const s = text.replace(/[^0-9.,]/g, '');
    const last = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
    const kinds = new Set(s.replace(/[0-9]/g, ''));
    const groups = s.split(/[.,]/);
    if (kinds.size > 1) v = s.slice(0, last).replace(/[.,]/g, '') + '.' + s.slice(last + 1);
    else if (groups.length > 1 && /^[1-9][0-9]{0,2}$/.test(groups[0]) && groups.slice(1).every((g) => g.length === 3)) v = groups.join('');
    else v = s.replace(/,/g, '.');
  } else v = (point === ',' ? text.replace(/,/g, '.') : text).replace(/[^0-9.]/g, '');
  const dot = v.indexOf('.');
  if (dot >= 0) v = v.slice(0, dot + 1) + v.slice(dot + 1).replace(/\./g, '').slice(0, 2);
  return v.replace(/^0+(?=\d)/, '');
}

/** An example amount written in English ("1,500.00", "0.00", "600"), as the chosen language writes it. */
export function showExample(example: string, lang: string) {
  if (!/^[0-9][0-9,]*(\.[0-9]+)?$/.test(example)) return example;
  const cents = (example.split('.')[1] || '').length;
  return Number(example.replace(/,/g, '')).toLocaleString(lang, { minimumFractionDigits: cents, maximumFractionDigits: cents, useGrouping: example.includes(',') || undefined });
}
