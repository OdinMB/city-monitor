CREATE TABLE "alert_push_days" (
	"day" text PRIMARY KEY NOT NULL,
	"sent" integer DEFAULT 0 NOT NULL,
	"pause_sent" boolean DEFAULT false NOT NULL,
	"last_failure_at" timestamp with time zone,
	"last_failure" text
);
--> statement-breakpoint
CREATE TABLE "alert_push_settings" (
	"kind" text PRIMARY KEY NOT NULL,
	"enabled" boolean NOT NULL,
	"priority" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "alert_push_settings_priority_check" CHECK ("alert_push_settings"."priority" BETWEEN 1 AND 5)
);
--> statement-breakpoint
CREATE TABLE "owner_alerts" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"repeat_key" text NOT NULL,
	"severity" text NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"count" integer DEFAULT 1 NOT NULL,
	"first_occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seen_at" timestamp with time zone,
	"pushed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX "owner_alerts_repeat_key_idx" ON "owner_alerts" USING btree ("repeat_key");--> statement-breakpoint
CREATE INDEX "owner_alerts_last_occurred_idx" ON "owner_alerts" USING btree ("last_occurred_at");