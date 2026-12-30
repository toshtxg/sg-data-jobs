import { loadClassifiedListings } from "@/lib/data";
import { uniqueSkills } from "@/lib/market";
import { packListings } from "@/lib/packed-listings";
import { JobsForYou } from "@/components/jobs-for-you";
import { PageHeader } from "@/components/ui";

export const revalidate = 900;

export default async function JobsForYouPage() {
  const listings = await loadClassifiedListings();
  // Matching skips "Other" roles, so they are not sent to the browser.
  const packed = packListings(listings.filter((row) => row.role_category !== "Other"));
  return (
    <>
      <PageHeader title="Jobs For You" eyebrow="Skill match ranking" />
      <JobsForYou packed={packed} skillOptions={uniqueSkills(listings).slice(0, 18)} />
    </>
  );
}
