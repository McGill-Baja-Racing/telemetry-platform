CREATE TABLE "cars" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "cars_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"number" text NOT NULL,
	"name" text NOT NULL,
	"since" date NOT NULL
);
--> statement-breakpoint
CREATE TABLE "signal_names" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "signal_names_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"key" text NOT NULL,
	"label" text,
	"chart" text,
	"digits" smallint,
	CONSTRAINT "signal_names_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "team_views" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "team_views_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"key" text NOT NULL,
	"signals" jsonb NOT NULL,
	"charts" jsonb NOT NULL,
	CONSTRAINT "team_views_key_unique" UNIQUE("key")
);
--> statement-breakpoint

-- The car of every run so far. The same on both servers, as 0011 does for what existed then.
INSERT INTO cars (number, name, since) VALUES ('57', '2026 car', '2026-01-01');
--> statement-breakpoint
INSERT INTO saved_work (kind, uid, row_id, version, settled) SELECT 'cars', id, id, 1, 1 FROM cars;
--> statement-breakpoint

-- As in 0011, and a row with a `key` is known by it: named on both servers before they meet, a
-- signal is one thing, not two.
CREATE OR REPLACE FUNCTION track_saved_work() RETURNS trigger LANGUAGE plpgsql AS $$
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
			changed ->> 'key',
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
CREATE TRIGGER track_cars AFTER INSERT OR UPDATE OR DELETE ON cars
	FOR EACH ROW EXECUTE FUNCTION track_saved_work('cars');
--> statement-breakpoint
CREATE TRIGGER track_signal_names AFTER INSERT OR UPDATE OR DELETE ON signal_names
	FOR EACH ROW EXECUTE FUNCTION track_saved_work('signal_names');
--> statement-breakpoint
CREATE TRIGGER track_team_views AFTER INSERT OR UPDATE OR DELETE ON team_views
	FOR EACH ROW EXECUTE FUNCTION track_saved_work('team_views');
