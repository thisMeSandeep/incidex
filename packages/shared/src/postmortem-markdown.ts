// The postmortem as a Markdown file (step 8.2). Reads the shared document itself, so the browser
// can export exactly what is on the page, also what is not saved yet.
//
// Yjs types are described here, not imported: this package does not depend on Yjs, and what it
// reads can hold anything a client wrote. An unknown block keeps its text, an unknown mark is
// dropped, and text that looks like Markdown or HTML is escaped, so it stays the text it was.
import {
  AI_GENERATED_MARK,
  POSTMORTEM_SECTIONS,
  type PostmortemField,
} from "./index";

interface Fragment {
  toArray(): unknown[];
}
interface TextNode {
  toDelta(): { insert?: unknown; attributes?: Record<string, unknown> }[];
}
interface ElementNode extends Fragment {
  nodeName: string;
  getAttributes(): Record<string, unknown>;
}

const isText = (node: unknown): node is TextNode =>
  typeof (node as TextNode | null)?.toDelta === "function";
const isElement = (node: unknown): node is ElementNode =>
  typeof (node as ElementNode | null)?.nodeName === "string" &&
  typeof (node as ElementNode).toArray === "function";

export interface PostmortemFacts {
  title: string;
  severity: string;
  /** In words, as the page shows it. */
  status: string;
  startedAt: Date;
  resolvedAt: Date | null;
  /** How long it took, in words. */
  duration: string | null;
}

export function postmortemMarkdown(
  facts: PostmortemFacts,
  section: (field: PostmortemField) => Fragment,
): string {
  const lines = [
    `- **Severity:** ${escapeText(facts.severity)}`,
    `- **Status:** ${escapeText(facts.status)}`,
    `- **Started:** ${utc(facts.startedAt)}`,
    ...(facts.resolvedAt
      ? [
          `- **Resolved:** ${utc(facts.resolvedAt)}${facts.duration ? ` (after ${facts.duration})` : ""}`,
        ]
      : []),
  ];
  const parts = [
    `# Postmortem: ${escapeText(facts.title.replace(/\s+/g, " ").trim())}`,
    lines.join("\n"),
  ];
  return `${[...parts, postmortemBody(section)].join("\n\n")}\n`;
}

/**
 * The sections alone. Two documents that read the same give the same text, so this also tells
 * whether the saved or the published postmortem is what a page shows.
 */
export function postmortemBody(
  section: (field: PostmortemField) => Fragment,
): string {
  const parts: string[] = [];
  for (const { field, title } of POSTMORTEM_SECTIONS) {
    const content = section(field);
    const text = blocks(content.toArray());
    parts.push(`## ${title}`);
    // The page labels such text; a file without the label would pass it off as checked.
    if (hasAiText(content)) {
      parts.push("*Contains text written by AI that nobody has checked yet.*");
    }
    parts.push(text || "*Nothing written.*");
  }
  return parts.join("\n\n");
}

/** "postmortem-2026-12-30-checkout-returns-500.md". Letters of any script stay. */
export function postmortemFileName(title: string, startedAt: Date): string {
  const words = [
    ...title
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
      .replace(/^-+/, ""),
  ]
    .slice(0, 60)
    .join("")
    .replace(/-+$/, "");
  const day = startedAt.toISOString().slice(0, 10);
  return `postmortem-${day}${words && `-${words}`}.md`;
}

/** One zone for everyone who reads the file. */
const utc = (date: Date) =>
  `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;

function hasAiText(node: unknown): boolean {
  if (isText(node)) {
    return node
      .toDelta()
      .some(
        ({ insert, attributes }) =>
          typeof insert === "string" &&
          insert.trim() !== "" &&
          attributes?.[AI_GENERATED_MARK],
      );
  }
  return (node as Fragment).toArray?.().some(hasAiText) ?? false;
}

// --- Blocks --------------------------------------------------------------------------------------

const isInline = (node: unknown) =>
  isText(node) || (isElement(node) && node.nodeName === "hardBreak");

function blocks(nodes: unknown[], inItem = false): string {
  let result = "";
  for (const node of nodes) {
    const text = block(node);
    if (!text) continue;
    // A list right under its item's text, without the blank line that would spread the list out.
    const tight = inItem && isElement(node) && node.nodeName === "bulletList";
    result += `${result && (tight ? "\n" : "\n\n")}${text}`;
  }
  return result;
}

function block(node: unknown): string {
  if (isText(node)) return paragraph([node]);
  if (!isElement(node)) return "";
  const children = node.toArray();
  switch (node.nodeName) {
    case "heading": {
      // Below the section's own heading (##).
      const level = Number(node.getAttributes().level) || 1;
      const text = paragraph(children)
        .replace(/\\?\n/g, " ")
        // A "#" at the end would count as decoration.
        .replace(/ (#+)$/, " \\$1");
      return (
        text && `${"#".repeat(Math.min(6, Math.max(1, level) + 2))} ${text}`
      );
    }
    case "bulletList":
      return children
        .map((item) => listItem(item, "- "))
        .filter(Boolean)
        .join("\n");
    case "orderedList": {
      const start = Number(node.getAttributes().start ?? 1);
      const first = Number.isInteger(start) && start >= 0 ? start : 1;
      return children
        .map((item, i) => listItem(item, `${first + i}. `))
        .filter(Boolean)
        .join("\n");
    }
    case "blockquote":
      return prefixed(blocks(children), "> ", "> ");
    case "codeBlock":
      return codeBlock(plain(node), node.getAttributes().language);
    case "horizontalRule":
      return "---";
    default:
      return children.some(isInline) ? paragraph(children) : blocks(children);
  }
}

function listItem(item: unknown, marker: string): string {
  const text = isElement(item) ? blocks(item.toArray(), true) : block(item);
  // What belongs to the item starts below its text, not below its marker.
  return prefixed(text, marker, " ".repeat(marker.length)).trimEnd();
}

const prefixed = (text: string, first: string, others: string) =>
  text === ""
    ? ""
    : text
        .split("\n")
        .map((line, i) => `${i === 0 ? first : others}${line}`.trimEnd())
        .join("\n");

function plain(node: unknown): string {
  if (isText(node)) {
    return node
      .toDelta()
      .map(({ insert }) => (typeof insert === "string" ? insert : ""))
      .join("");
  }
  if (!isElement(node)) return "";
  if (node.nodeName === "hardBreak") return "\n";
  return node.toArray().map(plain).join("");
}

function codeBlock(code: string, language: unknown): string {
  const fence = "`".repeat(Math.max(3, longestBackticks(code) + 1));
  const name =
    typeof language === "string" && /^[\w+#.-]+$/.test(language)
      ? language
      : "";
  return `${fence}${name}\n${code}\n${fence}`;
}

const longestBackticks = (text: string) =>
  Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));

// --- Text ----------------------------------------------------------------------------------------

/** Outside in: when two marks cover the same text, the first one here is the outer one. */
const MARKS = ["link", "bold", "italic", "strike", "code"] as const;
type MarkName = (typeof MARKS)[number];

interface Run {
  text: string;
  marks: Partial<Record<MarkName, string>>;
}

function paragraph(nodes: unknown[]): string {
  const runs: Run[] = nodes.flatMap((node) => {
    if (isText(node)) {
      return node.toDelta().flatMap(({ insert, attributes = {} }) =>
        typeof insert === "string" && insert
          ? [
              {
                text: insert.replace(/[\r\n]+/g, " "),
                marks: marksOf(attributes),
              },
            ]
          : [],
      );
    }
    // "\n" stands for a line break from here on: the text itself holds none.
    return isElement(node) && node.nodeName === "hardBreak"
      ? [{ text: "\n", marks: {} }]
      : [{ text: plain(node).replace(/[\r\n]+/g, " "), marks: {} }];
  });
  return (
    inline(runs, [...MARKS])
      .split("\n")
      .map((line) => escapeLineStart(line.trim()))
      .join("\n")
      .trim()
      .replaceAll("\n", "\\\n")
      // Two breaks in a row: an empty line would end the paragraph, and a list or quote with it.
      .replace(/^\\$/gm, "&nbsp;\\")
  );
}

function marksOf(attributes: Record<string, unknown>): Run["marks"] {
  const marks: Run["marks"] = {};
  for (const [key, value] of Object.entries(attributes)) {
    if (value === null || value === undefined) continue;
    // The Yjs binding saves a mark that may overlap itself as "name--hash".
    const name = key.replace(/--.{8}$/, "") as MarkName;
    if (name === "link") {
      const href = safeHref((value as { href?: unknown }).href);
      if (href) marks.link = href;
    } else if (MARKS.includes(name)) marks[name] = "on";
  }
  return marks;
}

/** Only addresses that are safe to click, whatever a client wrote into the document. */
function safeHref(href: unknown): string | undefined {
  if (typeof href !== "string" || !/^(https?:\/\/|mailto:)/i.test(href)) {
    return undefined;
  }
  return href.replace(/[\s<>\\]/g, (character) =>
    encodeURIComponent(character),
  );
}

/**
 * Wraps runs in their marks. The mark that reaches furthest goes outside, so bold text with a
 * link or an italic word in it is one bold text, not several that touch ("**a****b**" is not
 * bold in Markdown).
 */
function inline(runs: Run[], left: MarkName[]): string {
  let result = "";
  for (let i = 0; i < runs.length; ) {
    const { marks, text } = runs[i] as Run;
    let end = i + 1;
    let outer: MarkName | undefined;
    for (const name of left) {
      if (marks[name] === undefined) continue;
      let to = i + 1;
      while (to < runs.length && runs[to]?.marks[name] === marks[name]) to++;
      if (outer === undefined || to > end) {
        outer = name;
        end = to;
      }
    }
    if (outer === undefined) result += text === "\n" ? text : escapeText(text);
    else {
      const inside = runs.slice(i, end);
      const next = runs[end];
      const after =
        next && EMPHASIS.some((m) => left.includes(m) && next.marks[m])
          ? "*"
          : next?.text[0];
      result += wrap(outer, marks[outer] ?? "", inside, left, [
        result.at(-1),
        after,
      ]);
    }
    i = end;
  }
  return result;
}

const EMPHASIS = ["bold", "italic", "strike"] as const;
const DELIMITERS = { bold: "**", italic: "*", strike: "~~" };
const TAGS = { bold: "strong", italic: "em", strike: "del" };

/**
 * Whether Markdown would not see a delimiter between these two characters: it touches another
 * one, or has a word outside and punctuation inside ("**Cause:**the"), as is common in
 * languages without spaces.
 */
const unseen = (outside = " ", inside = "") =>
  /[*~]/.test(outside) ||
  (!/[\s\p{P}\p{S}]/u.test(outside) && /[\p{P}\p{S}]/u.test(inside));

function wrap(
  name: MarkName,
  value: string,
  runs: Run[],
  left: MarkName[],
  /** The characters around it, if any on the same line. */
  [previous, next]: [string | undefined, string | undefined],
): string {
  if (name === "code") return codeSpan(runs.map(({ text }) => text).join(""));
  const text = inline(
    runs,
    left.filter((other) => other !== name),
  );
  // "** a**" is not bold: spaces go outside.
  const [, before = "", inner = "", after = ""] =
    /^(\s*)([\s\S]*?)(\s*)$/.exec(text) ?? [];
  if (!inner) return text;
  if (name === "link") return `${before}[${inner}](<${value}>)${after}`;
  if (
    unseen(before || previous, inner[0]) ||
    unseen(after || next, inner.at(-1))
  ) {
    const tag = TAGS[name];
    return `${before}<${tag}>${inner}</${tag}>${after}`;
  }
  const delimiter = DELIMITERS[name];
  return `${before}${delimiter}${inner}${delimiter}${after}`;
}

function codeSpan(code: string): string {
  if (!code.trim()) return code;
  const fence = "`".repeat(longestBackticks(code) + 1);
  // One space each side is taken off again by Markdown.
  const pad = /^[` ]|[` ]$/.test(code) ? " " : "";
  return `${fence}${pad}${code}${pad}${fence}`;
}

/** Text that Markdown would read as formatting or HTML, so that it reads as itself. */
function escapeText(text: string): string {
  return (
    text
      .replace(/[\\`*[\]<~]/g, "\\$&")
      // snake_case needs none: an underscore inside a word is only an underscore.
      .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, "\\_")
      .replace(/&(?=#?\w+;)/g, "\\&")
  );
}

/** What means something only at the start of a line: headings, lists, quotes, rules, tables. */
const escapeLineStart = (line: string) =>
  line
    .replace(/^(#{1,6}(?=\s|$)|[-+](?=\s|$)|-(?=-)|=+\s*$|[>|])/, "\\$1")
    .replace(/^(\d{1,9})([.)])(?=\s|$)/, "$1\\$2");
