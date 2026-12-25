import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CHECK_READ_TIMEOUT_MS, CHECK_TURN_TIMEOUT_MS, MAX_MODEL_TURNS, MAX_TOOL_CALLS, MODEL_TIMEOUT_MS } from "@/worker/core/limits";

const read = (p: string) => readFileSync(p, "utf8");
const compose = read("deploy/compose.yaml");
const workflow = read(".github/workflows/deploy.yml");
const deploySh = read("deploy/deploy.sh");

// The block of one service in compose.yaml (until the next top-level service key).
function service(name: string): string {
  const start = compose.indexOf(`\n  ${name}:\n`);
  const rest = compose.slice(start + 1);
  const next = rest.slice(1).search(/\n {2}[a-z_]+:\n|\nvolumes:/);
  return next < 0 ? rest : rest.slice(0, next + 1);
}

describe("deployment configuration", () => {
  it("ships the files in public/, which the standalone server leaves out", () => {
    expect(read("Dockerfile")).toMatch(/COPY --from=build .*\/app\/public \.\/public/);
  });

  it("gives the worker longer to stop than one model call takes", () => {
    const m = /stop_grace_period:\s*(\d+)s/.exec(service("worker"));
    expect(m).not.toBeNull();
    expect(Number(m![1]) * 1000).toBeGreaterThan(MODEL_TIMEOUT_MS + 10_000);
  });

  it("gives the worker longer to stop than the longest account check stage (every turn, and every tool making two reads)", () => {
    const worstCheck = MAX_MODEL_TURNS * CHECK_TURN_TIMEOUT_MS + MAX_TOOL_CALLS * 2 * CHECK_READ_TIMEOUT_MS;
    const m = /stop_grace_period:\s*(\d+)s/.exec(service("worker"));
    expect(Number(m![1]) * 1000).toBeGreaterThan(worstCheck + 10_000);
  });

  it("rotates every container's logs", () => {
    for (const s of ["web", "worker", "caddy"]) expect(service(s)).toMatch(/logging:|<<: \*logging/);
    expect(compose).toMatch(/max-size:/);
    expect(compose).toMatch(/max-file:/);
  });

  it("gives the service-role key only to the worker", () => {
    expect(service("worker")).toContain("worker.env");
    expect(service("web")).not.toContain("worker.env");
    expect(service("caddy")).not.toContain("worker.env");
    expect(read("deploy/web.env.example")).not.toMatch(/^SUPABASE_SERVICE_ROLE_KEY/m);
  });

  it("renders client PDFs: Chromium in the image and the website address for the worker only", () => {
    const dockerfile = read("Dockerfile");
    expect(dockerfile).toMatch(/apt-get install[^\n]*chromium/);
    expect(dockerfile).toMatch(/CHROMIUM_PATH=\/usr\/bin\/chromium/);
    expect(service("worker")).toMatch(/PDF_BASE_URL:\s*http:\/\/web:3000/);
    expect(service("web")).not.toContain("PDF_BASE_URL");
  });

  it("pushes plain images, so keeping the last 5 versions keeps 5 rollbacks", () => {
    expect(workflow).toMatch(/provenance:\s*false/);
    expect(workflow).toMatch(/sbom:\s*false/);
  });

  it("prunes unused images on the VPS, not only dangling ones", () => {
    expect(deploySh).toMatch(/docker image prune -af --filter "until=\d+h"/);
  });

  it("retries a failed image download, and records the new tag only after it succeeded", () => {
    expect(deploySh).toMatch(/for attempt in 1 2 3/);
    expect(deploySh).toMatch(/docker compose pull/);
    // The tag file is written after the pull loop, so a failed or mistyped pull leaves the old tag in place.
    expect(deploySh.indexOf("docker compose pull")).toBeLessThan(deploySh.indexOf("mv .env.next .env"));
  });

  it("keeps the database secrets away from the packages the migrate job installs", () => {
    const from = workflow.indexOf("\n  migrate:\n");
    const job = workflow.slice(from, workflow.indexOf("\n  deploy:\n", from));
    const [head, ...steps] = job.split(/\n {6}- /);
    expect(head).not.toContain("secrets.");
    // Only the check that they exist and the push itself; never the step that installs packages.
    expect(steps.filter((s) => s.includes("secrets.")).map((s) => /name: (.*)/.exec(s)?.[1])).toEqual([
      "Check the Supabase secrets",
      "Push migrations to the hosted project",
    ]);
    // An install script could otherwise change what the push runs with the secrets.
    expect(steps.find((s) => s.includes("npm ci"))).toContain("npm ci --ignore-scripts");
  });
});
