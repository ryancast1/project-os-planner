import Link from "next/link";

export default function HomeLink() {
  return (
    <Link href="/" className="inline-flex min-h-11 items-center gap-1 pr-3 text-sm font-medium text-white/80 hover:text-white">
      <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="m14 5-7 7 7 7" />
      </svg>
      Home
    </Link>
  );
}
