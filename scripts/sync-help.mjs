// Copies the Help Centre source into each app (the website does not depend on the workspace packages).
import { copyFileSync, readFileSync } from "node:fs";
const SRC = "packages/business-rules/src/help-articles.ts";
const DEST = ["apps/erp/src/lib/help-articles.ts", "apps/saas-website/lib/help-articles.ts"];
const check = process.argv.includes("--check");
let bad = 0;
for (const d of DEST) {
  if (check) { let same = false; try { same = readFileSync(d, "utf8") === readFileSync(SRC, "utf8"); } catch {} if (!same) { console.error("out of sync:", d); bad++; } }
  else copyFileSync(SRC, d);
}
if (check) process.exit(bad ? 1 : 0);
console.log("help articles synced to", DEST.length, "apps");
