# server/data-version

The number in `data-version` is the shape of the data a Ledger keeps. Devices sharing one Ledger through
iCloud or a shared folder compare it, not the app's version: a device takes a copy saved by a newer app as
long as its data version is not higher than its own. So an ordinary update on one device never stops the
others syncing (the owner, 2026-12-05).

Raise it (by one) only when an older Ledger could not safely open a newer one's database, for example:
- a new NOT NULL column with no default, which older code's INSERTs leave out;
- a column or table renamed or dropped, or one whose values change meaning;
- anything older start-up code would undo or trip over.

Do not raise it for a new table, a new nullable or defaulted column, or new settings: older code ignores
those, and they survive in the whole-file copy. When it is raised, every device sharing a Ledger must update
before it can sync again, and each says so ("Update Ledger on this iPhone to keep sharing").

Raising it is rare and deliberate. It needs the Sunday routine (every device sharing a Ledger updates before any
of them runs the new build) and a line in the changelog saying which change raised it and why.

Alongside it, each Ledger records in its own settings (`shaped_by`) the newest release whose start-up has run on
that data. Copies carry it as `shape`; a device takes a copy in while running only when that shape is at least its
own release, otherwise it waits for its next start so its own start-up runs on the data first.
