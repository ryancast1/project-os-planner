import { ranges, type HomeData } from "../../lib/home";

export const metrics = [
  { name: "Temperature", color: "#ff9972", unit: "°F", digits: 1, icon: "M14 13.5V5a3 3 0 0 0-6 0v8.5a5 5 0 1 0 6 0ZM11 17.5V8m6-3h2m-2 4h1" },
  { name: "Humidity", color: "#66c6ff", unit: "%", digits: 0, icon: "M12 2C10 6 4.5 11 4.5 15a7.5 7.5 0 0 0 15 0C19.5 11 14 6 12 2Zm-4 13a4 4 0 0 0 3 4" },
  { name: "Pressure", color: "#b3a0ff", unit: "hPa", digits: 1, icon: "M3.5 18a9.5 9.5 0 1 1 17 0H3.5Zm8.5-4 4-5M6 13h1m10 0h1M12 6v1M7 8l1 1" },
  { name: "CO₂", color: "#62d7b3", unit: "ppm", digits: 0, icon: "M2 12h16a3.5 3.5 0 1 0-3.5-3.5M3 8h5a2.5 2.5 0 1 0-2.5-2.5M5 16h10a3 3 0 1 1-3 3" },
];

export function displayValue(value: number, index: number, fahrenheit: boolean) {
  return index === 0 && fahrenheit ? value * 1.8 + 32 : value;
}

export function chartReadings(data: HomeData, index: number, fahrenheit: boolean) {
  const daily = ranges[data.range].scale === "1day";
  return data.points.flatMap(({ time, values }) => {
    const low = values[daily ? index * 2 : index];
    const high = daily ? values[index * 2 + 1] : low;
    if (low == null || high == null) return [];
    return [{ time, low: displayValue(low, index, fahrenheit), high: displayValue(high, index, fahrenheit) }];
  });
}
