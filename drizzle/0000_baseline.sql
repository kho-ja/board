CREATE TABLE IF NOT EXISTS "api_keys" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"provider" text NOT NULL,
	"encrypted_key" text NOT NULL,
	"base_url" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "blocks" (
	"id" text PRIMARY KEY NOT NULL,
	"board_id" text NOT NULL,
	"kind" text NOT NULL,
	"data" jsonb NOT NULL,
	"schema_version" text DEFAULT '1' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "blocks_id_board_unique" UNIQUE("id","board_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "board_members" (
	"board_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" text DEFAULT 'editor' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "boards" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"owner_id" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "links" (
	"id" text PRIMARY KEY NOT NULL,
	"board_id" text NOT NULL,
	"block_a_id" text NOT NULL,
	"block_b_id" text NOT NULL,
	"type" text DEFAULT 'related-to' NOT NULL,
	"label" text,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "memberships" (
	"id" text PRIMARY KEY NOT NULL,
	"board_id" text NOT NULL,
	"group_id" text NOT NULL,
	"member_id" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "placements" (
	"block_id" text PRIMARY KEY NOT NULL,
	"board_id" text NOT NULL,
	"position_x" real DEFAULT 0 NOT NULL,
	"position_y" real DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "types" (
	"id" text PRIMARY KEY NOT NULL,
	"board_id" text NOT NULL,
	"name" text NOT NULL,
	"fields" jsonb NOT NULL,
	"default_view" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "users" (
	"id" text PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text,
	"password_hash" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "views" (
	"id" text PRIMARY KEY NOT NULL,
	"board_id" text NOT NULL,
	"name" text NOT NULL,
	"target_kind" text NOT NULL,
	"options" jsonb NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- Adopt pre-journal installations in the same transaction as fresh installs.
-- Do not silently discard or assign secrets that predate user accounts.
ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS user_id text;
ALTER TABLE api_keys DROP CONSTRAINT IF EXISTS api_keys_provider_unique;
DO $$
DECLARE
  tbl text;
  has_legacy boolean;
BEGIN
  IF EXISTS (SELECT 1 FROM api_keys WHERE user_id IS NULL) THEN
    RAISE EXCEPTION 'Unowned API keys. See drizzle/README.md before retrying.';
  END IF;
  FOREACH tbl IN ARRAY ARRAY['blocks','placements','memberships','links','types','views'] LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN IF NOT EXISTS board_id text', tbl);
    EXECUTE format('SELECT EXISTS (SELECT FROM %I WHERE board_id IS NULL)', tbl) INTO has_legacy;
    IF has_legacy THEN
      IF EXISTS (SELECT FROM users) THEN
        RAISE EXCEPTION 'Cannot automatically assign unowned rows when users already exist';
      END IF;
      INSERT INTO boards (id, name) VALUES ('legacy', 'My board') ON CONFLICT (id) DO NOTHING;
      EXECUTE format('UPDATE %I SET board_id = %L WHERE board_id IS NULL', tbl, 'legacy');
    END IF;
    EXECUTE format('ALTER TABLE %I ALTER COLUMN board_id SET NOT NULL', tbl);
  END LOOP;
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'blocks'::regclass
                 AND conname = 'blocks_id_board_unique') THEN
    ALTER TABLE blocks ADD CONSTRAINT blocks_id_board_unique UNIQUE (id, board_id);
  END IF;
END $$;
ALTER TABLE api_keys ALTER COLUMN user_id SET NOT NULL;
ALTER TABLE links ADD COLUMN IF NOT EXISTS type text NOT NULL DEFAULT 'related-to';
ALTER TABLE links ADD COLUMN IF NOT EXISTS label text;
ALTER TABLE placements DROP CONSTRAINT IF EXISTS placements_block_id_blocks_id_fk;
ALTER TABLE memberships DROP CONSTRAINT IF EXISTS memberships_group_id_blocks_id_fk;
ALTER TABLE memberships DROP CONSTRAINT IF EXISTS memberships_member_id_blocks_id_fk;
ALTER TABLE links DROP CONSTRAINT IF EXISTS links_block_a_id_blocks_id_fk;
ALTER TABLE links DROP CONSTRAINT IF EXISTS links_block_b_id_blocks_id_fk;
--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'api_keys'::regclass AND conname = 'api_keys_user_id_users_id_fk') THEN
    ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'blocks'::regclass AND conname = 'blocks_board_id_boards_id_fk') THEN
    ALTER TABLE "blocks" ADD CONSTRAINT "blocks_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'board_members'::regclass AND conname = 'board_members_board_id_boards_id_fk') THEN
    ALTER TABLE "board_members" ADD CONSTRAINT "board_members_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'board_members'::regclass AND conname = 'board_members_user_id_users_id_fk') THEN
    ALTER TABLE "board_members" ADD CONSTRAINT "board_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'boards'::regclass AND conname = 'boards_owner_id_users_id_fk') THEN
    ALTER TABLE "boards" ADD CONSTRAINT "boards_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'links'::regclass AND conname = 'links_block_a_board_fk') THEN
    ALTER TABLE "links" ADD CONSTRAINT "links_block_a_board_fk" FOREIGN KEY ("block_a_id","board_id") REFERENCES "public"."blocks"("id","board_id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'links'::regclass AND conname = 'links_block_b_board_fk') THEN
    ALTER TABLE "links" ADD CONSTRAINT "links_block_b_board_fk" FOREIGN KEY ("block_b_id","board_id") REFERENCES "public"."blocks"("id","board_id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'memberships'::regclass AND conname = 'memberships_group_board_fk') THEN
    ALTER TABLE "memberships" ADD CONSTRAINT "memberships_group_board_fk" FOREIGN KEY ("group_id","board_id") REFERENCES "public"."blocks"("id","board_id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'memberships'::regclass AND conname = 'memberships_member_board_fk') THEN
    ALTER TABLE "memberships" ADD CONSTRAINT "memberships_member_board_fk" FOREIGN KEY ("member_id","board_id") REFERENCES "public"."blocks"("id","board_id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'placements'::regclass AND conname = 'placements_block_board_fk') THEN
    ALTER TABLE "placements" ADD CONSTRAINT "placements_block_board_fk" FOREIGN KEY ("block_id","board_id") REFERENCES "public"."blocks"("id","board_id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'sessions'::regclass AND conname = 'sessions_user_id_users_id_fk') THEN
    ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'types'::regclass AND conname = 'types_board_id_boards_id_fk') THEN
    ALTER TABLE "types" ADD CONSTRAINT "types_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_constraint WHERE conrelid = 'views'::regclass AND conname = 'views_board_id_boards_id_fk') THEN
    ALTER TABLE "views" ADD CONSTRAINT "views_board_id_boards_id_fk" FOREIGN KEY ("board_id") REFERENCES "public"."boards"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "api_keys_user_provider_idx" ON "api_keys" USING btree ("user_id","provider");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "blocks_board_idx" ON "blocks" USING btree ("board_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "board_members_unique_idx" ON "board_members" USING btree ("board_id","user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "board_members_user_idx" ON "board_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "boards_owner_idx" ON "boards" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "links_board_idx" ON "links" USING btree ("board_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "memberships_unique_pair" ON "memberships" USING btree ("group_id","member_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "memberships_board_idx" ON "memberships" USING btree ("board_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "placements_board_idx" ON "placements" USING btree ("board_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "sessions_expires_at_idx" ON "sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "types_board_idx" ON "types" USING btree ("board_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "users_email_idx" ON "users" USING btree ("email");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "views_board_idx" ON "views" USING btree ("board_id");