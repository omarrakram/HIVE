import Link from "next/link";
import { Logo } from "@/components/brand/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-dvh flex-col">
      <div className="hex-grid pointer-events-none absolute inset-0 opacity-[0.045] [mask-image:radial-gradient(ellipse_at_center,black_20%,transparent_70%)]" />
      <header className="relative px-6 py-5">
        <Link href="/" aria-label="HIVE home">
          <Logo />
        </Link>
      </header>
      <main className="relative flex flex-1 items-center justify-center px-4 pb-16">{children}</main>
    </div>
  );
}
