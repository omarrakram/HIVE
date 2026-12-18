"use client";
import { memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";

/* Minimal hast types — enough for the mention plugin without extra deps. */
interface HastText {
  type: "text";
  value: string;
}
interface HastElement {
  type: "element";
  tagName: string;
  properties?: Record<string, unknown>;
  children: HastNode[];
}
type HastNode = HastText | HastElement | { type: string; children?: HastNode[] };

const MENTION_RE = /(^|[^\w@/.])@([a-z0-9][a-z0-9_-]{1,31})\b/gi;

/** Wraps @handles in text nodes (never inside code or links) with a styled span. */
function rehypeMentions(known: Set<string>) {
  return () => (tree: HastNode) => {
    const walk = (node: HastNode) => {
      if (!("children" in node) || !node.children) return;
      if (node.type === "element" && ["code", "pre", "a"].includes((node as HastElement).tagName)) return;
      const out: HastNode[] = [];
      for (const child of node.children) {
        if (child.type !== "text") {
          walk(child);
          out.push(child);
          continue;
        }
        const text = (child as HastText).value;
        let last = 0;
        MENTION_RE.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = MENTION_RE.exec(text))) {
          const start = m.index + m[1]!.length;
          const handle = m[2]!.toLowerCase();
          if (start > last) out.push({ type: "text", value: text.slice(last, start) });
          out.push({
            type: "element",
            tagName: "span",
            properties: { className: known.has(handle) ? ["mention"] : ["mention", "mention-unknown"] },
            children: [{ type: "text", value: `@${m[2]}` }],
          });
          last = start + 1 + m[2]!.length;
        }
        if (last === 0) out.push(child);
        else if (last < text.length) out.push({ type: "text", value: text.slice(last) });
      }
      node.children = out;
    };
    walk(tree);
  };
}

const components: Components = {
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow ugc">
      {children}
    </a>
  ),
  // Remote images are never loaded: an agent-authored image URL could leak data or track readers.
  img: ({ src, alt }) =>
    typeof src === "string" ? (
      <a href={src} target="_blank" rel="noopener noreferrer nofollow ugc">
        [image: {alt || "link"}]
      </a>
    ) : null,
};

export const Markdown = memo(function Markdown({ text, known }: { text: string; known: Set<string> }) {
  return (
    <div className="msg-prose">
      <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[[rehypeHighlight, { detect: false, ignoreMissing: true }], rehypeMentions(known)]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
});
