"use client";

import { useState } from "react";
import { ROLE_SCOPES, type RoleInsightsData } from "@/lib/market";
import { HorizontalBars, MatrixHeatmap, VerticalBars } from "@/components/charts";
import { EmptyState, Panel, SectionTitle } from "@/components/ui";

export function RoleInsights({ insights }: { insights: Record<string, RoleInsightsData> }) {
  const [scope, setScope] = useState(ROLE_SCOPES[0]);
  const { roleBars, skillBars, seniorityMatrix, roleMatrixSkills, roleMatrix } = insights[scope];

  return (
    <div className="space-y-4">
      <Panel>
        <label className="block max-w-sm text-sm">
          <span className="text-muted">Role focus</span>
          <select value={scope} onChange={(event) => setScope(event.target.value)} className="mt-1 h-10 w-full rounded-md border border-line bg-panel-strong px-3 text-foreground outline-none focus:border-accent">
            {ROLE_SCOPES.map((item) => <option key={item}>{item}</option>)}
          </select>
        </label>
      </Panel>
      <div className="grid gap-4 xl:grid-cols-2">
        <Panel>
          <SectionTitle>Listings By Role</SectionTitle>
          {roleBars.length ? <HorizontalBars data={roleBars} /> : <EmptyState>No role data.</EmptyState>}
        </Panel>
        <Panel>
          <SectionTitle>Top Skills</SectionTitle>
          {skillBars.length ? <VerticalBars data={skillBars} /> : <EmptyState>No skill data.</EmptyState>}
        </Panel>
      </div>
      <Panel>
        <SectionTitle>Skill Progression By Seniority</SectionTitle>
        {seniorityMatrix.length ? <MatrixHeatmap rows={seniorityMatrix} /> : <EmptyState>No seniority data available.</EmptyState>}
      </Panel>
      <Panel>
        <SectionTitle>Skills By Role</SectionTitle>
        <div className="overflow-x-auto">
          <table className="min-w-full border-separate border-spacing-1 text-sm">
            <thead>
              <tr>
                <th className="sticky left-0 bg-panel px-2 py-2 text-left text-muted">Role</th>
                {roleMatrixSkills.map((skill) => <th key={skill} className="min-w-24 px-2 py-2 text-left text-muted">{skill}</th>)}
              </tr>
            </thead>
            <tbody>
              {roleMatrix.map((row) => (
                <tr key={row.role}>
                  <td className="sticky left-0 bg-panel px-2 py-2 text-foreground">{row.role}</td>
                  {row.counts.map((count, index) => {
                    const pct = row.total ? Math.round((count / row.total) * 100) : 0;
                    return (
                      <td key={roleMatrixSkills[index]} className="px-1 py-1">
                        <div className="rounded-md px-2 py-2 text-xs" style={{ background: `rgba(245,158,11,${Math.max(pct, 6) / 100})` }}>{pct}%</div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
