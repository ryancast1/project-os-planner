import { useEffect, useState } from "react";
import { localTrackingTime, TRACKING_DAY_START_HOUR } from "./localTrackingTime";

// Refresh open screens at local midnight and at the tracking boundary.
// Recheck when a suspended phone tab becomes visible or the device changes zone.
export function useTrackingDay() {
  const [day, setDay] = useState(() => localTrackingTime());
  useEffect(() => {
    let timer: number;
    function refresh() {
      window.clearTimeout(timer);
      const now = new Date();
      const next = localTrackingTime(now);
      setDay((prev) => prev.trackingDate === next.trackingDate && prev.localDate === next.localDate ? prev : next);
      const boundary = new Date(now);
      boundary.setHours(now.getHours() < TRACKING_DAY_START_HOUR ? TRACKING_DAY_START_HOUR : 24, 0, 0, 0);
      timer = window.setTimeout(refresh, Math.min(60_000, boundary.getTime() - now.getTime()));
    }
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  return { trackingDate: day.trackingDate, localDate: day.localDate };
}
