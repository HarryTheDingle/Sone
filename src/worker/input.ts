/** The request can't be used as sent. The message is shown to the person. */
export class BadRequest extends Error {}

export async function readBody(request: Request): Promise<Record<string, unknown>> {
  try {
    return fields(await request.json());
  } catch {
    throw new BadRequest("Unexpected request.");
  }
}

export function fields(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new BadRequest("Unexpected request.");
  return value as Record<string, unknown>;
}

export function text(value: unknown, name: string): string {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (!trimmed || trimmed.length > 500) throw new BadRequest(`The ${name} can't be empty or longer than 500 characters.`);
  return trimmed;
}
