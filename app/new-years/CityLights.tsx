"use client";

import { useEffect, useRef } from "react";
import { animateRiver } from "./river";
import styles from "./city.module.css";

// Actual illuminated panes in queensboro.webp. Some rooms span two panes,
// with the horizontal distance to the second light in source pixels.
const windows = [
  [47, 663], [115, 620], [141, 676], [210, 678], [285, 740], [335, 659],
  [366, 767], [491, 717], [526, 703], [627, 784], [812, 751], [882, 737],
  [1018, 797], [1138, 763], [1380, 808], [1629, 771],
  [32, 686, 7], [109, 585, 5], [114, 684, 6], [139, 627, 8], [142, 685, 5],
  [95, 753, 7], [195, 626], [200, 687, 5], [216, 728, 5], [268, 722],
  [285, 793, 5], [349, 686, 6], [380, 729, 6], [403, 829, 8], [468, 693, 8],
  [531, 729, 8], [539, 666, 8], [648, 794, 4], [663, 734, 7], [770, 780, 5],
  [838, 763, 5], [878, 719, 4], [1003, 747, 4], [1019, 784, 5], [1057, 719, 5],
  [1081, 786, 6], [1113, 725, 4], [1155, 673, 4], [1156, 750, 5], [1292, 822, 8],
  [1373, 802, 7], [1410, 790, 8], [1606, 786, 4], [1645, 770, 6],
  [27, 659, 6], [29, 702, 6], [100, 675, 5], [128, 637, 4], [188, 741, 6],
  [216, 711, 4], [285, 757, 5], [286, 731, 5], [328, 686, 5], [347, 717, 6],
  [377, 708, 4], [427, 785, 7], [428, 738, 5], [484, 701, 6], [491, 737, 7],
  [535, 685, 4], [539, 777, 7], [625, 754, 7], [620, 769, 6], [657, 725, 7],
  [807, 800, 5], [787, 799, 4], [933, 729, 6], [1020, 724, 6], [1024, 734, 5],
  [1037, 791, 6], [1057, 774, 5], [1053, 749, 4], [1139, 730, 6], [1304, 801, 5],
  [1275, 808, 4], [1414, 803, 4], [1411, 815, 7], [1600, 762, 5], [1645, 798, 6],
];
// Dark pairs a floor above or below the lit panes. Switch these on together.
const darkRooms = [
  [42, 673, 4], [139, 603, 4], [139, 615, 4], [219, 620, 4], [219, 642, 6],
  [285, 705, 5], [335, 734, 5], [381, 738, 4], [438, 770, 6], [444, 787, 6],
  [525, 740, 5], [539, 755, 7], [789, 760, 4], [789, 771, 4], [943, 750, 4],
  [943, 760, 4], [1022, 752, 4], [1043, 779, 4], [1036, 769, 4], [1140, 751, 5],
  [1275, 823, 4], [1396, 795, 5], [1396, 806, 5], [1605, 743, 4], [1645, 782, 6],
];
const rooms = [...windows, ...darkRooms];
const beacons = [[131, 407], [1467, 493], [1541, 500], [1208, 673], [1245, 674]];

function position(x: number, y: number) {
  return { left: (x + 0.5) / 1672 * 100 + "%", top: (y + 0.5) / 941 * 100 + "%" };
}

export default function CityLights() {
  const layer = useRef<HTMLDivElement>(null);
  const river = useRef<HTMLCanvasElement>(null);
  const helicopter = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const city = layer.current!;
    const canvas = river.current!;
    const photo = new Image();
    let stop: (() => void) | undefined;
    let visible = false;
    function update() {
      if (visible && !document.hidden && photo.naturalWidth) {
        stop ??= animateRiver(canvas, photo);
      } else {
        stop?.();
        stop = undefined;
      }
    }
    function keydown(event: KeyboardEvent) {
      if (event.repeat || event.metaKey || event.altKey || event.ctrlKey) return;
      const key = event.key.toLowerCase();
      if (key === "l") city.hidden = !city.hidden;
      if (key === "h") {
        const flight = helicopter.current?.getAnimations()[0];
        if (flight) flight.currentTime = Number(flight.effect?.getTiming().delay ?? 0);
      }
    }
    // Also stops the river for reduced motion and alternate skyline previews.
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    observer.observe(city);
    photo.onload = update;
    photo.src = "/new-years/queensboro.webp";
    document.addEventListener("visibilitychange", update);
    window.addEventListener("keydown", keydown);
    return () => {
      stop?.();
      observer.disconnect();
      photo.onload = null;
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("keydown", keydown);
    };
  }, []);

  return (
    <div ref={layer} className={styles.city} aria-hidden="true">
      <canvas ref={river} width={1672} height={88} />
      {rooms.map(([x, y, gap], i) => (
        <i key={`${x}-${y}`} className={styles.window} data-lit={i >= windows.length || i % 3 === 1} style={{
          ...position(x, y),
          animationDuration: 33 + ((x * 13 + y) % 49) + "s",
          animationDelay: -(y * 1.73 + x) + "s",
        }}>
          {gap && <span style={{ left: gap * 100 / 1672 + "cqw" }} />}
        </i>
      ))}
      {beacons.map(([x, y], i) => (
        <i key={x} className={styles.beacon} style={{
          ...position(x, y), animationDuration: i ? "2.1s" : "2.85s",
        }} />
      ))}
      {[1, 2.4, 5, 6.1, 8, 10.6, 12.4, 13.7, 16, 18.8, 20, 21.3].map(delay => (
        <i key={delay} className={styles.headlights} style={{ animationDelay: -delay + "s" }} />
      ))}
      {[0.4, 2, 4.2, 5.7, 9, 10.3, 13, 15.6, 17, 20, 22.8, 24.2].map(delay => (
        <i key={delay} className={styles.taillights} style={{ animationDelay: -delay + "s" }} />
      ))}
      <div className={styles.flightPath}>
        <div className={styles.helicopter} ref={helicopter}>
          <span /><span /><span />
        </div>
      </div>
    </div>
  );
}
