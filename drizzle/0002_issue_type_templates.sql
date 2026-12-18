CREATE TABLE "issue_type_templates" (
	"project_key" varchar(32) NOT NULL,
	"issue_type" varchar(64) NOT NULL,
	"template" text NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "issue_type_templates_project_key_issue_type_pk" PRIMARY KEY("project_key","issue_type")
);
