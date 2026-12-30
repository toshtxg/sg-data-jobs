import { loadClassifiedListings } from "@/lib/data";
import { countBy, topCounts } from "@/lib/market";
import { packListings } from "@/lib/packed-listings";
import { CompanyLeaderboard } from "@/components/company-leaderboard";
import { PageHeader } from "@/components/ui";

export const revalidate = 900;

export default async function CompaniesPage() {
  const dataRows = (await loadClassifiedListings()).filter(
    (row) => row.role_category !== "Other",
  );
  // Only the ranked companies can be opened, so only their listings are sent.
  const companies = topCounts(countBy(dataRows, (row) => row.raw.company), 50);
  const ranked = new Set(companies.map((company) => company.name));
  const packed = packListings(dataRows.filter((row) => ranked.has(row.raw.company || "")));

  return (
    <>
      <PageHeader title="Companies" eyebrow="Who's hiring and how often" />
      <CompanyLeaderboard companies={companies} packed={packed} />
    </>
  );
}
