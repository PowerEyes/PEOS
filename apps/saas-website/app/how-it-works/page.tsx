import { MarketingPage } from "@/components/MarketingPage";
export const metadata = { title: "How it works", description: "From sign-up to your first bill in an afternoon." };
export default function Page() {
  return <MarketingPage title="From sign-up to first bill" lead="Most shops are billing the same day."
    blocks={[
      { heading: "1. Create your account", body: "Sign up with your email and verify it. No card needed for the trial." },
      { heading: "2. Set up your business", body: "Add your shop name, GSTIN and first branch. Invite staff and choose their roles." },
      { heading: "3. Add stock and customers", body: "Import or add frames, lenses and customers. Record opening stock per branch." },
      { heading: "4. Start selling", body: "Take eye-test details, create orders, send lab work to the workshop and hand over when paid." },
    ]} />;
}
