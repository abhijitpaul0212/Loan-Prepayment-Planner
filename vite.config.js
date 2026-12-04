import { defineConfig } from "vite";

export default defineConfig({
  // GitHub Pages serves this project below /<repository>/.
  // Relative asset URLs also keep local preview deployments portable.
  base: "./"
});
