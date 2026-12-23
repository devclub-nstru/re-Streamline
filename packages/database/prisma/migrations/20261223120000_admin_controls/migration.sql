-- Platform feature switches and limits
ALTER TABLE "platform_settings" ADD COLUMN "streaming_enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "meetings_enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "replays_enabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN "require_verified_email_to_live" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN "max_live_meetings_per_host" INTEGER NOT NULL DEFAULT 3;

-- Replay takedowns by staff
ALTER TABLE "recordings" ADD COLUMN "taken_down_at" TIMESTAMP(3),
ADD COLUMN "takedown_category" TEXT,
ADD COLUMN "takedown_reason" TEXT,
ADD COLUMN "taken_down_by_id" TEXT;

-- Internal staff notes about accounts
CREATE TABLE "admin_notes" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "author_id" TEXT,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_notes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "admin_notes_user_id_created_at_idx" ON "admin_notes"("user_id", "created_at");

ALTER TABLE "admin_notes" ADD CONSTRAINT "admin_notes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "admin_notes" ADD CONSTRAINT "admin_notes_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
