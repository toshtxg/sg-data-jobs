import { loadClassifiedListings } from "@/lib/data";
import { buildLearningRoadmaps } from "@/lib/market";
import { LearningRoadmap } from "@/components/learning-roadmap";
import { PageHeader } from "@/components/ui";

export const revalidate = 900;

export default async function LearningRoadmapPage() {
  const roadmaps = buildLearningRoadmaps(await loadClassifiedListings());
  return (
    <>
      <PageHeader title="Learning Roadmap" eyebrow="Skill sequence by role and seniority" />
      <LearningRoadmap roadmaps={roadmaps} />
    </>
  );
}
