import { requirePlatform } from "@/lib/platform-guard";
import { NewPlanForm } from "./form";

export default async function NewPlanPage() {
  await requirePlatform();
  return <NewPlanForm />;
}
