import type { Faro } from "@grafana/faro-react";

// O navegador não expõe X-Cache; o CloudFront só informa hit/miss ao JavaScript
// pelo header Server-Timing, ativado por uma response headers policy.
type CacheStatus = "hit" | "miss" | "refresh" | "browser" | "unknown";

function serverTiming(entry: PerformanceResourceTiming, name: string) {
  return entry.serverTiming?.find((timing) => timing.name === name);
}

function cacheStatus(entry: PerformanceResourceTiming): CacheStatus {
  if (serverTiming(entry, "cdn-cache-hit")) return "hit";
  if (serverTiming(entry, "cdn-cache-miss")) return "miss";
  if (serverTiming(entry, "cdn-cache-refresh")) return "refresh";
  if (entry.transferSize === 0 && entry.decodedBodySize > 0) return "browser";
  return "unknown";
}

function report(faro: Faro, entry: PerformanceResourceTiming) {
  const url = new URL(entry.name, window.location.href);
  if (url.origin !== window.location.origin) return;

  const values: Record<string, number> = {
    ttfb: Math.round(entry.responseStart - entry.startTime),
    duration: Math.round(entry.duration),
    transfer_size: entry.transferSize,
  };
  const originFirstByte = serverTiming(entry, "cdn-upstream-fbl");
  if (originFirstByte) values.origin_first_byte = Math.round(originFirstByte.duration);

  faro.api.pushMeasurement(
    { type: "cdn_cache", values },
    {
      context: {
        cache: cacheStatus(entry),
        pop: serverTiming(entry, "cdn-pop")?.description ?? "unknown",
        hit_layer: serverTiming(entry, "cdn-hit-layer")?.description ?? "none",
        path: url.pathname,
        initiator: entry.initiatorType,
      },
    },
  );
}

export function observeCdnCache(faro: Faro) {
  if (typeof PerformanceObserver === "undefined") return;

  const observer = new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      report(faro, entry as PerformanceResourceTiming);
    }
  });

  for (const type of ["navigation", "resource"]) {
    if (PerformanceObserver.supportedEntryTypes.includes(type)) {
      observer.observe({ type, buffered: true });
    }
  }
}
