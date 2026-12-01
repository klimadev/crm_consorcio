import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// Cópia consistente e SOMENTE-LEITURA do banco de desenvolvimento para um
// arquivo temporário. Nunca escrevemos em prisma/dev.db.
const dir = mkdtempSync(path.join(tmpdir(), "mcp-int-"));
export const TEST_DB = path.join(dir, "test.db");
execFileSync("sqlite3", ["prisma/dev.db", `.backup '${TEST_DB}'`], { stdio: "ignore" });

process.on("exit", () => rmSync(dir, { recursive: true, force: true }));

// Precisa preceder qualquer import de @/lib/prisma.
process.env.DATABASE_URL = `file:${TEST_DB}`;
process.env.MCP_ENABLED = "true";
