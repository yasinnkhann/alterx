import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/**
 * Dev-only middleware so `npm run dev` on localhost:5173 can invoke
 * `/api/cloud-compose` using the exact same Vercel Function handler.
 */
function localVercelApiDevPlugin(): Plugin {
  return {
    name: "local-vercel-api-dev",
    configureServer(server) {
      try {
        process.loadEnvFile(".env.local");
      } catch {
        // .env.local is optional
      }

      server.middlewares.use(async (req, res, next) => {
        const reqUrl = req.url || "";
        if (!reqUrl.startsWith("/api/cloud-compose")) {
          next();
          return;
        }

        try {
          const mod = await server.ssrLoadModule("/api/cloud-compose.ts");
          const method = (req.method || "GET").toUpperCase();
          const handler = mod[method] as
            | ((request: Request) => Promise<Response>)
            | undefined;

          if (!handler) {
            res.statusCode = 405;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: "Method not allowed" }));
            return;
          }

          const chunks: Buffer[] = [];
          if (method !== "GET" && method !== "HEAD") {
            for await (const chunk of req) {
              chunks.push(
                typeof chunk === "string" ? Buffer.from(chunk) : chunk,
              );
            }
          }

          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers)) {
            if (typeof v === "string") headers.set(k, v);
            else if (Array.isArray(v)) headers.set(k, v.join(", "));
          }

          const fullUrl = `http://${req.headers.host || "localhost:5173"}${reqUrl}`;
          const webReq = new Request(fullUrl, {
            method,
            headers,
            body:
              method !== "GET" && method !== "HEAD" && chunks.length > 0
                ? Buffer.concat(chunks)
                : undefined,
          });

          const webRes = await handler(webReq);
          res.statusCode = webRes.status;
          webRes.headers.forEach((value, key) => {
            res.setHeader(key, value);
          });
          const bodyBuf = Buffer.from(await webRes.arrayBuffer());
          res.end(bodyBuf);
        } catch (err) {
          res.statusCode = 500;
          res.setHeader("Content-Type", "application/json");
          res.end(
            JSON.stringify({
              error: err instanceof Error ? err.message : "Dev API error",
            }),
          );
        }
      });
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), localVercelApiDevPlugin()],
  define: {
    // Analytics: Mark this project as created via create-cloudinary-react CLI
    "process.env.CLOUDINARY_SOURCE": '"cli"',
    "process.env.CLD_CLI": '"true"',
  },
});
