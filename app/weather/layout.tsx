import WeatherTabs from "./WeatherTabs";

export const metadata = { title: "Weather" };

export default function WeatherLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex h-dvh flex-col bg-[#0c1016] text-white">
      <div className="min-h-0 flex-1">{children}</div>
      <WeatherTabs />
    </div>
  );
}
