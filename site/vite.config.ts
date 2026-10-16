import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type PluginOption } from "vite";

export default defineConfig(async ({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const faroEndpoint = env.FARO_SOURCEMAP_ENDPOINT;
  const faroApiKey = env.FARO_API_KEY;
  const faroAppId = env.FARO_APP_ID;
  const faroStackId = env.FARO_STACK_ID;
  const faroSourceMapsEnabled = Boolean(faroEndpoint && faroApiKey && faroAppId && faroStackId);

  const plugins: PluginOption[] = [react()];
  let faroPluginLoaded = false;

  if (faroSourceMapsEnabled) {
    try {
      const { default: faroUploader } = await import("@grafana/faro-rollup-plugin");
      plugins.push(
        faroUploader({
          appName: "foundation-market",
          endpoint: faroEndpoint,
          apiKey: faroApiKey,
          appId: faroAppId,
          stackId: faroStackId,
          gzipContents: true,
        }),
      );
      faroPluginLoaded = true;
    } catch (error) {
      console.warn(
        "Faro source maps: plugin não carregou (Node >= 22.19 ou 24). Build segue sem upload.",
        error,
      );
    }
  }

  return {
    plugins,
    define: {
      global: "globalThis",
    },
    build: {
      sourcemap: faroPluginLoaded ? ("hidden" as const) : false,
    },
    server: {
      host: "0.0.0.0",
      port: 5173,
    },
    preview: {
      host: "0.0.0.0",
      port: 4173,
    },
  };
});
