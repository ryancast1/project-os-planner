import type { Viewport } from "next";
import Manager from "./Manager";
import "./tidbyt.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#101114",
};
export const metadata = { title: "Tidbyt · Project OS" };

export default function Tidbyt() {
  return (
    <div className="tidbyt">
      <main>
        <Manager />
      </main>
    </div>
  );
}
