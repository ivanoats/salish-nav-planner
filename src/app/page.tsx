import { connection } from "next/server";
import { loadDataset } from "@/adapters/inbound/next/load-dataset";
import { PlannerShell } from "@/components/layout/planner-shell";

export default async function Home() {
  // The dataset directory and the flags below are read per request.
  await connection();
  const { locations, edges, waypoints, passes, windZones, obstructions } = await loadDataset();

  return (
    <PlannerShell
      locations={locations}
      edges={edges}
      waypoints={waypoints}
      passes={passes}
      windZones={windZones}
      obstructions={obstructions}
      chartPmtilesUrl={process.env.NEXT_PUBLIC_CHART_PMTILES_URL}
      gpxExportEnabled={process.env.ENABLE_GPX_EXPORT === "1"}
    />
  );
}
