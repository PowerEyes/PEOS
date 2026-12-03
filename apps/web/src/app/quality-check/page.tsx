import { InfoPage } from "@/components/InfoPage";
export const metadata = { title: "Lens Quality Check", description: "How every pair of glasses is checked before it reaches you." };
export default function Page() {
  return <InfoPage title="Lens Quality Check" subtitle="Every order is inspected before dispatch" cta={{ label: "See our warranty", href: "/warranty" }}
    sections={[
      { heading: "What we check", items: ["Prescription power and axis against your approved prescription", "Optical centre and PD alignment", "Lens surface: scratches, coating defects and chips", "Frame fit, alignment, screws and nose pads", "Cleanliness and final packaging"] },
      { heading: "No quality sign-off, no delivery", body: "An order cannot be handed over until it has passed inspection, any lab work is complete and payment is settled. If something is wrong, it goes back for rework and is re-inspected." },
      { heading: "Something not right?", body: "If your glasses do not feel right, bring them in or contact us. Adaptation to new lenses can take a few days; if the issue continues we will re-check at no charge within the warranty terms." },
    ]} />;
}
