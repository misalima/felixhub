import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function databaseAvailable() {
  try {
    const output = execFileSync("docker", ["ps", "--format", "{{.Names}}"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return output.split("\n").includes("supabase_db_felixhub");
  } catch {
    return false;
  }
}

describe("funções de lotação no banco local", () => {
  it.skipIf(!databaseAvailable())("confirma, recusa prévias inválidas e desfaz falhas em transação", () => {
    const sql = readFileSync("supabase/tests/teacher_assignments.sql", "utf8");
    const output = execFileSync(
      "docker",
      ["exec", "-i", "supabase_db_felixhub", "psql", "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
      { input: sql, encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] },
    );
    expect(output).toContain("ROLLBACK");
  });
});
