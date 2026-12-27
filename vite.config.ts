import { defineConfig } from "vitest/config";
import { panel } from "jtx-panel-kit/build/vite.mjs";

export default defineConfig(panel(import.meta.url, { demoOnly: process.env.DEMO_ONLY === "1" }));
