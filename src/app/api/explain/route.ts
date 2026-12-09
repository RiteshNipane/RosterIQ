import { NextResponse } from "next/server";

export async function POST(request: Request) {
  const issue = await request.json() as { code?: string; message?: string; why?: string; suggestions?: string[] };
  const local = [issue.message, issue.why, ...(issue.suggestions ?? [])].filter(Boolean).join(" ");
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return NextResponse.json({ source: "validator", explanation: local });
  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({
        model: "claude-3-5-haiku-latest",
        max_tokens: 300,
        messages: [{ role: "user", content: `Explain this roster conflict in plain English. Do not invent a schedule. Issue JSON: ${JSON.stringify(issue)}` }]
      })
    });
    if (!response.ok) return NextResponse.json({ source: "validator", explanation: local });
    const data = await response.json() as { content?: Array<{ text?: string }> };
    return NextResponse.json({ source: "anthropic", explanation: data.content?.[0]?.text || local });
  } catch {
    return NextResponse.json({ source: "validator", explanation: local });
  }
}
