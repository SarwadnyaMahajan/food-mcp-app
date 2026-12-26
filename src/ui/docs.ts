/** The docs menu, in reading order. */
export const DOCS = [
  { group: "Start", pages: [["/docs", "Overview"], ["/docs/guide", "Using Genie"]] },
  { group: "Connect an assistant", pages: [["/docs/connect", "Step by step"], ["/docs/settings", "URLs and settings"], ["/docs/tools", "Tools"], ["/docs/errors", "Problems and errors"]] },
  { group: "Safety", pages: [["/docs/safety", "What is guaranteed"], ["/docs/attack-lab", "Attack Lab"]] },
  { group: "Developers", pages: [["/docs/self-host", "Run it yourself"]] },
] as const;
export const DOC_PAGES = DOCS.flatMap((g) => g.pages.map(([href, title]) => ({ href, title })));
