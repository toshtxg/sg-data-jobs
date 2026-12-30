import { loadClassifiedListings } from "@/lib/data";
import { packListings } from "@/lib/packed-listings";
import { JobExplorer } from "@/components/job-explorer";
import { PageHeader } from "@/components/ui";

export const revalidate = 900;

export default async function JobsPage() {
  const packed = packListings(await loadClassifiedListings());
  return (
    <>
      <PageHeader title="Job Explorer" eyebrow="Search and export" />
      <JobExplorer packed={packed} />
    </>
  );
}
