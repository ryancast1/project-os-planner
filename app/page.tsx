import Image from "next/image";
import Link from "next/link";
import CalendarIcon from "./CalendarIcon";
import styles from "./launcher.module.css";

const apps = [
  { href: "/planner", title: "Planner", icon: "planner.png" },
  { href: "/situation", title: "Terminal", icon: "situation.png" },
  { href: "/weather", title: "Weather", icon: "weather.svg" },
  { href: "/calendar", title: "Calendar" },
  { href: "/workout-tracker", title: "Gym", icon: "workout.png" },
  { href: "/running", title: "Running", icon: "running.png" },
  { href: "/vice", title: "Vices", icon: "vice.png" },
  { href: "/trich", title: "Trich", icon: "trich.png" },
  { href: "/movie-tracker", title: "Movies", icon: "movie.png" },
  { href: "/books", title: "Books", icon: "book-v2.png" },
  { href: "/tidbyt", title: "Tidbyt", icon: "tidbyt-wide.png" },
  { href: "/packing", title: "Packing", icon: "packing.png" },
  { href: "/sex-log", title: "Sex Log", icon: "sex-log.svg" },
  { href: "/sick", title: "Sick Log", icon: "sick.png" },
  { href: "/cc", title: "CC", icon: "cc.png" },
  { href: "/database", title: "Database", icon: "database.png" },
  { href: "/new-years", title: "New Year’s", icon: "new-years.svg" },
];

export default function HomePage() {
  return (
    <main className={styles.launcher}>
      <div className={styles.content}>
        <h1>RyanOS</h1>
        <nav aria-label="Apps" className={styles.grid}>
          {apps.map(({ href, title, icon }) => (
            <Link key={href} href={href} aria-label={title} className={styles.app}>
              <span
                className={href === "/tidbyt" ? `${styles.icon} ${styles.tidbyt}` : styles.icon}
                aria-hidden="true"
              >
                {icon ? (
                  <Image src={`/icons/${icon}`} alt="" fill sizes="106px" loading="eager" />
                ) : (
                  <CalendarIcon />
                )}
              </span>
            </Link>
          ))}
        </nav>
      </div>
    </main>
  );
}
