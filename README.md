# Kho-ja Board

A spatial knowledge workspace built on an infinite canvas. Blocks are persisted
to PostgreSQL and synchronized through TanStack DB collections.

## Stack

- TanStack Start and Router
- TanStack Query and DB
- TanStack Markdown
- React 19 and Tailwind CSS
- Drizzle ORM and PostgreSQL

## Local development

Requirements: Node.js 24+, npm 11+, and PostgreSQL.

```bash
npm install
```

Create `.env.local`:

```dotenv
DATABASE_URL=postgres://user:password@localhost:5432/kho_ja
```

Apply the schema and start the app:

```bash
npm run db:migrate
npm run dev
```

The board is available at `http://localhost:3000/`.

## AI (Ask panel, M15)

The left-dock **Ask** tab chats with the board through an agent that can read the
board snapshot, create blocks, and connect blocks (mutations require approval).

Providers, in priority order: API keys stored in Postgres (added in the Ask
panel's "API Keys" section) fall back to environment variables:

```dotenv
# Encryption for stored API keys — 32 bytes, base64 encoded:
#   node -e "console.log(crypto.randomBytes(32).toString('base64'))"
# Without it, keys are stored in plaintext (local dev only) and the panel warns.
AI_ENCRYPTION_KEY=

# OpenAI
OPENAI_API_KEY=
# OpenRouter
OPENROUTER_API_KEY=
# Ollama (local; default http://localhost:11434)
# OLLAMA_HOST=
# Custom OpenAI-compatible provider (shows a "custom" option when set)
AI_CUSTOM_BASE_URL=
AI_CUSTOM_NAME=
AI_CUSTOM_API_KEY=
AI_CUSTOM_MODEL=
```

## Verification

```bash
npx tsc --noEmit
npm run lint
npm run build
```

See [docs/README.md](docs/README.md) for the product documentation and
[docs/START_PLAN.md](docs/START_PLAN.md) for the milestone plan.

## Uploaded files

Run one application process with a private persistent directory. The default is
`~/.kho-ja/files`. Set `BOARD_FILE_DIR` to an absolute directory outside the
web root to override it. Use a separate directory per database. Back up and
restore the directory together with Postgres. Board JSON contains references
only. Importing JSON into another board does not transfer bytes.

Owners and editors can upload files up to 25 MiB. Each board can store 1 GiB
or 2,000 distinct files, whichever comes first. Duplicate bytes share storage
within a board. Board members can download originals from the inspector.
PNG, JPEG, GIF, WebP and PDF previews use server-detected signatures. PDF
rendering depends on browser support. Other formats, including Office files,
are download-only. Older metadata-only blocks need a new upload to add bytes.

To inspect orphaned files run `node --env-file=.env.local scripts/clean-files.mjs`.
For deletion stop writers, verify the storage root and matching database,
back up both, then repeat with `--apply`. Only unreferenced files last written
or uploaded more than seven days ago are eligible. A long-lived file can be
eligible immediately after its last block is deleted. Unplacing keeps the
reference. Unreferenced bytes count toward quota until cleanup.

## Live boards on one server

Board tabs on the same application process receive server-sent events at
`/api/events`. Disable proxy buffering for this endpoint. After a change
commits, other tabs refresh the affected collections through the existing
board permission checks. Reconnecting refreshes all six collections.
An accessible status message stays visible through retries and catch-up.
Role changes reload the board. Revoked members return to the board list.
Simultaneous edits to the same field use the last committed value.
Undo is local and can overwrite another person's later change.

Cursor positions, up to 20 selected blocks and up to 20 drag outlines are
transient. While peers are connected, the browser sends changed presence
at most ten times per second. No pointer coordinates are written to Postgres.
Membership changes close affected streams. The server also checks sessions
and roles every 15 seconds.

This mode requires neither logical replication nor ElectricSQL. It does not
notify other application processes or observe out-of-band database writes.
Keep one process until a shared event transport is deployed.
