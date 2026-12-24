import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
export default defineConfig({
    plugins: [react(), tailwind()],
    build: { assetsInlineLimit: 0 },
    resolve: { alias: { "@": new URL("./src", import.meta.url).pathname } },
    server: { port: 5173, strictPort: true },
});
