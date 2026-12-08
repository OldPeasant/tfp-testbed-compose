// Client for the short links API (docs/testbed-spec.md section 2).

export interface Link {
  slug: string;
  url: string;
  short_url: string;
  created_at: string;
  hits: number;
  last_hit_at: string | null;
}

export interface LinkPage {
  items: Link[];
  total: number;
  limit: number;
  offset: number;
}

export interface DayHits {
  date: string;
  hits: number;
}

export interface LinkStats {
  slug: string;
  hits: number;
  last_hit_at: string | null;
  hits_by_day: DayHits[];
}

/** An error answer of the API (`{"error", "message"}`), or a failure to reach it (status 0). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

export class ApiClient {
  private readonly fetchFn: FetchFn;

  constructor(
    readonly baseUrl: string,
    fetchFn?: FetchFn,
  ) {
    this.fetchFn = fetchFn ?? ((input, init) => fetch(input, init));
  }

  listLinks(limit: number, offset: number): Promise<LinkPage> {
    const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    return this.request<LinkPage>(`/api/links?${query.toString()}`);
  }

  getLink(slug: string): Promise<Link> {
    return this.request<Link>(`/api/links/${encodeURIComponent(slug)}`);
  }

  linkStats(slug: string): Promise<LinkStats> {
    return this.request<LinkStats>(`/api/links/${encodeURIComponent(slug)}/stats`);
  }

  /** Creates a link; an empty or missing slug lets the API generate one. */
  createLink(url: string, slug?: string): Promise<Link> {
    const body: { url: string; slug?: string } = { url };
    if (slug !== undefined && slug !== "") body.slug = slug;
    return this.request<Link>("/api/links", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    let response: Response;
    try {
      response = await this.fetchFn(this.baseUrl + path, {
        ...init,
        headers: { Accept: "application/json", ...init?.headers },
      });
    } catch {
      throw new ApiError(0, "network_error", `Could not reach the API at ${this.baseUrl}.`);
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      body = undefined;
    }
    if (!response.ok) throw toApiError(response.status, body);
    if (body === undefined) {
      throw new ApiError(response.status, "invalid_response", "The API sent an answer that is not JSON.");
    }
    return body as T;
  }
}

function toApiError(status: number, body: unknown): ApiError {
  if (typeof body === "object" && body !== null) {
    const { error, message } = body as Record<string, unknown>;
    if (typeof error === "string") {
      const text = typeof message === "string" && message !== "" ? message : error;
      return new ApiError(status, error, text);
    }
  }
  return new ApiError(status, "http_error", `The API answered with status ${status}.`);
}
