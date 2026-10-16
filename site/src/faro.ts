import { getWebInstrumentations, initializeFaro } from "@grafana/faro-react";
import { TracingInstrumentation } from "@grafana/faro-web-tracing";
import { observeCdnCache } from "./cdnCache";

const faro = initializeFaro({
  url: "https://faro-collector-prod-sa-east-1.grafana.net/collect/58a3b4afeb0364418629af6ce2f38d33",
  app: {
    name: "foundation-market",
    version: "0.1.0",
    environment: import.meta.env.MODE,
  },
  instrumentations: [...getWebInstrumentations(), new TracingInstrumentation()],
  experimental: { trackNavigation: true },
  ignoreErrors: [
    /^ResizeObserver loop limit exceeded$/,
    /^ResizeObserver loop completed with undelivered notifications$/,
    /^Script error\.$/,
    /chrome-extension:\/\//,
    /moz-extension:\/\//,
  ],
});

observeCdnCache(faro);
