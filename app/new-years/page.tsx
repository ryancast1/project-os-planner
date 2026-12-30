import type { Metadata } from "next";
import CityLights from "./CityLights";
import Countdown from "./Countdown";
import styles from "./new-years.module.css";

export const metadata: Metadata = { title: "2027 · New York" };

function Ornament() {
  return (
    <svg viewBox="0 0 258 44" fill="currentColor">
      <path d="M0 22 214 21v2zm66-5 139-1v1zm0 10 139 1v-1z" />
      <path d="M229 0c1 17 3 20 20 22-17 2-19 5-20 22-1-17-3-20-20-22 17-2 19-5 20-22Z" />
    </svg>
  );
}

function createStars() {
  let seed = 2027;
  function random() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  return Array.from({ length: 148 }, () => ({
    left: random() * 100 + "%",
    top: random() * 100 + "%",
    width: (0.09 + Math.pow(random(), 3) * 0.29) + "vmin",
    animationDelay: -random() * 10 + "s",
    animationDuration: (3.6 + random() * 7) + "s",
  }));
}

const stars = createStars();

function NightSky() {
  return (
    <div id="midtown" className={styles.sky} aria-hidden="true">
      {stars.map((style, index) => <i key={index} style={style} />)}
    </div>
  );
}

export default function NewYearsPage() {
  return (
    <main id="original" className={styles.scene}>
      <NightSky />
      <CityLights />
      <Countdown>
        <h1 className={styles.year}>
          <Ornament />
          <span>2027</span>
          <Ornament />
        </h1>
      </Countdown>
    </main>
  );
}
