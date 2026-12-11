CREATE TABLE "source_snoozes" (
	"job_name" text PRIMARY KEY NOT NULL,
	"until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
-- The two known outages of 2026-12-10: TomTom refuses incident requests until the
-- monthly free allowance resets on 1 January, and Hamburg's traffic counters have
-- sent nothing since 2026-12-05. Each row goes once its source is fresh again.
INSERT INTO "source_snoozes" ("job_name", "until") VALUES
	('ingest-traffic', '2027-01-02T00:00:00+01:00'),
	('ingest-traffic-counts', NULL)
ON CONFLICT ("job_name") DO NOTHING;
