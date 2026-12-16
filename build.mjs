// Builds src/ into a single self-contained HTML file:
//
//   dist/code-card.html             the release file, minified
//   dist/code-card.unminified.html  the release file, readable and otherwise identical
//   dist/site/index.html            the GitHub Pages demo: the minified file with the banner from
//                                   src/hosted-banner.html, pointing people at the release file
//
// src/index.html loads codecard.js from beside it, so it can be opened and edited in place.
// The build inlines the script so each output is one file that works from anywhere, file://
// included. Set VERSION to override the version recorded in the page, which is otherwise taken
// from `git describe`.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { transform } from "esbuild";

const root = fileURLToPath(new URL(".", import.meta.url));
const SCRIPT_TAG = '<script src="codecard.js"></script>';

function version() {
  if (process.env.VERSION) return process.env.VERSION;
  try {
    return execFileSync("git", ["describe", "--tags", "--dirty", "--always"], { cwd: root, encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
}

function escapeAttr(str) {
  return str.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

// inline returns index.html with codecard.js inlined and the version recorded in a meta tag.
export function inline(pageVersion) {
  const page = readFileSync(`${root}src/index.html`, "utf8");
  const script = readFileSync(`${root}src/codecard.js`, "utf8");
  if (page.split(SCRIPT_TAG).length !== 2) throw new Error(`index.html must contain ${SCRIPT_TAG} exactly once`);
  if (/<\/script/i.test(script)) throw new Error("codecard.js must not contain </script");
  if (page.split("<head>").length !== 2) throw new Error("index.html must contain <head> exactly once");
  return page
    .replace("<head>", `<head>\n  <meta name="code-card-version" content="${escapeAttr(pageVersion)}">`)
    .replace(SCRIPT_TAG, () => `<script>\n${script}</script>`);
}

// minify minifies the page's inline styles and scripts with esbuild. Markup only loses comments
// and indentation, and keeps its line breaks, so whitespace between elements still renders the same.
export async function minify(page) {
  const parts = page.split(/(<style>[\s\S]*?<\/style>|<script>[\s\S]*?<\/script>)/);
  const out = await Promise.all(parts.map(async (part, idx) => {
    if (idx % 2 === 0) {
      return part.replace(/<!--[\s\S]*?-->/g, "").split("\n").map((line) => line.trim()).filter(Boolean).join("\n");
    }
    const [, tag, body] = part.match(/^<(style|script)>([\s\S]*)<\/\1>$/);
    const result = await transform(body, { loader: tag === "style" ? "css" : "js", minify: true, legalComments: "none" });
    return `<${tag}>${result.code.trim()}</${tag}>`;
  }));
  return out.join("") + "\n";
}

// withBanner adds src/hosted-banner.html to the top of the page's body.
export function withBanner(page) {
  const banner = readFileSync(`${root}src/hosted-banner.html`, "utf8");
  if (page.split("<body>").length !== 2) throw new Error("index.html must contain <body> exactly once");
  return page.replace("<body>", () => `<body>\n${banner}`);
}

export async function build(pageVersion = version()) {
  const unminified = inline(pageVersion);
  return {
    unminified,
    minified: await minify(unminified),
    site: await minify(withBanner(unminified)),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { unminified, minified, site } = await build();
  mkdirSync(`${root}dist/site`, { recursive: true });
  const outputs = {
    "dist/code-card.html": minified,
    "dist/code-card.unminified.html": unminified,
    "dist/site/index.html": site,
  };
  for (const [name, content] of Object.entries(outputs)) {
    writeFileSync(`${root}${name}`, content);
    console.log(`${name}: ${content.length} bytes`);
  }
}
