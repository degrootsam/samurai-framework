/** Where the cloud is and how to speak to it with a project API token */
export interface CloudClient {
  /** The cloud's address, without a trailing slash: `https://app.samuraitesting.com` */
  server: string;
  /** The project API token (`smpt_…`) */
  token: string;
  /** Replaced in tests */
  fetch?: typeof fetch;
}

/** What the cloud answers when it refuses a call: its own sentence in `error`, a `code` and the code's details */
export interface Refusal {
  error?: string;
  code?: string;
  [detail: string]: unknown;
}

/** The cloud refused the call */
export class CloudRefused extends Error {
  /**
   * @param status the HTTP status
   * @param body what the cloud answered
   */
  constructor(
    readonly status: number,
    readonly body: Refusal,
  ) {
    super(body.error ?? `the cloud answered ${status}`);
    this.name = "CloudRefused";
  }
}

/** The cloud could not be reached: no answer, or one that is not the cloud's */
export class CloudUnreachable extends Error {
  /** @param server the address that was tried */
  constructor(readonly server: string) {
    super(`couldn't reach ${server}`);
    this.name = "CloudUnreachable";
  }
}

/**
 * One call to the cloud with the token. Resolves with the answer's JSON, or throws `CloudRefused` (an answer that is
 * not a success) or `CloudUnreachable`.
 * @param client the cloud and the token
 * @param method the HTTP method
 * @param path the path, from `/api/`
 * @param body sent as JSON when given
 */
export async function cloudRequest<T>(
  client: CloudClient,
  method: "GET" | "PUT" | "POST",
  path: string,
  body?: unknown,
): Promise<T> {
  const call = client.fetch ?? fetch;
  let res: Response;
  try {
    res = await call(`${client.server}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${client.token}`,
        // The cloud checks where a request comes from; the command speaks as the site it talks to
        origin: new URL(client.server).origin,
        ...(body !== undefined && { "content-type": "application/json" }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  } catch {
    throw new CloudUnreachable(client.server);
  }
  const parsed = (await res.json().catch(() => undefined)) as unknown;
  const json =
    parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)
      : undefined;
  if (res.ok) {
    if (!json) throw new CloudUnreachable(client.server);
    return json as T;
  }
  // A proxy's page or a gateway error is not the cloud's refusal
  if (!json || (res.status >= 502 && typeof json.code !== "string"))
    throw new CloudUnreachable(client.server);
  throw new CloudRefused(res.status, json as Refusal);
}
