import { readdir, readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { brotliCompress, gzip } from "node:zlib";
import tailwindcss from "@tailwindcss/vite";
import vue from "@vitejs/plugin-vue";
import { defineConfig, type Plugin } from "vite";
import router from "vue-router/vite";

/** Smaller than what the server could do for each visitor. A browser takes brotli over https only. */
const compressed: Plugin = {
  name: "compressed",
  apply: "build",
  async writeBundle({ dir = "" }) {
    const files = await readdir(dir, { recursive: true });
    const texts = files.filter((file) => /\.(js|css|html)$/.test(file));
    await Promise.all(
      texts.map(async (file) => {
        const path = `${dir}/${file}`;
        const text = await readFile(path);
        await writeFile(`${path}.br`, await promisify(brotliCompress)(text));
        await writeFile(`${path}.gz`, await promisify(gzip)(text, { level: 9 }));
      }),
    );
  },
};

export default defineConfig({
  // router() must come before vue().
  // `caseSensitive` only silences a warning.
  plugins: [router({ caseSensitive: false }), vue(), tailwindcss(), compressed],
  build: {
    rolldownOptions: {
      output: {
        // Without groups, the first page asks for 60 files, six at a time.
        codeSplitting: {
          groups: [
            { name: "app", tags: ["$initial"] },
            {
              name: "shared",
              minShareCount: 2,
              entriesAware: true,
              entriesAwareMergeThreshold: 20_000,
            },
          ],
        },
      },
    },
  },
  // Not 5173 or 3000, which other projects use; strictPort keeps Vite off the API's 6174.
  server: { port: 6173, strictPort: true, proxy: { "/api": "http://localhost:6174" } },
});
