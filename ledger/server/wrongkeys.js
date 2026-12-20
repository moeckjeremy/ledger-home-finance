// Wrong keys, counted by the address they came from. Someone sending bad keys makes only their own address wait, so
// a phone's real request from elsewhere still goes through; a ceiling for the whole copy stays, well above what one
// address may send. Nothing is kept but times and addresses, in memory.
export function wrongKeys({ each = 10, all = 200, minutes = 15 } = {}) {
  let wrong = [];
  const recent = (now) => { wrong = wrong.filter((w) => w.t > now - minutes * 60000); return wrong; };
  return {
    /** Whether this address must wait. */
    waits(where, now = Date.now()) { const list = recent(now); return list.length >= all || list.filter((w) => w.a === where).length >= each; },
    note(where, now = Date.now()) { recent(now).push({ t: now, a: where }); },
  };
}
