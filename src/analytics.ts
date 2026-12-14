declare global {
  interface Window {
    goatcounter?: {
      no_onload?: boolean;
      count?: (vars: {
        path: string;
        title?: string;
        referrer?: string;
        event?: boolean;
      }) => void;
    };
  }
}

const TIME_MILESTONES_SEC = [10, 30, 60, 180, 300, 600, 1200, 1800] as const;

function isAnalyticsDisabled(): boolean {
  if (
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1'
  ) {
    return true;
  }
  try {
    return window.localStorage.getItem('skip_analytics') === '1';
  } catch {
    return false;
  }
}

function formatMilestone(seconds: number): string {
  return seconds >= 60 ? `${seconds / 60}m` : `${seconds}s`;
}

/**
 * Tracks active-tab time milestones via GoatCounter custom events.
 * Skips localhost and browsers with `localStorage.skip_analytics === '1'`.
 */
export function initAnalytics(): void {
  if (isAnalyticsDisabled()) return;

  const sent = new Set<number>();
  let activeSeconds = 0;

  const timerId = window.setInterval(() => {
    if (document.visibilityState !== 'visible') return;

    activeSeconds += 1;

    for (const sec of TIME_MILESTONES_SEC) {
      if (activeSeconds >= sec && !sent.has(sec)) {
        sent.add(sec);
        const label = formatMilestone(sec);
        window.goatcounter?.count?.({
          path: `time/${label}`,
          title: `Active time ${label}`,
          event: true,
        });
      }
    }

    if (sent.size === TIME_MILESTONES_SEC.length) {
      window.clearInterval(timerId);
    }
  }, 1000);
}
