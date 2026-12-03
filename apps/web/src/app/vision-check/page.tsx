import { InfoPage } from "@/components/InfoPage";
export const metadata = { title: "Vision Check", description: "A quick screening to help you decide whether to book a full eye examination." };
export default function Page() {
  return <InfoPage title="Vision Check" subtitle="A quick screening — not a diagnosis" cta={{ label: "Book a full eye test", href: "/eye-test" }}
    disclaimer="This is a general screening aid. It cannot diagnose any eye condition and does not replace a comprehensive eye examination by a qualified optometrist or ophthalmologist. If you have sudden vision loss, eye pain, flashes or floaters, see a doctor immediately."
    sections={[
      { heading: "When to get your eyes checked", items: ["Headaches or tired eyes after reading or screen use", "Squinting, or holding things closer or further to see clearly", "Difficulty seeing at night or while driving", "Children who sit very close to the TV or struggle in class", "It has been more than a year since your last test (every 6–12 months if you wear lenses)"] },
      { heading: "What happens at a full eye examination", body: "Our optometrist measures your vision, checks eye health and writes your prescription. You receive a signed prescription you can use anywhere. Eye tests at our stores are available by appointment and walk-in." },
      { heading: "Your data", body: "Anything you share is used only to help with your visit. See our privacy policy for how your information is handled." },
    ]} />;
}
