import { defineConfig } from "@apps-in-toss/web-framework/config";

export default defineConfig({
  appName: process.env.VITE_AIT_APP_NAME || "talk-recap",
  webView: {},
  permissions: [{ name: "photos", access: "write" }],
  webBundleDir: "dist",
});
