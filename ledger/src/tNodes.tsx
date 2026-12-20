// A translated sentence whose blanks hold page elements (a bold figure, a link) rather than text: t() returns the
// sentence with its {blanks} kept when given no values, and this puts each element in its place, so the sentence is
// translated whole and its word order is the language's own.
import { Fragment, type ReactNode } from 'react';

export function tn(sentence: string, nodes: Record<string, ReactNode>): ReactNode[] {
  return sentence.split(/(\{\w+\})/).filter((p) => p !== '').map((p, i) => {
    const m = /^\{(\w+)\}$/.exec(p);
    return <Fragment key={i}>{m && m[1] in nodes ? nodes[m[1]] : p}</Fragment>;
  });
}
