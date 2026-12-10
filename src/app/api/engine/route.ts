import { spawn } from "node:child_process";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function runPython(payload: string): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn("python", ["-m", "engine.bridge"], { cwd: process.cwd() });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => { stdout += chunk; });
    child.stderr.on("data", (chunk: string) => { stderr += chunk; });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code: code ?? 1, stdout, stderr }));
    child.stdin.write(payload);
    child.stdin.end();
  });
}

export async function POST(request: Request) {
  try {
    const payload = await request.text();
    const remoteUrl = process.env.ROSTERIQ_ENGINE_URL?.replace(/\/$/, "");
    // Deployment-specific VERCEL_URL hosts can require Vercel SSO and reject
    // server-to-server calls. In production, call the stable project domain.
    const projectHost = process.env.VERCEL_ENV === "production"
      ? process.env.VERCEL_PROJECT_PRODUCTION_URL ?? process.env.VERCEL_URL
      : process.env.VERCEL_URL ?? process.env.VERCEL_PROJECT_PRODUCTION_URL;
    const vercelHost = projectHost?.replace(/^https?:\/\//, "").replace(/\/$/, "");
    const engineUrl = remoteUrl ?? (vercelHost ? `https://${vercelHost}/api` : undefined);
    if (engineUrl) {
      const apiKey = process.env.ROSTERIQ_ENGINE_API_KEY;
      if (process.env.NODE_ENV === "production" && !apiKey) {
        return NextResponse.json({ error: "The hosted Python engine API key is not configured." }, { status: 503 });
      }
      const response = await fetch(`${engineUrl}/bridge`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {})
        },
        body: payload,
        cache: "no-store"
      });
      return new NextResponse(await response.text(), {
        status: response.status,
        headers: { "Content-Type": response.headers.get("Content-Type") ?? "application/json" }
      });
    }
    if (process.env.NODE_ENV === "production") {
      return NextResponse.json({ error: "Configure the Python engine service URL or deploy the Vercel Python bridge." }, { status: 503 });
    }
    const result = await runPython(payload);
    if (result.code !== 0) {
      let message = result.stderr.trim() || "Python engine failed.";
      try {
        const parsed = JSON.parse(result.stdout) as { error?: string };
        if (parsed.error) message = parsed.error;
      } catch { /* The engine did not return JSON. */ }
      return NextResponse.json({ error: message }, { status: 400 });
    }
    return new NextResponse(result.stdout, { headers: { "Content-Type": "application/json" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Python engine failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
