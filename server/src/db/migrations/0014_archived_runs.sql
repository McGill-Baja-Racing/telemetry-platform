CREATE TABLE "archived_runs" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "archived_runs_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"sha256" text NOT NULL,
	"archived" boolean NOT NULL,
	CONSTRAINT "archived_runs_sha256_unique" UNIQUE("sha256")
);
--> statement-breakpoint
ALTER TABLE "archived_runs" ADD CONSTRAINT "archived_runs_sha256_recordings_sha256_fk" FOREIGN KEY ("sha256") REFERENCES "public"."recordings"("sha256") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
-- As in 0012: the row's `sha256` names the run on both servers.
CREATE TRIGGER track_archived_runs AFTER INSERT OR UPDATE OR DELETE ON archived_runs
	FOR EACH ROW EXECUTE FUNCTION track_saved_work('archived_runs');
