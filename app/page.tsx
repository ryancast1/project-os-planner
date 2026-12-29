import Link from "next/link";
import Image from "next/image";

export default function HomePage() {
  const iconTiles: { href: string; title: string; icon: string }[] = [
    { href: "/planner", title: "Planner", icon: "/icons/planner.png" },
    { href: "/situation", title: "Situation", icon: "/icons/situation.png" },
    { href: "/workout-tracker", title: "Gym", icon: "/icons/workout.png" },
    { href: "/running", title: "Running", icon: "/icons/running.png" },
    { href: "/movie-tracker", title: "Movies", icon: "/icons/movie.png" },
    { href: "/books", title: "Books", icon: "/icons/book-v2.png" },
    { href: "/vice", title: "Vices", icon: "/icons/vice.png" },
    { href: "/trich", title: "Trich Tracker", icon: "/icons/trich.png" },
    { href: "/tidbyt", title: "Tidbyt", icon: "/icons/tidbyt-wide.png" },
    { href: "/home", title: "Home", icon: "/icons/home.svg" },
    { href: "/packing", title: "Packing", icon: "/icons/packing.png" },
    { href: "/sick", title: "Sick Log", icon: "/icons/sick.png" },
    { href: "/cc", title: "CC", icon: "/icons/cc.png" },
    { href: "/database", title: "Database", icon: "/icons/database.png" },
  ];

  return (
    <main className="min-h-dvh p-6">
      <div className="mx-auto max-w-md">
        <div className="mt-2">
          {/* 2-column grid of all apps */}
          <div className="grid grid-cols-2 gap-x-4 gap-y-6 px-4 justify-items-center">
            {iconTiles.map((t) => (
              <Link
                key={t.href}
                href={t.href}
                className="relative w-36 aspect-square overflow-hidden rounded-3xl bg-neutral-900 shadow-sm transition active:scale-[0.99]"
                aria-label={t.title}
                title={t.title}
              >
                <span className="sr-only">{t.title}</span>
                <div className="absolute inset-0 p-3">
                  <Image
                    src={t.icon}
                    alt=""
                    fill
                    sizes="(max-width: 768px) 50vw, 240px"
                    className="object-contain"
                    priority
                  />
                </div>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
