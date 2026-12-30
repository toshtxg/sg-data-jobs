import type { ClassifiedListing } from "@/lib/types";

// Pages that filter listings in the browser have to send every row. As plain
// objects that is ~660 bytes a listing once embedded in the HTML, which put
// /companies past Vercel's 20MB limit for ISR pages. This stores one array per
// field, and replaces repeated text with an index into a lookup table.

const JOB_URL_PREFIX = "https://www.mycareersfuture.gov.sg/job/";

type Indexed = { values: (string | null)[]; rows: number[] };

export type PackedListings = {
  count: number;
  title: (string | null)[];
  // Job URLs without the shared prefix; other URLs are kept whole.
  url: (string | null)[];
  salaryMin: (number | string | null)[];
  salaryMax: (number | string | null)[];
  company: Indexed;
  role: Indexed;
  seniority: Indexed;
  workMode: Indexed;
  industry: Indexed;
  posted: Indexed;
  skillNames: string[];
  // Space-separated indexes into skillNames, one string per listing.
  skills: string[];
};

function indexColumn(values: (string | null)[]): Indexed {
  const positions = new Map<string | null, number>();
  const rows = values.map((value) => {
    let position = positions.get(value);
    if (position === undefined) {
      position = positions.size;
      positions.set(value, position);
    }
    return position;
  });
  return { values: [...positions.keys()], rows };
}

export function packListings(listings: ClassifiedListing[]): PackedListings {
  const skillPositions = new Map<string, number>();
  const skills = listings.map((row) =>
    (row.technical_skills || [])
      .filter(Boolean)
      .map((skill) => {
        let position = skillPositions.get(skill);
        if (position === undefined) {
          position = skillPositions.size;
          skillPositions.set(skill, position);
        }
        return position;
      })
      .join(" "),
  );

  return {
    count: listings.length,
    title: listings.map((row) => row.raw.title),
    url: listings.map(({ raw }) =>
      raw.source_url?.startsWith(JOB_URL_PREFIX)
        ? raw.source_url.slice(JOB_URL_PREFIX.length)
        : raw.source_url,
    ),
    salaryMin: listings.map((row) => row.raw.salary_min),
    salaryMax: listings.map((row) => row.raw.salary_max),
    company: indexColumn(listings.map((row) => row.raw.company)),
    role: indexColumn(listings.map((row) => row.role_category)),
    seniority: indexColumn(listings.map((row) => row.seniority_level)),
    workMode: indexColumn(listings.map((row) => row.remote_hybrid_onsite)),
    industry: indexColumn(listings.map((row) => row.industry)),
    posted: indexColumn(listings.map((row) => row.raw.posting_date)),
    skillNames: [...skillPositions.keys()],
    skills,
  };
}

/**
 * Rebuild listings from packListings(). `id`, `description` and
 * `requires_ai_ml` are not sent; `source_url` is unique and works as a key.
 */
export function unpackListings(packed: PackedListings): ClassifiedListing[] {
  const read = (column: Indexed, index: number) => column.values[column.rows[index]];

  return Array.from({ length: packed.count }, (_, index) => {
    const url = packed.url[index];
    const skills = packed.skills[index];
    return {
      role_category: read(packed.role, index),
      seniority_level: read(packed.seniority, index),
      technical_skills: skills
        ? skills.split(" ").map((position) => packed.skillNames[Number(position)])
        : [],
      requires_ai_ml: null,
      remote_hybrid_onsite: read(packed.workMode, index),
      industry: read(packed.industry, index),
      raw: {
        title: packed.title[index],
        company: read(packed.company, index),
        description: null,
        salary_min: packed.salaryMin[index],
        salary_max: packed.salaryMax[index],
        source_url: url && !url.includes("://") ? JOB_URL_PREFIX + url : url,
        posting_date: read(packed.posted, index),
      },
    };
  });
}
