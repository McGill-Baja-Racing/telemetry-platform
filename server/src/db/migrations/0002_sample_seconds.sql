CREATE TABLE "sample_seconds" (
	"time" timestamp with time zone NOT NULL,
	"recording_id" integer NOT NULL,
	"can_id" smallint NOT NULL,
	"min" double precision NOT NULL,
	"max" double precision NOT NULL,
	"min_first" boolean NOT NULL
);
--> statement-breakpoint
CREATE INDEX "sample_seconds_recording_id_can_id_time_index" ON "sample_seconds" USING btree ("recording_id","can_id","time");