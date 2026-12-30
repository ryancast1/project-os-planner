import Image from "next/image";
import { useLayoutEffect, useRef } from "react";
import { bulletinRenderer, headlineAt, portraitFrame, standingsAt } from "./bulletinRenderer";
import { bulletinDuration } from "./clock";
import styles from "./new-years.module.css";

export default function Bulletin({ start }: { start: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const portrait = useRef<HTMLImageElement>(null);

  useLayoutEffect(() => {
    const surface = canvas.current!;
    const photo = portrait.current!;
    const context = surface.getContext("2d");
    if (!context) return;
    const draw = bulletinRenderer(context);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let animation = 0;
    let lastFrame = -1;
    let usePhoto: boolean | undefined;

    function paint() {
      const elapsed = Date.now() - start;
      // Use the show clock rather than counting frames. A wake or dropped frame
      // must never extend the bulletin past its scheduled end.
      const frame = Math.floor((elapsed * 30) / 1000);
      if (frame !== lastFrame) {
        const remaining = bulletinDuration - elapsed;
        if (remaining <= 0) {
          photo.hidden = true;
          surface.style.opacity = "0";
          return;
        }
        // Fade the whole composite together so the type and background leave as one.
        const exit = reduced.matches ? 0 : Math.max(0, 1 - remaining / 520);
        surface.style.opacity = String(1 - exit * (2 - exit));
        surface.style.transform = exit ? `translateY(${exit * 5}%)` : "";
        const seconds = elapsed / 1000;
        // Decide once at the reveal so a late download can't shift the headline.
        if (seconds >= headlineAt && usePhoto === undefined) {
          usePhoto = photo.complete && photo.naturalWidth > 0;
        }
        photo.hidden = !usePhoto || seconds >= standingsAt;
        draw(seconds, reduced.matches, usePhoto);
        lastFrame = frame;
      }
      if (elapsed < bulletinDuration) animation = requestAnimationFrame(paint);
    }

    paint();
    return () => cancelAnimationFrame(animation);
  }, [start]);

  return (
    <>
      {/* US Federal Reserve, public domain. commons.wikimedia.org/wiki/File:Ben_Bernanke_official_portrait.jpg */}
      <Image
        ref={portrait}
        hidden
        unoptimized
        loading="eager"
        src="/new-years/bernanke.jpg"
        alt="Ben Bernanke"
        width={800}
        height={1000}
        style={{
          position: "absolute",
          left: `${(portraitFrame.x / 1920) * 100}%`,
          top: `${(portraitFrame.y / 1080) * 100}%`,
          width: `${(portraitFrame.width / 1920) * 100}%`,
          height: `${(portraitFrame.height / 1080) * 100}%`,
          objectFit: "cover",
        }}
      />
      <canvas
        ref={canvas}
        className={styles.bulletin}
        width={1920}
        height={1080}
        role="img"
        aria-label="CDD News parody. In a fictional draft result, Ryan takes the lead on the age tiebreaker."
      />
    </>
  );
}
