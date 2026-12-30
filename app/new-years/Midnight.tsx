import { useEffect, useRef } from "react";
import { playMidnight } from "./midnightShow";
import styles from "./midnight.module.css";

export default function Midnight({ midnightAt, remaining }: { midnightAt: number; remaining: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    // Defer warm-up to avoid creating duplicate GPU resources in Strict Mode.
    const surface = canvas.current!;
    let stop: (() => void) | undefined;
    const frame = requestAnimationFrame(() => {
      stop = playMidnight(surface, midnightAt);
    });
    return () => {
      cancelAnimationFrame(frame);
      stop?.();
    };
  }, [midnightAt]);

  return (
    <canvas
      ref={canvas}
      width={1920}
      height={1080}
      className={styles.stage}
      aria-hidden={remaining > 60}
      role={remaining ? "timer" : "img"}
      aria-label={remaining ? remaining + " seconds to midnight" : "Happy New Year 2027"}
    />
  );
}
