/**
 * Counts visits and events with Pirsch (https://pirsch.io), without loading Pirsch's script.
 *
 * What leaves the browser: the page address without its fragment and with campaign parameters only,
 * the referring site, and an event's name and details; the request itself carries the IP address and
 * the browser's headers, as any request does. Nothing is stored on the device. Visitors who send
 * Do Not Track are not counted. The privacy page says all of this: change them together.
 *
 * Copied from ~/.claude/skills/side-project-services/pirsch/site-stats.ts.
 */

export interface SiteStatsConfig {
  /** The site's identification code from the Pirsch dashboard. Public: it only allows sending. */
  code: string
  /** The public hostname. Nothing is sent from any other host: local, preview and test builds. */
  hostname: string
  /**
   * The path to report, for sites whose paths can hold a token, an id or a name: return a masked
   * path, or null to send nothing from that page. Left out, paths are reported as they are.
   */
  reportedPath?: (path: string) => string | null
}

export interface SiteStats {
  /** Counts the current page and every later in-app navigation. Call once, at startup. */
  start(): void
  /** Counts an action. Never pass anything a visitor typed or anything that identifies a person. */
  event(name: string, details?: Record<string, string | number | boolean>): void
}

const ENDPOINT = 'https://api.pirsch.io'
const CAMPAIGN_PARAMETERS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'ref', 'source']

export function createSiteStats(config: SiteStatsConfig, win: Window & typeof globalThis = window): SiteStats {
  const counted =
    win.location.hostname === config.hostname && win.navigator.doNotTrack !== '1' && !win.navigator.webdriver
  let started = false
  let lastPath: string | null = null

  function reportedPath(): string | null {
    const path = win.location.pathname
    try {
      return config.reportedPath ? config.reportedPath(path) : path
    } catch {
      return null // A faulty mask must not let the raw path through.
    }
  }

  function address(path: string): string {
    const url = new URL(path, `https://${config.hostname}`)
    const query = new URLSearchParams(win.location.search)
    for (const name of CAMPAIGN_PARAMETERS) {
      const value = query.get(name)
      if (value) url.searchParams.set(name, value)
    }
    return url.href
  }

  /** The referring site's page without its query; '' for none and for this site's own pages. */
  function referrer(): string {
    try {
      const url = new URL(win.document.referrer)
      return url.hostname === config.hostname ? '' : url.origin + url.pathname
    } catch {
      return ''
    }
  }

  function send(url: string, init: RequestInit = {}): void {
    win
      .fetch(url, { ...init, keepalive: true, credentials: 'omit', referrerPolicy: 'strict-origin' })
      .catch(() => {}) // Blocked or offline: a lost count is fine, an error on the page is not.
  }

  function countPage(): void {
    const path = reportedPath()
    if (path === lastPath) return
    lastPath = path
    if (path === null) return
    // t, w and h (title and screen size) are sent empty on purpose.
    const query = new URLSearchParams({
      nc: String(Date.now()),
      code: config.code,
      url: address(path),
      t: '',
      ref: referrer(),
      w: '',
      h: '',
    })
    send(`${ENDPOINT}/hit?${query}`)
  }

  return {
    start() {
      if (!counted || started) return
      started = true
      countPage()
      const pushState = win.history.pushState
      win.history.pushState = function (this: History, ...args: Parameters<History['pushState']>) {
        pushState.apply(this, args)
        countPage()
      }
      win.addEventListener('popstate', countPage)
    },

    event(name, details = {}) {
      if (!counted) return
      const path = reportedPath()
      if (path === null) return
      send(`${ENDPOINT}/event`, {
        method: 'POST',
        // A string body goes out as text/plain, as Pirsch's own script sends it: no preflight request.
        body: JSON.stringify({
          identification_code: config.code,
          url: address(path),
          title: '',
          referrer: referrer(),
          screen_width: 0,
          screen_height: 0,
          tags: {},
          event_name: name,
          event_duration: 0,
          event_meta: Object.fromEntries(Object.entries(details).map(([key, value]) => [key, String(value)])),
          non_interactive: false,
        }),
      })
    },
  }
}
