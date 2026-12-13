// The basic AI features (the dashboard recap, category suggestions and the plain CFO) can run on an AI other than
// Claude: the one set up in Home Assistant (server/haai.js) or a service the household chose with its own key
// (server/otherai.js). The features ask through here and don't need to know which. Only one is ever chosen: the
// `ai_via` setting is 'ha' or 'other'.
import { viaHa, haAsk, haIsClaude } from './haai.js';
import { viaOther, otherAsk, otherName, otherIsClaude, otherTo } from './otherai.js';

/** Whether the basic features go to an AI other than Ledger's own Anthropic route. */
export const viaPlain = () => viaOther() || viaHa();
/** 'other', 'ha' or '' (Claude through an Anthropic key, or no AI). */
export const plainVia = () => (viaOther() ? 'other' : viaHa() ? 'ha' : '');
/** Whether the AI answering is Claude: decides "Claude Financial Officer" or "Chief Financial Officer". */
export const isClaude = () => (viaOther() ? otherIsClaude() : !viaHa() || haIsClaude());
/** What to call the AI on screen. */
export const aiName = () => (isClaude() ? 'Claude' : viaOther() ? otherName() : 'your AI');

/** Who receives what the basic features send, in words for the page. */
export const sentToWords = () => (viaOther() ? otherTo() : viaHa() ? 'the AI set up in your Home Assistant' : 'Anthropic');

/** Instructions in, text out, through whichever is chosen. */
export const plainAsk = (task, instructions, feature, sent = '') => (viaOther() ? otherAsk : haAsk)(task, instructions, feature, sent);

/** The same, for an answer wanted as JSON. Models wrap JSON in words and code fences, so the first whole value is dug out. */
export async function plainAskJson(task, instructions, feature, sent = '') {
  const text = await plainAsk(task, `${instructions}\n\nAnswer with JSON only: no words before or after it, and no code fence.`, feature, sent);
  const start = text.search(/[[{]/);
  if (start >= 0) {
    const open = text[start], close = open === '[' ? ']' : '}';
    for (let end = text.lastIndexOf(close); end > start; end = text.lastIndexOf(close, end - 1)) {
      try { return JSON.parse(text.slice(start, end + 1)); } catch { /* try a shorter piece */ }
    }
  }
  throw new Error(viaOther() ? "The AI didn't answer in the form Ledger asked for. Try again, or choose a different model in Settings." : "Home Assistant's AI didn't answer in the form Ledger asked for. Try again, or use a different model there.");
}
