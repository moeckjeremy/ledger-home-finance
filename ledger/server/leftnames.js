// The names of the files that hold notes set aside with a Ledger that is no longer here (server/localmark.js), exactly
// as Ledger makes them, so reading them, erasing them and the app's check for them all agree on what is one, and a file
// beside them with a similar name is never taken for one.
//   unsent.leftover-<stamp>.jsonl            the list of changes, set aside
//   unsent.leftover-<stamp>.replaying.json   a replay under way, set aside with it
//   unsent.leftover-<stamp>-n.rows.json      rows made from the first, waiting for room on the list
//   unsent.leftover-<stamp>-b.rows.json      rows made from the second
// The stamp is chosen once per set-aside and kept in unsent.elsewhere.stamp until both files have moved.
export const LEFT = /^unsent\.leftover-(\d+)(?:\.(jsonl|replaying\.json)|-([nb])\.rows\.json)$/;
// A rows file is written whole through a copy beside it, which an app ended part-way can leave.
export const LEFT_TMP = /^unsent\.leftover-\d+-[nb]\.rows\.json\.tmp$/;
