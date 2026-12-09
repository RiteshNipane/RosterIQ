export async function callEngine<T>(payload: Record<string, unknown>): Promise<T> {
  const response = await fetch("/api/engine", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  });
  const data = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(data.error || "The Python engine rejected this request.");
  return data;
}
