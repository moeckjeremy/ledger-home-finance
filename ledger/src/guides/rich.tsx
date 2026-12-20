// A translated sentence that carries its own emphasis. The guide's paragraphs bold a few words mid-sentence, and
// word order differs between languages, so the bold words travel inside the sentence as <b>…</b> (or <i>, <em>,
// <strong>) rather than as separate pieces glued around an element. {name} blanks left unfilled by t() are filled
// here with page elements (a link, a button), so a sentence holding a control is still translated whole.
import { Fragment, type ReactNode } from 'react';

const TAG = /<(b|i|em|strong)>([\s\S]*?)<\/\1>|\{(\w+)\}/g;

/** The sentence as page elements: its tags drawn as tags, its {blanks} filled from `parts`. */
export function rich(s: string, parts: Record<string, ReactNode> = {}): ReactNode {
  const out: ReactNode[] = [];
  let last = 0, k = 0;
  for (const m of s.matchAll(TAG)) {
    if (m.index! > last) out.push(s.slice(last, m.index));
    if (m[1]) {
      const Tag = m[1] as 'b' | 'i' | 'em' | 'strong';
      out.push(<Tag key={k++}>{rich(m[2], parts)}</Tag>);
    } else out.push(<Fragment key={k++}>{m[3] in parts ? parts[m[3]] : m[0]}</Fragment>);
    last = m.index! + m[0].length;
  }
  if (last < s.length) out.push(s.slice(last));
  return out.length === 1 && typeof out[0] === 'string' ? out[0] : out;
}
