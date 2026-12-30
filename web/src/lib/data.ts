import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { unstable_cache } from "next/cache";
import type { ClassifiedListing, MarketSnapshot, RawListing } from "@/lib/types";

type SupabaseClassifiedRow = Omit<ClassifiedListing, "raw">;
type EmbeddedClassifiedRow = SupabaseClassifiedRow & {
  raw_listings: RawListing | RawListing[] | null;
};

let client: SupabaseClient | null = null;

function getSupabaseClient() {
  if (client) return client;
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_KEY;
  if (!url || !key) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_KEY.");
  }
  client = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}

type LoadListingOptions = {
  limit?: number;
  includeDescription?: boolean;
};

function emptyRawListing(): RawListing {
  return {
    title: null,
    company: null,
    description: null,
    salary_min: null,
    salary_max: null,
    salary_currency: "SGD",
    source_url: null,
    posting_date: null,
    source: null,
    scraped_at: null,
  };
}

function normalizeClassifiedRow(
  row: SupabaseClassifiedRow,
  rawValue: RawListing | null | undefined,
  includeDescription: boolean,
): ClassifiedListing {
  const normalized: ClassifiedListing = {
    id: row.id,
    listing_id: row.listing_id,
    role_category: row.role_category,
    seniority_level: row.seniority_level,
    technical_skills: row.technical_skills || [],
    soft_skills: row.soft_skills || [],
    domain_knowledge: row.domain_knowledge || [],
    requires_ai_ml: row.requires_ai_ml,
    remote_hybrid_onsite: row.remote_hybrid_onsite,
    industry: row.industry,
    classified_at: row.classified_at,
    model_used: row.model_used,
    raw: { ...emptyRawListing(), ...(rawValue || {}) },
  };

  if (!includeDescription) {
    normalized.raw.description = null;
  } else if (normalized.raw.description) {
    normalized.raw.description = normalized.raw.description.slice(0, 900);
  }

  return normalized;
}

const STATEMENT_TIMEOUT_CODE = "57014";
const TIMEOUT_RETRY_DELAYS_MS = [1_000, 3_000, 8_000];

async function loadClassifiedListingsUncached(
  includeDescription: boolean,
  limit: number | null,
) {
  const supabase = getSupabaseClient();

  // Single paginated query that pulls each classified row together with its
  // related raw listing via a PostgREST embedded join (mirrors the embed the
  // pipeline's snapshot.py uses). This replaces the previous two-phase fetch
  // that scanned the entire raw_listings table when there were >1000 ids.
  const rawEmbed = includeDescription
    ? "raw_listings!listing_id(title,company,description,salary_min,salary_max,salary_currency,source_url,posting_date,scraped_at)"
    : "raw_listings!listing_id(title,company,salary_min,salary_max,salary_currency,source_url,posting_date,scraped_at)";
  const select = `id,listing_id,role_category,seniority_level,technical_skills,soft_skills,domain_knowledge,requires_ai_ml,remote_hybrid_onsite,industry,classified_at,model_used,${rawEmbed}`;

  // Keyset pagination on (classified_at DESC, id DESC), backed by
  // classified_listings_classified_at_id_idx. OFFSET pagination made Postgres
  // build the raw_listings embed for every skipped row, so later pages took
  // ~15s at ~40k rows and hit the anon role's 3s statement timeout.
  // Descriptions are large TOASTed text; smaller pages keep each statement
  // well inside the 3s timeout when several pages render at once.
  const pageSize = includeDescription ? 250 : 1000;
  const rows: EmbeddedClassifiedRow[] = [];
  let cursor: { classifiedAt: string; id: string } | null = null;
  let timeouts = 0;

  while (true) {
    const fullPageSize = limit ? Math.min(pageSize, limit - rows.length) : pageSize;
    if (fullPageSize <= 0) break;
    // Halve the page after each timeout. Besides being lighter, this changes
    // the URL: Next.js memoizes identical fetches within a render, so repeating
    // the same request would only return the same error.
    const nextPageSize = Math.max(Math.floor(fullPageSize / 2 ** timeouts), 1);

    let query = supabase
      .from("classified_listings")
      .select(select)
      .order("classified_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(nextPageSize);
    if (cursor) {
      const ts = `"${cursor.classifiedAt}"`;
      query = query.or(
        `classified_at.lt.${ts},and(classified_at.eq.${ts},id.lt.${cursor.id})`,
      );
    }

    const { data, error } = await query;
    // A full load makes dozens of requests, and one slow one would otherwise
    // fail the whole build.
    if (error?.code === STATEMENT_TIMEOUT_CODE && timeouts < TIMEOUT_RETRY_DELAYS_MS.length) {
      const delay = TIMEOUT_RETRY_DELAYS_MS[timeouts];
      timeouts += 1;
      await new Promise((resolve) => setTimeout(resolve, delay));
      continue;
    }
    if (error) throw new Error(error.message);
    timeouts = 0;
    const page = (data || []) as unknown as EmbeddedClassifiedRow[];
    rows.push(...page);
    if (page.length < nextPageSize) break;
    const last = page[page.length - 1];
    // classified_at is NOT NULL in the database, though the shared type allows null.
    cursor = { classifiedAt: String(last.classified_at), id: String(last.id) };
  }

  return rows.map((row) => {
    const { raw_listings, ...classified } = row;
    const raw = Array.isArray(raw_listings) ? raw_listings[0] : raw_listings;
    return normalizeClassifiedRow(classified, raw, includeDescription);
  });
}

const loadClassifiedListingsCached = unstable_cache(
  loadClassifiedListingsUncached,
  ["classified-listings"],
  { revalidate: 900 },
);

// The full listing set is tens of MB, over unstable_cache's 2MB item limit,
// so that cache never stores it. Share one in-flight/recent load per process
// so pages rendered together (build workers, warm functions) reuse it instead
// of each pulling every row from Supabase at once.
const LISTINGS_MEMO_TTL_MS = 900 * 1000;
const listingsMemo = new Map<string, { at: number; promise: Promise<ClassifiedListing[]> }>();

export function loadClassifiedListings(options: LoadListingOptions = {}) {
  const includeDescription = Boolean(options.includeDescription);
  const limit = options.limit ?? null;
  const key = `${includeDescription}:${limit}`;
  const hit = listingsMemo.get(key);
  if (hit && Date.now() - hit.at < LISTINGS_MEMO_TTL_MS) return hit.promise;

  const promise = loadClassifiedListingsCached(includeDescription, limit);
  listingsMemo.set(key, { at: Date.now(), promise });
  promise.catch(() => {
    if (listingsMemo.get(key)?.promise === promise) listingsMemo.delete(key);
  });
  return promise;
}

async function loadSnapshotsUncached() {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("market_snapshots")
    .select("*")
    .order("snapshot_date", { ascending: true });
  if (error) throw new Error(error.message);
  return (data || []) as MarketSnapshot[];
}

export const loadSnapshots = unstable_cache(loadSnapshotsUncached, ["market-snapshots"], {
  revalidate: 900,
});

async function loadLatestPullTimestampUncached() {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from("raw_listings")
    .select("scraped_at")
    .order("scraped_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(error.message);
  return data?.[0]?.scraped_at as string | null | undefined;
}

export const loadLatestPullTimestamp = unstable_cache(
  loadLatestPullTimestampUncached,
  ["latest-pull-timestamp"],
  { revalidate: 900 },
);

export function compactListingsForClient(
  listings: ClassifiedListing[],
  options: { includeDescription?: boolean } = {},
) {
  return listings.map((row) => ({
    id: row.id,
    role_category: row.role_category,
    seniority_level: row.seniority_level,
    technical_skills: row.technical_skills || [],
    requires_ai_ml: row.requires_ai_ml,
    remote_hybrid_onsite: row.remote_hybrid_onsite,
    industry: row.industry,
    raw: {
      title: row.raw.title,
      company: row.raw.company,
      description: options.includeDescription ? row.raw.description : null,
      salary_min: row.raw.salary_min,
      salary_max: row.raw.salary_max,
      source_url: row.raw.source_url,
      posting_date: row.raw.posting_date,
    },
  })) satisfies ClassifiedListing[];
}

export async function generateMarketSummary(snapshot: MarketSnapshot | null) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey || !snapshot) return null;
  const model = process.env.OPENAI_SUMMARY_MODEL || "gpt-6-luna";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3_500);

  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content:
              "You are a Singapore tech job market analyst. Write clear, data-driven market briefings.",
          },
          {
            role: "user",
            content: `Write a concise 3 paragraph market briefing from this snapshot. Use specific numbers.\n\n${JSON.stringify(
              {
                total_listings: snapshot.total_listings,
                new_this_week: snapshot.new_listings_count,
                listings_by_role: snapshot.listings_by_role,
                listings_by_seniority: snapshot.listings_by_seniority,
                top_skills: snapshot.top_skills?.slice(0, 15),
                avg_salary_by_role: snapshot.avg_salary_by_role,
                snapshot_date: snapshot.snapshot_date,
              },
            )}`,
          },
        ],
      }),
      next: { revalidate: 3600 },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const payload = (await response.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    return payload.choices?.[0]?.message?.content || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}
