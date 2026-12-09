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
