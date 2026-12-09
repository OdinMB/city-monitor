/**
 * The catalog of owner-alert kinds (.context/owner-alerts.md): one entry per
 * meaning, not per caller. Every alert names one, so the owner can switch a
 * kind's push on or off and set how loud it is on the admin page.
 *
 * Defaults follow the severity (critical on at 5, warning on at 3, info off
 * at 2: the owner found 4 too loud for a warning); a kind the owner asked for explicitly may default on against that.
 */

export type AlertSeverity = 'critical' | 'warning' | 'info';

/** ntfy's priorities: 1 (min, silent) to 5 (urgent, long vibration bursts). */
export type PushPriority = 1 | 2 | 3 | 4 | 5;

export interface PushSetting {
  enabled: boolean;
  priority: PushPriority;
}

export interface AlertKindInfo {
  label: string;
  description: string;
  severity: AlertSeverity;
}

export const ALERT_KINDS = {
  server_crash: {
    label: 'Server crashed',
    description: 'An unhandled error, or startup failed. Render restarts the server.',
    severity: 'critical',
  },
  source_stale: {
    label: 'Data source gone stale',
    description: "A source's newest stored data is far older than it should be (checked hourly).",
    severity: 'warning',
  },
  job_failed: {
    label: 'Job failed',
    description: 'A scheduled job threw outright. Most jobs catch their own errors, so this is rare.',
    severity: 'warning',
  },
  ai_spend_high: {
    label: 'AI spend high',
    description: "Today's estimated OpenAI spend passed the daily threshold.",
    severity: 'warning',
  },
  source_recovered: {
    label: 'Data source recovered',
    description: 'A source that had gone stale is fresh again.',
    severity: 'info',
  },
  hand_kept_overdue: {
    label: 'Hand-kept data overdue',
    description: 'A hand-maintained list (mayors, district heads) is past its re-check date.',
    severity: 'info',
  },
} as const satisfies Record<string, AlertKindInfo>;

export type AlertKind = keyof typeof ALERT_KINDS;

export const ALERT_KIND_IDS = Object.keys(ALERT_KINDS) as AlertKind[];

const SEVERITY_DEFAULTS: Record<AlertSeverity, PushSetting> = {
  critical: { enabled: true, priority: 5 },
  // 3 already plays the default sound; 4 adds a long vibration and a pop-over
  warning: { enabled: true, priority: 3 },
  // 2 is silent, in the notification drawer
  info: { enabled: false, priority: 2 },
};

export function isAlertKind(value: unknown): value is AlertKind {
  return typeof value === 'string' && Object.hasOwn(ALERT_KINDS, value);
}

export function isPushPriority(value: unknown): value is PushPriority {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5;
}

/** How a kind pushes without an override: its severity's default. */
export function kindDefault(kind: AlertKind): PushSetting {
  return { ...SEVERITY_DEFAULTS[ALERT_KINDS[kind].severity] };
}
