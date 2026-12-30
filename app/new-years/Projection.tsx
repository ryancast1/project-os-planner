import { useState, type CSSProperties } from "react";
import styles from "./projection.module.css";

// The intro is clock-aligned, including when loading or waking partway through.
function Opening({ elapsed }: { elapsed: number }) {
  const [offset] = useState(elapsed);
  return (
    <div className={styles.opening} style={{ "--seek": `-${offset}ms` } as CSSProperties}>
      <div className={styles.studio} aria-hidden="true">
        <div className={styles.orbit}><i /><i /><i /></div>
        <div className={styles.globe}>
          <svg viewBox="0 0 200 200" fill="none" stroke="currentColor" strokeWidth=".32">
            <circle cx="100" cy="100" r="99" />
            {[16, 32, 47, 60, 72, 82, 90, 96].map(r => <ellipse key={r} cx="100" cy="100" rx={r} ry="99" />)}
            {Array.from({ length: 19 }, (_, i) => {
              const y = 10 + 10 * i;
              const radius = Math.sqrt(99 ** 2 - (100 - y) ** 2);
              return <path key={i} d={`M${100 - radius} ${y}h${radius * 2}`} />;
            })}
          </svg>
        </div>
      </div>
      <div className={styles.title}>
        <div className={styles.network}><b>CDD</b> NEWS</div>
        <div className={styles.word}>PROJECTION</div>
        <div className={styles.beam} />
      </div>
      <div className={styles.wipe} aria-hidden="true" />
    </div>
  );
}

export default function Projection({ visible, launchMs }: { visible: boolean; launchMs: number | null }) {
  const reveal = launchMs !== null && launchMs < 12_000;
  return (
    <>
      <section
        className={styles.winner}
        aria-hidden={!visible || (launchMs !== null && launchMs < 5000)}
        data-reveal={reveal}
      >
        <div className={styles.panel}>
          <header>
            <span><b>CDD</b> NEWS</span>
            <h2>2026 Celebrity Death Draft</h2>
          </header>
          <div className={styles.result}>
          <div className={styles.portrait} role="img" aria-label="Stephan" />
            <div className={styles.copy}>
              <div className={styles.label}>
                <svg viewBox="0 0 48 48" fill="none" aria-hidden="true">
                  <rect x="4" y="7" width="36" height="36" stroke="currentColor" strokeWidth="3" />
                  <path pathLength="1" d="M10 22L20 33L46 4" stroke="currentColor" strokeWidth="7" />
                </svg>
                Projected winner
              </div>
              <strong>Stephan</strong>
              <p>Pending announcements of pre-midnight deaths</p>
            </div>
          </div>
          <footer>
            <b>Draft history</b>
            <span>Stephan would be the oldest ever winner of the Celebrity Death Draft.</span>
          </footer>
        </div>
      </section>
      {launchMs !== null && launchMs < 7000 && <Opening elapsed={launchMs} />}
    </>
  );
}
