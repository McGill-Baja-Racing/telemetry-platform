import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vite";
import router from "vue-router/vite";

export default defineConfig({
  // router() generates the routes from src/pages and must come before vue().
  // `caseSensitive` only silences a warning: nothing here uses the resolver that reads it.
  plugins: [router({ caseSensitive: false }), vue(), tailwindcss()],
  // Not 5173 and 3000, which other projects use. The API's port is in server's `dev` script, and
  // strictPort keeps Vite from taking it when 6173 is busy.
  server: { port: 6173, strictPort: true, proxy: { "/api": "http://localhost:6174" } },
});
