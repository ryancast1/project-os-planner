"use client";

import { useSyncExternalStore } from "react";
import styles from "./launcher.module.css";

function subscribe(refresh: () => void) {
  const timer = window.setInterval(refresh, 60_000);
  document.addEventListener("visibilitychange", refresh);
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", refresh);
  };
}

// Use the device's calendar day, even when the launcher was prerendered earlier.
const today = () => new Date().setHours(0, 0, 0, 0);

export default function CalendarIcon() {
  const day = useSyncExternalStore(subscribe, today, () => null);
  const date = day === null ? null : new Date(day);
  return (
    <span className={styles.calendar}>
      {date && (
        <>
          <span>{date.toLocaleDateString("en-US", { weekday: "short" })}</span>
          {date.getDate()}
        </>
      )}
    </span>
  );
}
