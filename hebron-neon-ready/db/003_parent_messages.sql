-- Release 2: parent messages (tap-to-send WhatsApp now; automatic sending can use the same queue later).
-- Additive only: adds columns to the existing parent_message_queue table and one announcements table.
BEGIN;
ALTER TABLE parent_message_queue ADD COLUMN IF NOT EXISTS school_id uuid REFERENCES schools(id);
ALTER TABLE parent_message_queue ADD COLUMN IF NOT EXISTS class_id uuid REFERENCES classes(id);
ALTER TABLE parent_message_queue ADD COLUMN IF NOT EXISTS on_date date;
ALTER TABLE parent_message_queue ADD COLUMN IF NOT EXISTS guardian_name text;
ALTER TABLE parent_message_queue ADD COLUMN IF NOT EXISTS channel text NOT NULL DEFAULT 'manual_whatsapp';
ALTER TABLE parent_message_queue ADD COLUMN IF NOT EXISTS dedupe_key text;
ALTER TABLE parent_message_queue ADD COLUMN IF NOT EXISTS announcement_id uuid;
ALTER TABLE parent_message_queue ADD COLUMN IF NOT EXISTS sent_at timestamptz;
ALTER TABLE parent_message_queue ADD COLUMN IF NOT EXISTS sent_by uuid REFERENCES staff_users(id);
CREATE UNIQUE INDEX IF NOT EXISTS uniq_parent_message_dedupe ON parent_message_queue(dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_parent_message_school_status ON parent_message_queue(school_id,status,created_at DESC);
CREATE TABLE IF NOT EXISTS announcements (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), school_id uuid NOT NULL REFERENCES schools(id),
 title text NOT NULL, body text NOT NULL, event_date date, class_ids uuid[] NOT NULL DEFAULT '{}',
 created_by uuid NOT NULL REFERENCES staff_users(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_observations_date ON student_observations(on_date,student_id);
COMMIT;
