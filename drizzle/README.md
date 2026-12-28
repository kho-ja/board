# Database migrations

Run `npm run db:migrate` for fresh installs and upgrades. The command uses
`DATABASE_URL` from the environment, .env.local or .env. Back up an existing
database first and pause writes during the upgrade. Never run the historical
0001 and 0002 standalone SQL files after the journaled baseline.

The baseline creates missing tables and adopts the existing multi-board schema.
For pre-auth databases it moves unassigned content to one unclaimed board.
Register the intended owner first, before opening public access. If users
already exist, explicitly assign orphaned content to its intended board before
retrying. If legacy API keys lack an owner, migration stops without deleting
them. Back them up securely and remove them from the legacy table only after
confirming they can be re-entered through the appropriate accounts.

For schema changes edit src/db/schema.ts, run `npm run db:generate -- --name change_name`,
review the SQL and add any required backfill before deployment. Commit the SQL,
snapshot and meta/_journal.json together. Apply with `npm run db:migrate`.
Do not edit applied migrations or use db:push on journaled databases.
