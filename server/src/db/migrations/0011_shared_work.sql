CREATE TABLE "marks" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "marks_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"log" text NOT NULL,
	"car_ms" integer NOT NULL,
	"text" text NOT NULL,
	"team" text NOT NULL,
	"author" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"note_id" integer
);
--> statement-breakpoint
CREATE TABLE "saved_work" (
	"kind" text NOT NULL,
	"uid" text NOT NULL,
	"row_id" integer,
	"version" bigint NOT NULL,
	"settled" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "saved_work_kind_uid_pk" PRIMARY KEY("kind","uid")
);
--> statement-breakpoint
CREATE TABLE "skipped_laps" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "skipped_laps_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"recording_id" integer NOT NULL,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "track_lines" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "track_lines_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"lines" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "marks" ADD CONSTRAINT "marks_note_id_notes_id_fk" FOREIGN KEY ("note_id") REFERENCES "public"."notes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skipped_laps" ADD CONSTRAINT "skipped_laps_recording_id_recordings_id_fk" FOREIGN KEY ("recording_id") REFERENCES "public"."recordings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "skipped_laps_recording_id_index" ON "skipped_laps" USING btree ("recording_id");
--> statement-breakpoint

-- Notes what changed in `saved_work`, under the kind given to the trigger. A run is known by its
-- content; anything else gets a uid when it is made.
CREATE FUNCTION track_saved_work() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
	changed jsonb := to_jsonb(coalesce(NEW, OLD));
BEGIN
	IF NEW IS NOT DISTINCT FROM OLD THEN
		RETURN NULL;
	END IF;
	INSERT INTO saved_work AS saved (kind, uid, row_id, version) VALUES (
		TG_ARGV[0],
		coalesce(
			changed ->> 'sha256',
			(SELECT uid FROM saved_work WHERE kind = TG_ARGV[0] AND row_id = (changed ->> 'id')::integer),
			gen_random_uuid()::text
		),
		NEW.id,
		extract(epoch FROM clock_timestamp()) * 1000
	)
	ON CONFLICT (kind, uid) DO UPDATE
	SET row_id = excluded.row_id, version = greatest(excluded.version, saved.version + 1);
	RETURN NULL;
END
$$;
--> statement-breakpoint
CREATE TRIGGER track_formulas AFTER INSERT OR UPDATE OR DELETE ON formulas
	FOR EACH ROW EXECUTE FUNCTION track_saved_work('formulas');
--> statement-breakpoint
CREATE TRIGGER track_export_formats AFTER INSERT OR UPDATE OR DELETE ON export_formats
	FOR EACH ROW EXECUTE FUNCTION track_saved_work('export_formats');
--> statement-breakpoint
CREATE TRIGGER track_notes AFTER INSERT OR UPDATE OR DELETE ON notes
	FOR EACH ROW EXECUTE FUNCTION track_saved_work('notes');
--> statement-breakpoint
CREATE TRIGGER track_run_names AFTER UPDATE ON recordings
	FOR EACH ROW WHEN (OLD.name IS DISTINCT FROM NEW.name) EXECUTE FUNCTION track_saved_work('run_names');
--> statement-breakpoint
CREATE TRIGGER track_drivers AFTER UPDATE ON recordings
	FOR EACH ROW WHEN (OLD.driver IS DISTINCT FROM NEW.driver) EXECUTE FUNCTION track_saved_work('drivers');
--> statement-breakpoint
CREATE TRIGGER track_track_lines AFTER INSERT OR UPDATE OR DELETE ON track_lines
	FOR EACH ROW EXECUTE FUNCTION track_saved_work('track_lines');
--> statement-breakpoint
CREATE TRIGGER track_skipped_laps AFTER INSERT OR UPDATE OR DELETE ON skipped_laps
	FOR EACH ROW EXECUTE FUNCTION track_saved_work('skipped_laps');
--> statement-breakpoint

-- What exists already reaches the online server in a dump of the laptop's database, so its id names
-- the same thing on both.
INSERT INTO saved_work (kind, uid, row_id, version, settled)
SELECT 'formulas', id, id, 1, 1 FROM formulas
UNION ALL SELECT 'export_formats', id, id, 1, 1 FROM export_formats
UNION ALL SELECT 'notes', id, id, 1, 1 FROM notes;
