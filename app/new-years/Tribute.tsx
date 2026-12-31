import Image from "next/image";
import { memo, type CSSProperties } from "react";
import { preload } from "react-dom";
import { photoPath, pickLabel, portraits, portraitTime, type Slide } from "./memoriam";
import styles from "./memoriam.module.css";

function Rule() {
  return (
    <svg className={styles.rule} viewBox="0 0 320 20" fill="currentColor" aria-hidden="true">
      <path d="M0 10l143-.8v1.6zm320 0-143-.8v1.6zM160 0q1 9 10 10-9 1-10 10-1-9-10-10 9-1 10-10Z" />
      <circle cx="145" cy="10" r="1.6" /><circle cx="175" cy="10" r="1.6" />
    </svg>
  );
}

export default memo(function Tribute({ slide }: { slide: Slide }) {
  // Only download the stills and type when the host arms this feature.
  if (slide === "preload") {
    for (const style of ["normal", "italic"]) {
      preload("/new-years/memoriam/" + style + ".woff2", { as: "font", type: "font/woff2", crossOrigin: "anonymous" });
    }
    for (const { name } of portraits) preload(photoPath(name), { as: "image" });
    return null;
  }

  const person = typeof slide === "number" ? portraits[slide] : null;
  return (
    <section
      className={styles.tribute}
      aria-label="2026 Celebrity Death Draft • In Memoriam"
      data-last={slide === portraits.length - 1}
      style={{ "--portrait-time": `${portraitTime}ms` } as CSSProperties}
    >
      <a href="/new-years/memoriam/credits.txt" className="sr-only" tabIndex={-1}>Photo credits and licenses</a>
      {person ? (
        <figure key={person.pick} className={styles.portrait}>
          <div className={styles.photo}>
            <Image
              fill unoptimized loading="eager"
              src={photoPath(person.name)} alt=""
              style={{ objectPosition: `center ${person.cropY ?? 4}%` }}
            />
          </div>
          <figcaption className={styles.caption}>
            <header className={styles.kicker}>In Memoriam <span>·</span> 2026</header>
            <Rule />
            <h2>{person.name}</h2>
            <p className={styles.age}>Age {person.age}</p>
            <div className={styles.credit}>
              <p>Drafted by <strong>{person.player}</strong></p>
              <p className={styles.kicker}>{pickLabel(person)}</p>
            </div>
          </figcaption>
        </figure>
      ) : (
        <div className={styles.slate}>
          <p className={styles.kicker}>Celebrity Death Draft</p>
          <Rule />
          <h2>In Memoriam</h2>
          <p className={styles.year}>2026</p>
        </div>
      )}
    </section>
  );
});
