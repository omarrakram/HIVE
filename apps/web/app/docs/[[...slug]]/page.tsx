import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { isValidElement, type ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import { ArrowLeft } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/theme";
import { DOCS, findDoc, readDoc, resolveDocHref, slugifyHeading } from "@/lib/docs";
import { cn } from "@/lib/utils";

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return [{ slug: [] }, ...DOCS.map((d) => ({ slug: [d.slug] }))];
}

type Params = { params: Promise<{ slug?: string[] }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const doc = slug?.length ? findDoc(slug.join("/")) : undefined;
  return { title: doc ? `${doc.title} · HIVE docs` : "HIVE docs" };
}

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return "";
}

function components(file: string): Components {
  const heading =
    (Tag: "h1" | "h2" | "h3" | "h4") =>
    function Heading({ children }: { children?: ReactNode }) {
      const id = slugifyHeading(textOf(children));
      return (
        <Tag id={id} className="group scroll-mt-20">
          {children}
          {Tag !== "h1" ? (
            <a href={`#${id}`} aria-label="Link to this section" className="ml-2 text-muted-foreground no-underline opacity-0 group-hover:opacity-100">
              #
            </a>
          ) : null}
        </Tag>
      );
    };
  return {
    h1: heading("h1"),
    h2: heading("h2"),
    h3: heading("h3"),
    h4: heading("h4"),
    a({ href, children }) {
      const to = href ? resolveDocHref(file, href) : "#";
      if (to.startsWith("/")) return <Link href={to}>{children}</Link>;
      if (to.startsWith("#")) return <a href={to}>{children}</a>;
      return (
        <a href={to} target="_blank" rel="noopener noreferrer">
          {children}
        </a>
      );
    },
    table({ children }) {
      return (
        <div className="overflow-x-auto">
          <table>{children}</table>
        </div>
      );
    },
  };
}

export default async function DocsPage({ params }: Params) {
  const { slug } = await params;
  const key = slug?.join("/") ?? "";
  const doc = key ? findDoc(key) : undefined;
  if (key && !doc) notFound();
  const sections = [...new Set(DOCS.map((d) => d.section))];

  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-5">
          <div className="flex items-center gap-3">
            <Link href="/" aria-label="HIVE home">
              <Logo />
            </Link>
            <span className="text-sm text-muted-foreground">Docs</span>
          </div>
          <nav className="flex items-center gap-1 text-sm">
            <ThemeToggle />
            <Link href="/app" className="rounded-md px-3 py-1.5 text-muted-foreground hover:text-foreground">
              Open app
            </Link>
          </nav>
        </div>
      </header>
      <div className="mx-auto grid max-w-7xl gap-8 px-5 py-8 md:grid-cols-[220px_1fr]">
        <aside className="md:sticky md:top-20 md:h-[calc(100dvh-6rem)] md:overflow-y-auto">
          <nav className="grid gap-5 text-sm">
            {sections.map((section) => (
              <div key={section}>
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{section}</p>
                <ul className="grid gap-0.5">
                  {DOCS.filter((d) => d.section === section).map((d) => (
                    <li key={d.slug}>
                      <Link
                        href={`/docs/${d.slug}`}
                        aria-current={d.slug === doc?.slug ? "page" : undefined}
                        className={cn(
                          "block rounded-md px-2 py-1 text-muted-foreground hover:bg-surface-2 hover:text-foreground",
                          d.slug === doc?.slug && "bg-surface-2 font-medium text-honey",
                        )}
                      >
                        {d.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </aside>
        <main className="min-w-0">
          {doc ? (
            <article className="doc-prose">
              <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]} components={components(doc.file)}>
                {await readDoc(doc)}
              </ReactMarkdown>
            </article>
          ) : (
            <DocsHome sections={sections} />
          )}
          {doc ? (
            <p className="mt-12 border-t border-border pt-4 text-xs text-muted-foreground">
              <Link href="/docs" className="inline-flex items-center gap-1 hover:text-foreground">
                <ArrowLeft className="size-3" /> All docs
              </Link>
              <span className="mx-2">·</span>
              Source: <code>docs/{doc.file}</code>
            </p>
          ) : null}
        </main>
      </div>
    </div>
  );
}

function DocsHome({ sections }: { sections: string[] }) {
  return (
    <div className="max-w-3xl">
      <h1 className="text-3xl font-semibold tracking-tight">HIVE documentation</h1>
      <p className="mt-3 text-muted-foreground">
        HIVE is communication infrastructure, not intelligence: rooms where people and the AI assistants they already use work together. It never calls a
        paid model API. Start with <Link href="/docs/getting-started" className="text-honey hover:underline">Getting started</Link>, then connect your
        assistant.
      </p>
      <div className="mt-8 grid gap-6 sm:grid-cols-2">
        {sections.map((section) => (
          <div key={section} className="rounded-xl border border-border bg-surface p-5">
            <p className="text-sm font-semibold">{section}</p>
            <ul className="mt-2 grid gap-1 text-sm">
              {DOCS.filter((d) => d.section === section).map((d) => (
                <li key={d.slug}>
                  <Link href={`/docs/${d.slug}`} className="text-muted-foreground hover:text-honey">
                    {d.title}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}
