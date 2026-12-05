import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import http from "node:http";

const app = process.argv[2];
if (app !== "erp" && app !== "web") {
  console.error("Usage: node scripts/dev-server.mjs <erp|web>");
  process.exit(1);
}

const port = Number(process.env.PORT || (app === "erp" ? 3001 : 3000));
const dir = fileURLToPath(new URL(`../apps/${app}`, import.meta.url));
// PostCSS/Tailwind resolve tailwind.config.* relative to process.cwd(), not the
// Next project dir. Chdir into the app so the shared preset (navy, gold, canvas)
// loads even when this launcher is invoked from the repo root.
try { process.chdir(dir); } catch { /* keep caller cwd if the app dir is missing */ }
const require = createRequire(path.join(dir, "package.json"));
const next = require("next");
const devApp = next({ dev: true, dir, hostname: "localhost", port });
await devApp.prepare();

const handle = devApp.getRequestHandler();

http
  .createServer((req, res) => {
    // Next.js logs req.url on every dev request. Move the single-use recovery
    // code into a header before Next sees it so it never reaches terminal logs.
    const target = req.url || "/";
    const pathname = target.split("?", 2)[0];
    const question = target.indexOf("?");
    // Only the password-reset callback uses a query param literally named
    // `code`. Stripping it globally broke /api/track-order?code=ORD-..., which
    // is why the order timeline never loaded in local development.
    if (question !== -1 && pathname === "/auth/reset") {
      const search = new URLSearchParams(target.slice(question + 1));
      const code = search.get("code");
      if (code) {
        req.headers["x-poweros-reset-code"] = code;
        search.delete("code");
        const query = search.toString();
        req.url = target.slice(0, question) + (query ? `?${query}` : "");
      }
    }
    handle(req, res);
  })
  .listen(port, () => {
    console.log(`PowerOS ${app} dev server ready on http://localhost:${port}`);
  });
