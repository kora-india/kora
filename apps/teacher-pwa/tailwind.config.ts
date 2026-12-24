import type { Config } from "tailwindcss";
import baseConfig from "@schoolos/config/tailwind";
const config: Config = {
  ...baseConfig,
  content: ["./src/**/*.{ts,tsx}", "../../packages/ui/src/**/*.{ts,tsx}"],
  // next-themes adds the "dark" class at runtime and no source file names it,
  // so Tailwind would drop the .dark colour block in globals.css.
  safelist: ["dark"],
};
export default config;
