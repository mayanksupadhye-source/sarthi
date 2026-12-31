import fs from "node:fs";
import path from "node:path";

const rawArg = process.argv.slice(2).find((a) => !a.startsWith("--")) || "";
const checkOnly = process.argv.includes("--check");

function normalizeOrigin(url) {
  const clean = String(url || "").trim().replace(/\/+$/, "");
  if (!clean) {
    throw new Error("Missing Render backend URL. Usage: npm run deploy:bind-api -- https://<service>.onrender.com");
  }
  if (clean.includes("<RENDER_API_URL>") || clean.includes("<")) {
    throw new Error("Refusing placeholder URL. Pass your actual live Render HTTPS URL.");
  }
  let parsed;
  try {
    parsed = new URL(clean);
  } catch {
    throw new Error(`Invalid URL: ${clean}`);
  }
  if (parsed.protocol !== "https:") {
    throw new Error(`Production API URL must use HTTPS (received ${parsed.protocol}).`);
  }
  if (["localhost", "127.0.0.1"].includes(parsed.hostname)) {
    throw new Error("Refusing localhost/127.0.0.1 in production deployment configuration.");
  }
  return parsed.origin;
}

const rootDir = process.cwd();
const targetOrigin = normalizeOrigin(rawArg);
const targetHost = new URL(targetOrigin).hostname;

function updateVercelFile(relPath) {
  const full = path.join(rootDir, relPath);
  if (!fs.existsSync(full)) return;
  const json = JSON.parse(fs.readFileSync(full, "utf8"));
  if (Array.isArray(json.rewrites)) {
    json.rewrites = json.rewrites.map((rule) =>
      rule.source === "/api/(.*)"
        ? { ...rule, destination: `${targetOrigin}/api/$1` }
        : rule,
    );
  }
  if (!checkOnly) {
    fs.writeFileSync(full, JSON.stringify(json, null, 2) + "\n", "utf8");
  }
}

function updateMetaTag(htmlPath) {
  let html = fs.readFileSync(htmlPath, "utf8");
  const metaTag = `<meta name="sarthi-api-base" content="${targetOrigin}" />`;
  if (/<meta\s+name=["']sarthi-api-base["'][^>]*>/i.test(html)) {
    html = html.replace(/<meta\s+name=["']sarthi-api-base["'][^>]*>/i, metaTag);
  } else {
    html = html.replace(/(<meta\s+name=["']viewport["'][^>]*>)/i, `$1\n    ${metaTag}`);
  }
  if (!checkOnly) {
    fs.writeFileSync(htmlPath, html, "utf8");
  }
}

function updateCapacitorConfig() {
  const capPath = path.join(rootDir, "capacitor.config.json");
  if (!fs.existsSync(capPath)) return;
  const cfg = JSON.parse(fs.readFileSync(capPath, "utf8"));
  cfg.server = cfg.server || {};
  const list = Array.isArray(cfg.server.allowNavigation) ? cfg.server.allowNavigation : [];
  if (!list.includes(targetHost)) {
    cfg.server.allowNavigation = [...list, targetHost];
  }
  if (!checkOnly) {
    fs.writeFileSync(capPath, JSON.stringify(cfg, null, 2) + "\n", "utf8");
  }
}

updateVercelFile("vercel.json");
updateVercelFile("client/vercel.json");
updateCapacitorConfig();

const htmlFiles = [
  path.join(rootDir, "client/index.html"),
  ...fs
    .readdirSync(path.join(rootDir, "client/pages"))
    .filter((f) => f.endsWith(".html"))
    .map((f) => path.join(rootDir, "client/pages", f)),
];
htmlFiles.forEach(updateMetaTag);

console.log(
  `${checkOnly ? "[DRY RUN] " : ""}Configured production API origin ${targetOrigin} across vercel.json, client/vercel.json, capacitor.config.json, and ${htmlFiles.length} HTML files.`,
);
