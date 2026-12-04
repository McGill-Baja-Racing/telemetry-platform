CREATE TABLE "export_formats" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "export_formats_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"name" text NOT NULL,
	"team" text NOT NULL,
	"columns" jsonb NOT NULL,
	"rows" jsonb NOT NULL
);
