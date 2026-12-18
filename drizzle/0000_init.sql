CREATE TABLE "project_files" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "project_files_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"project_key" varchar(32) NOT NULL,
	"name" varchar(255) NOT NULL,
	"mimetype" varchar(127) NOT NULL,
	"data_base64" text NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_settings" (
	"project_key" varchar(32) PRIMARY KEY NOT NULL,
	"instructions" text DEFAULT '' NOT NULL,
	"updated_by" varchar(32),
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "project_files_project_key_idx" ON "project_files" USING btree ("project_key");