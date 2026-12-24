#!/usr/bin/env node
/**
 * Automated marketplace and storefront validator for `Nuva-Lab/nuva-plugins` (zero external dependencies).
 *
 * Verifies:
 * - Root Claude (.claude-plugin/marketplace.json) and Codex (.agents/plugins/marketplace.json) marketplaces
 * - Root README.md (>= 40 non-code words) and LICENSE (MIT)
 * - Complete plugins/nuva-video/ package manifests, icons (512..2048px square), SKILL.md, README.md, LICENSE
 * - Zero static API keys, Bearer headers, lifecycle hooks, .app.json, stale repo URLs, or premature retention claims
 * - Deterministic OpenAI submission ZIP builds cleanly <= 100 MB in an isolated temp directory
 * - Optional `claude plugin validate --strict` (marketplace + plugin directory + plugin.json) when `claude` is on PATH
 * - Optional `codex plugin marketplace add` / `list` / `add` smoke test in isolated `CODEX_HOME` when `codex` is on PATH
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import {
  MAX_OPENAI_ZIP_BYTES,
  buildOpenAiZip,
  discoverSkillEntries,
  getOpenAiZipEntries,
} from "./build-openai-zip.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "..");
const pluginRelRoot = "plugins/nuva-video";
const pluginRoot = path.join(repoRoot, pluginRelRoot);

const CANONICAL_REPO_SLUG = "Nuva-Lab/nuva-plugins";
const CANONICAL_REPO_URL = `https://github.com/${CANONICAL_REPO_SLUG}`;
const CANONICAL_MCP_URL = "https://mcp.nuvalab.ai/mcp";
const CANONICAL_AUTH_ORIGIN = "https://auth.nuvalab.ai";
const CANONICAL_PLATFORM_URL = "https://platform.nuvalab.ai";
const MARKETPLACE_NAME = "nuva-lab";
const IMMUTABLE_PLUGIN_NAME = "nuva-video";
const EXPECTED_PLUGIN_SOURCE = "./plugins/nuva-video";
const KEBAB_CASE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

const EXPECTED_MCP_TOOLS = [
  "nuva_get_models_and_pricing",
  "nuva_estimate_video_cost",
  "nuva_generate_video",
  "nuva_get_job",
  "nuva_list_jobs",
  "nuva_cancel_job",
  "nuva_list_files",
  "nuva_get_account_status",
  "nuva_get_usage_summary",
  "nuva_get_api_guide",
];

const AGENT_PLUGINS_ALLOWED_TOP_KEYS = new Set([
  "$schema",
  "name",
  "version",
  "description",
  "author",
  "homepage",
  "repository",
  "license",
  "keywords",
  "extensions",
]);

const OPENAI_INTERFACE_CATEGORIES = new Set([
  "Productivity",
  "Creativity",
  "Developer Tools",
  "Business & Operations",
  "Data & Analytics",
  "Communication",
  "Education & Research",
  "Security",
  "Finance",
  "Healthcare",
  "Travel",
  "Entertainment",
  "Other",
]);

const OPENAI_METADATA_FORBIDDEN_RE =
  /(?<![a-z0-9])(?:minimax(?:-h3(?:-flash|-turbo)?)?|claude|anthropic|chatgpt|openai|codex|openclaw|clawhub|gemini|copilot|cursor|fal(?:\.ai)?|rest[\s_-]+api)(?![a-z0-9])/i;

const LEGACY_WIRE_MODEL_RE = /(?<![A-Za-z0-9_-])minimax-h3(?:-(?:flash|turbo))?(?![A-Za-z0-9_-])/i;
const STALE_PRICING_COPY_RE = /(?<![a-z0-9])token[\s_-]+pool(?![a-z0-9])|\b4,?096[\s-]+tokens?\b/i;
const CANONICAL_MODELS_URL_RE = /https:\/\/api\.nuvalab\.ai\/v1\/models(?![A-Za-z0-9_/-])/;
const canonicalModelRe = (id) => new RegExp(`(?<![A-Za-z0-9_-])${id}(?![A-Za-z0-9_-])`);
const STALE_OPENAI_RATE_ASSERTION_RE = /\b768p\s+and\s+480p\b/i;

const SERVER_ICON_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/svg+xml",
  "image/webp",
]);
const SERVER_ICON_SIZE_RE = /^(?:\d+x\d+|any)$/;
const SERVER_ICON_THEMES = new Set(["light", "dark"]);

function isValidHttpsIconUrl(src) {
  if (typeof src !== "string" || !src.startsWith("https://") || src.length > 255) {
    return false;
  }
  try {
    return new URL(src).protocol === "https:";
  } catch {
    return false;
  }
}

function isNonEmptyString(val) {
  return typeof val === "string" && val.trim().length > 0;
}

function collectNestedStrings(value, prefix, out) {
  if (typeof value === "string") {
    out.push([prefix, value]);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, idx) => collectNestedStrings(item, `${prefix}[${idx}]`, out));
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, nested] of Object.entries(value)) {
      collectNestedStrings(nested, `${prefix}.${key}`, out);
    }
  }
}

function findOpenAiMetadataViolations(manifest) {
  const openAiExt = manifest?.extensions?.["com.openai"];
  const fields = [
    ["name", manifest?.name],
    ["description", manifest?.description],
    ["author.name", manifest?.author?.name],
    ["keywords", Array.isArray(manifest?.keywords) ? manifest.keywords.join(" ") : ""],
  ];
  if (openAiExt?.interface !== undefined) {
    collectNestedStrings(openAiExt.interface, "interface", fields);
  }
  if (openAiExt?.review !== undefined) {
    collectNestedStrings(openAiExt.review, "review", fields);
  }
  return fields
    .filter(([, val]) => typeof val === "string" && OPENAI_METADATA_FORBIDDEN_RE.test(val))
    .map(([field, val]) => `${field} (${val.match(OPENAI_METADATA_FORBIDDEN_RE)?.[0]})`);
}

const errors = [];
const checks = [];

function pass(label) {
  checks.push({ ok: true, label });
}

function fail(label) {
  errors.push(label);
  checks.push({ ok: false, label });
}

function expect(condition, label) {
  if (condition) pass(label);
  else fail(label);
}

function readJson(baseDir, relPath, displayPrefix = "") {
  const display = displayPrefix ? `${displayPrefix}/${relPath}` : relPath;
  const abs = path.join(baseDir, relPath);
  if (!fs.existsSync(abs)) {
    fail(`Missing JSON manifest: ${display}`);
    return null;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(abs, "utf8"));
    pass(`Parsed JSON: ${display}`);
    return parsed;
  } catch (err) {
    fail(`Invalid JSON in ${display}: ${err.message}`);
    return null;
  }
}

function assertPathExists(baseDir, relPath, context) {
  if (typeof relPath !== "string" || !relPath.trim()) {
    fail(`${context}: missing path string`);
    return;
  }
  const abs = path.resolve(baseDir, relPath);
  const insideBase = abs === baseDir || abs.startsWith(baseDir + path.sep);
  const exists = insideBase && fs.existsSync(abs);
  expect(exists, `${context}: referenced path exists within root (${relPath})`);
}

function assertDirectoryPathExists(baseDir, relPath, context) {
  if (typeof relPath !== "string" || !relPath.startsWith("./") || relPath.includes("..")) {
    fail(`${context}: relative path must start with "./" without ".." (${relPath ?? "missing"})`);
    return;
  }
  const abs = path.resolve(baseDir, relPath);
  const insideBase = abs.startsWith(baseDir + path.sep);
  const isDir = insideBase && fs.existsSync(abs) && fs.statSync(abs).isDirectory();
  expect(isDir, `${context}: directory exists within root (${relPath})`);
}

function checkPngSquare(baseDir, relPath, minPx = 512, maxPx = 2048) {
  const abs = path.join(baseDir, relPath);
  const display = path.relative(repoRoot, abs);
  if (!fs.existsSync(abs)) {
    fail(`Missing PNG asset: ${display}`);
    return;
  }
  const buf = fs.readFileSync(abs);
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 24 || !buf.subarray(0, 8).equals(sig)) {
    fail(`Invalid PNG signature: ${display}`);
    return;
  }
  const chunkType = buf.subarray(12, 16).toString("ascii");
  if (chunkType !== "IHDR") {
    fail(`Missing PNG IHDR chunk: ${display}`);
    return;
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  expect(
    width === height && width >= minPx && width <= maxPx,
    `PNG ${display} is square ${width}x${height} within ${minPx}-${maxPx}px`,
  );
}

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules" || entry.name === "dist") {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else {
      out.push(full);
    }
  }
  return out;
}

function countNonCodeWords(markdown) {
  const withoutFences = markdown.replace(/```[\s\S]*?```/g, " ");
  const withoutInline = withoutFences.replace(/`[^`\n]+`/g, " ");
  const withoutUrls = withoutInline.replace(/https?:\/\/\S+/g, " ");
  const words = withoutUrls
    .replace(/[^A-Za-z0-9'\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => /[A-Za-z]/.test(w));
  return words.length;
}

function parseZipEntries(zipBuf) {
  // Locate End of Central Directory (EOCD) signature PK\x05\x06
  let eocdOffset = -1;
  for (let i = zipBuf.length - 22; i >= Math.max(0, zipBuf.length - 65557); i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error("ZIP missing EOCD record.");
  }
  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);
  const entries = new Map();
  let cursor = cdOffset;
  for (let i = 0; i < totalEntries; i++) {
    if (zipBuf.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error("Invalid central directory header in ZIP.");
    }
    const method = zipBuf.readUInt16LE(cursor + 10);
    const compSize = zipBuf.readUInt32LE(cursor + 20);
    const nameLen = zipBuf.readUInt16LE(cursor + 28);
    const extraLen = zipBuf.readUInt16LE(cursor + 30);
    const commentLen = zipBuf.readUInt16LE(cursor + 32);
    const localOffset = zipBuf.readUInt32LE(cursor + 42);
    const name = zipBuf.subarray(cursor + 46, cursor + 46 + nameLen).toString("utf8");

    if (zipBuf.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`Invalid local file header in ZIP for ${name}.`);
    }
    const localNameLen = zipBuf.readUInt16LE(localOffset + 26);
    const localExtraLen = zipBuf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compData = zipBuf.subarray(dataStart, dataStart + compSize);
    let data;
    if (method === 0) {
      data = compData;
    } else if (method === 8) {
      data = zlib.inflateRawSync(compData);
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} for ${name}.`);
    }
    entries.set(name, data);
    cursor += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

// 1. Validate root multi-plugin marketplace manifests & docs
const claudeMarketplace = readJson(repoRoot, ".claude-plugin/marketplace.json");
if (claudeMarketplace) {
  expect(
    claudeMarketplace.name === MARKETPLACE_NAME,
    `.claude-plugin/marketplace.json name is "${MARKETPLACE_NAME}"`,
  );
  expect(Boolean(claudeMarketplace.owner?.name), ".claude-plugin/marketplace.json has owner.name");
  expect(
    Array.isArray(claudeMarketplace.plugins) && claudeMarketplace.plugins.length > 0,
    ".claude-plugin/marketplace.json declares plugins",
  );
  const entry = claudeMarketplace.plugins?.find((p) => p.name === IMMUTABLE_PLUGIN_NAME);
  expect(Boolean(entry), `.claude-plugin/marketplace.json lists ${IMMUTABLE_PLUGIN_NAME}`);
  expect(
    entry?.source === EXPECTED_PLUGIN_SOURCE,
    `.claude-plugin/marketplace.json plugin source is ${EXPECTED_PLUGIN_SOURCE}`,
  );
  expect(
    entry?.repository === CANONICAL_REPO_URL,
    `.claude-plugin/marketplace.json repository is ${CANONICAL_REPO_URL}`,
  );
  for (const plugin of claudeMarketplace.plugins ?? []) {
    if (typeof plugin.source === "string") {
      assertDirectoryPathExists(
        repoRoot,
        plugin.source,
        `.claude-plugin/marketplace.json plugin "${plugin.name}" source`,
      );
    }
  }
}

const codexMarketplace = readJson(repoRoot, ".agents/plugins/marketplace.json");
if (codexMarketplace) {
  expect(
    codexMarketplace.name === MARKETPLACE_NAME,
    `.agents/plugins/marketplace.json name is "${MARKETPLACE_NAME}"`,
  );
  expect(
    Boolean(codexMarketplace.interface?.displayName),
    ".agents/plugins/marketplace.json has interface.displayName",
  );
  expect(
    Array.isArray(codexMarketplace.plugins) && codexMarketplace.plugins.length > 0,
    ".agents/plugins/marketplace.json declares plugins",
  );
  const entry = codexMarketplace.plugins?.find((p) => p.name === IMMUTABLE_PLUGIN_NAME);
  expect(Boolean(entry), `.agents/plugins/marketplace.json lists ${IMMUTABLE_PLUGIN_NAME}`);
  expect(
    entry?.source?.source === "local" && entry?.source?.path === EXPECTED_PLUGIN_SOURCE,
    `.agents/plugins/marketplace.json plugin source is local ${EXPECTED_PLUGIN_SOURCE}`,
  );
  expect(
    entry?.policy?.installation === "AVAILABLE" && entry?.policy?.authentication === "ON_INSTALL",
    ".agents/plugins/marketplace.json plugin policy is AVAILABLE / ON_INSTALL",
  );
  expect(
    OPENAI_INTERFACE_CATEGORIES.has(entry?.category),
    `.agents/plugins/marketplace.json plugin category is valid OpenAI enum (${entry?.category ?? "missing"})`,
  );
  for (const plugin of codexMarketplace.plugins ?? []) {
    const sourcePath = typeof plugin.source === "string" ? plugin.source : plugin.source?.path;
    assertDirectoryPathExists(
      repoRoot,
      sourcePath,
      `.agents/plugins/marketplace.json plugin "${plugin.name}" source`,
    );
  }
}

const cursorMarketplace = readJson(repoRoot, ".cursor-plugin/marketplace.json");
if (cursorMarketplace) {
  expect(
    cursorMarketplace.name === MARKETPLACE_NAME,
    `.cursor-plugin/marketplace.json name is "${MARKETPLACE_NAME}"`,
  );
  expect(Boolean(cursorMarketplace.owner?.name), ".cursor-plugin/marketplace.json has owner.name");
  expect(
    Array.isArray(cursorMarketplace.plugins) && cursorMarketplace.plugins.length > 0,
    ".cursor-plugin/marketplace.json declares plugins",
  );
  const entry = cursorMarketplace.plugins?.find((p) => p.name === IMMUTABLE_PLUGIN_NAME);
  expect(Boolean(entry), `.cursor-plugin/marketplace.json lists ${IMMUTABLE_PLUGIN_NAME}`);
  expect(
    entry?.source === EXPECTED_PLUGIN_SOURCE,
    `.cursor-plugin/marketplace.json plugin source is ${EXPECTED_PLUGIN_SOURCE}`,
  );
  for (const plugin of cursorMarketplace.plugins ?? []) {
    if (typeof plugin.source === "string") {
      assertDirectoryPathExists(
        repoRoot,
        plugin.source,
        `.cursor-plugin/marketplace.json plugin "${plugin.name}" source`,
      );
      assertPathExists(
        path.resolve(repoRoot, plugin.source),
        ".cursor-plugin/plugin.json",
        `.cursor-plugin/marketplace.json plugin "${plugin.name}" manifest`,
      );
    }
  }
}

const rootReadmePath = path.join(repoRoot, "README.md");
if (fs.existsSync(rootReadmePath)) {
  const rootReadme = fs.readFileSync(rootReadmePath, "utf8");
  const wordCount = countNonCodeWords(rootReadme);
  expect(wordCount >= 40, `Root README.md has >= 40 non-code words (${wordCount})`);
  expect(
    rootReadme.includes(`/plugin marketplace add ${CANONICAL_REPO_SLUG}`),
    `Root README.md includes Claude marketplace install command (${CANONICAL_REPO_SLUG})`,
  );
  expect(
    rootReadme.includes(`codex plugin marketplace add ${CANONICAL_REPO_SLUG}`),
    `Root README.md includes Codex marketplace install command (${CANONICAL_REPO_SLUG})`,
  );
  expect(
    rootReadme.includes("plugins/nuva-video"),
    "Root README.md lists plugins/nuva-video",
  );
  expect(
    rootReadme.includes("No Foundation-Model Training by Default (Paid API)"),
    'Root README.md includes exact compliance copy "No Foundation-Model Training by Default (Paid API)"',
  );
  expect(
    rootReadme.includes("US Delaware C-Corp (Nuva Lab, Inc.)"),
    'Root README.md includes exact entity copy "US Delaware C-Corp (Nuva Lab, Inc.)"',
  );
} else {
  fail("Missing root README.md");
}

const rootLicensePath = path.join(repoRoot, "LICENSE");
expect(
  fs.existsSync(rootLicensePath) && fs.readFileSync(rootLicensePath, "utf8").includes("MIT License"),
  "Root LICENSE exists (MIT License)",
);

// 2. Validate plugins/nuva-video/ manifests
const claudePlugin = readJson(pluginRoot, ".claude-plugin/plugin.json", pluginRelRoot);
if (claudePlugin) {
  expect(
    claudePlugin.name === IMMUTABLE_PLUGIN_NAME && KEBAB_CASE_RE.test(claudePlugin.name),
    `${pluginRelRoot}/.claude-plugin/plugin.json name is immutable kebab-case "${IMMUTABLE_PLUGIN_NAME}"`,
  );
  expect(
    SEMVER_RE.test(claudePlugin.version ?? ""),
    `${pluginRelRoot}/.claude-plugin/plugin.json has semver version`,
  );
  expect(Boolean(claudePlugin.description), `${pluginRelRoot}/.claude-plugin/plugin.json has description`);
  expect(Boolean(claudePlugin.author?.name), `${pluginRelRoot}/.claude-plugin/plugin.json has author.name`);
  expect(
    claudePlugin.homepage === CANONICAL_PLATFORM_URL,
    `${pluginRelRoot}/.claude-plugin/plugin.json homepage matches canonical URL`,
  );
  expect(
    claudePlugin.repository === CANONICAL_REPO_URL,
    `${pluginRelRoot}/.claude-plugin/plugin.json repository matches ${CANONICAL_REPO_URL}`,
  );
  expect(claudePlugin.license === "MIT", `${pluginRelRoot}/.claude-plugin/plugin.json license is MIT`);
  expect(
    Array.isArray(claudePlugin.keywords) && claudePlugin.keywords.length > 0,
    `${pluginRelRoot}/.claude-plugin/plugin.json has keywords`,
  );
  expect(!("hooks" in claudePlugin), `${pluginRelRoot}/.claude-plugin/plugin.json has zero lifecycle hooks`);
  assertPathExists(pluginRoot, claudePlugin.icon, `${pluginRelRoot}/.claude-plugin/plugin.json icon`);
  assertPathExists(pluginRoot, claudePlugin.skills, `${pluginRelRoot}/.claude-plugin/plugin.json skills`);
  assertPathExists(pluginRoot, claudePlugin.mcpServers, `${pluginRelRoot}/.claude-plugin/plugin.json mcpServers`);
}

const dotMcp = readJson(pluginRoot, ".mcp.json", pluginRelRoot);
if (dotMcp) {
  const srv = dotMcp.mcpServers?.nuva;
  expect(srv?.url === CANONICAL_MCP_URL, `${pluginRelRoot}/.mcp.json points to ${CANONICAL_MCP_URL}`);
  expect(!srv?.headers, `${pluginRelRoot}/.mcp.json has no static headers or API keys`);
}

const rootPlugin = readJson(pluginRoot, "plugin.json", pluginRelRoot);
if (rootPlugin) {
  const extraKeys = Object.keys(rootPlugin).filter((k) => !AGENT_PLUGINS_ALLOWED_TOP_KEYS.has(k));
  expect(
    extraKeys.length === 0,
    `${pluginRelRoot}/plugin.json uses closed Agent Plugins 1.0.0 top-level keys (extra: ${extraKeys.join(", ") || "none"})`,
  );
  expect(
    rootPlugin.name === IMMUTABLE_PLUGIN_NAME,
    `${pluginRelRoot}/plugin.json name is "${IMMUTABLE_PLUGIN_NAME}"`,
  );
  expect(SEMVER_RE.test(rootPlugin.version ?? ""), `${pluginRelRoot}/plugin.json has semver version`);
  expect(
    rootPlugin.repository === CANONICAL_REPO_URL,
    `${pluginRelRoot}/plugin.json repository matches ${CANONICAL_REPO_URL}`,
  );
  expect(
    !("hooks" in rootPlugin) && !rootPlugin.extensions?.["com.openai"]?.hooks,
    `${pluginRelRoot}/plugin.json has zero lifecycle hooks`,
  );

  const iface = rootPlugin.extensions?.["com.openai"]?.interface;
  expect(Boolean(iface?.displayName), `${pluginRelRoot}/plugin.json extensions.com.openai.interface.displayName present`);
  expect(
    typeof iface?.shortDescription === "string" &&
      iface.shortDescription.length > 0 &&
      iface.shortDescription.length <= 30,
    `${pluginRelRoot}/plugin.json shortDescription <= 30 chars (${iface?.shortDescription?.length ?? 0})`,
  );
  expect(
    OPENAI_INTERFACE_CATEGORIES.has(iface?.category),
    `${pluginRelRoot}/plugin.json interface.category is valid OpenAI enum (${iface?.category ?? "missing"})`,
  );
  const openAiMetadataHits = findOpenAiMetadataViolations(rootPlugin);
  expect(
    openAiMetadataHits.length === 0,
    `${pluginRelRoot}/plugin.json metadata has zero third-party model/platform references (${openAiMetadataHits.join(", ") || "none"})`,
  );
  const openAiGuardSelfCheck = [
    findOpenAiMetadataViolations({
      extensions: { "com.openai": { interface: { shortDescription: "Videos for Codex." } } },
    }),
    findOpenAiMetadataViolations({
      extensions: { "com.openai": { interface: { shortDescription: "Videos for OpenClaw." } } },
    }),
    findOpenAiMetadataViolations({
      author: { name: "Nuva Lab (MiniMax)" },
      extensions: { "com.openai": { interface: { developerName: "Nuva Lab (MiniMax)" } } },
    }),
    findOpenAiMetadataViolations({
      description: "Supports minimax-h3-flash video jobs via REST-API and Claude_Code.",
      extensions: { "com.openai": { interface: { supportURL: "https://platform.nuvalab.ai/docs/claude" } } },
    }),
    findOpenAiMetadataViolations({
      extensions: {
        "com.openai": {
          review: {
            test_cases: {
              positive: [
                {
                  description: "Generate on fal.ai",
                  prompt: "Generate a video on Nuva.",
                  tools_triggered: "nuva_generate_video",
                  expected_behavior: "Calls nuva_generate_video.",
                  file_attachment_urls: ["https://example.com/codex/clip.mp4"],
                },
              ],
              negative: [
                {
                  description: "Unrelated prompt",
                  prompt: "Write a short haiku about autumn leaves falling in Kyoto.",
                },
                {
                  description: "Optional negative field mention",
                  prompt: "Explain TCP vs UDP.",
                  expected_behavior: "Use Claude here instead.",
                },
              ],
            },
          },
        },
      },
    }),
  ];
  expect(
    openAiGuardSelfCheck[0].length === 1 &&
      openAiGuardSelfCheck[1].length === 1 &&
      openAiGuardSelfCheck[2].length === 2 &&
      openAiGuardSelfCheck[3].length === 2 &&
      openAiGuardSelfCheck[3].some((m) => m.startsWith("description (minimax-h3-flash)")) &&
      openAiGuardSelfCheck[3].some((m) => m.startsWith("interface.supportURL (claude)")) &&
      findOpenAiMetadataViolations({ description: "REST-API helper." }).length === 1 &&
      findOpenAiMetadataViolations({ description: "Claude_Code helper." }).length === 1 &&
      openAiGuardSelfCheck[4].length === 3 &&
      openAiGuardSelfCheck[4].some((m) => m.startsWith("review.test_cases.positive[0].description")) &&
      openAiGuardSelfCheck[4].some((m) => m.startsWith("review.test_cases.positive[0].file_attachment_urls[0]")) &&
      openAiGuardSelfCheck[4].some((m) => m.startsWith("review.test_cases.negative[1].expected_behavior")),
    "OpenAI metadata reference guard catches host/model references in interface, author, and all nested review.test_cases fields without false-positives on neutral words",
  );
  expect(iface?.websiteURL === CANONICAL_PLATFORM_URL, `${pluginRelRoot}/plugin.json websiteURL matches canonical URL`);
  expect(
    typeof iface?.supportURL === "string" && iface.supportURL.startsWith("https://"),
    `${pluginRelRoot}/plugin.json supportURL is HTTPS (${iface?.supportURL ?? "missing"})`,
  );
  expect(
    iface?.privacyPolicyURL === `${CANONICAL_PLATFORM_URL}/legal/privacy`,
    `${pluginRelRoot}/plugin.json privacyPolicyURL valid`,
  );
  expect(
    iface?.termsOfServiceURL === `${CANONICAL_PLATFORM_URL}/legal/terms`,
    `${pluginRelRoot}/plugin.json termsOfServiceURL valid`,
  );
  assertPathExists(pluginRoot, iface?.composerIcon, `${pluginRelRoot}/plugin.json composerIcon`);
  assertPathExists(pluginRoot, iface?.composerIconDark, `${pluginRelRoot}/plugin.json composerIconDark`);
  assertPathExists(pluginRoot, iface?.logo, `${pluginRelRoot}/plugin.json logo`);
  assertPathExists(pluginRoot, iface?.logoDark, `${pluginRelRoot}/plugin.json logoDark`);
  assertPathExists(
    pluginRoot,
    rootPlugin.extensions?.["com.openai"]?.onboardingSkill,
    `${pluginRelRoot}/plugin.json onboardingSkill`,
  );

  const expectedToolSet = new Set(EXPECTED_MCP_TOOLS);
  const testCases = rootPlugin.extensions?.["com.openai"]?.review?.test_cases;
  const positiveCases = testCases?.positive;
  const negativeCases = testCases?.negative;
  expect(
    Array.isArray(positiveCases) && positiveCases.length === 5,
    `${pluginRelRoot}/plugin.json extensions.com.openai.review.test_cases.positive has exactly 5 entries (${Array.isArray(positiveCases) ? positiveCases.length : 0})`,
  );
  if (Array.isArray(positiveCases)) {
    positiveCases.forEach((tc, idx) => {
      const validFields =
        tc &&
        typeof tc === "object" &&
        !Array.isArray(tc) &&
        isNonEmptyString(tc.description) &&
        isNonEmptyString(tc.prompt) &&
        isNonEmptyString(tc.tools_triggered) &&
        isNonEmptyString(tc.expected_behavior);
      expect(
        Boolean(validFields),
        `${pluginRelRoot}/plugin.json review.test_cases.positive[${idx}] has description, prompt, tools_triggered, expected_behavior`,
      );
      const triggeredTools = isNonEmptyString(tc?.tools_triggered)
        ? tc.tools_triggered.split(",").map((t) => t.trim())
        : [];
      const unknownTools = triggeredTools.filter((t) => !expectedToolSet.has(t));
      expect(
        triggeredTools.length > 0 && unknownTools.length === 0,
        `${pluginRelRoot}/plugin.json review.test_cases.positive[${idx}].tools_triggered lists valid MCP tools (${unknownTools.map((t) => t || "<empty>").join(", ") || triggeredTools.join(", ") || "none"})`,
      );
    });
    expect(
      !STALE_OPENAI_RATE_ASSERTION_RE.test(positiveCases[0]?.expected_behavior ?? ""),
      `${pluginRelRoot}/plugin.json review.test_cases.positive[0].expected_behavior avoids stale hardcoded "768p and 480p" assertion`,
    );
  }
  expect(
    Array.isArray(negativeCases) && negativeCases.length === 3,
    `${pluginRelRoot}/plugin.json extensions.com.openai.review.test_cases.negative has exactly 3 entries (${Array.isArray(negativeCases) ? negativeCases.length : 0})`,
  );
  if (Array.isArray(negativeCases)) {
    negativeCases.forEach((tc, idx) => {
      const validFields =
        tc &&
        typeof tc === "object" &&
        !Array.isArray(tc) &&
        isNonEmptyString(tc.description) &&
        isNonEmptyString(tc.prompt);
      expect(
        Boolean(validFields),
        `${pluginRelRoot}/plugin.json review.test_cases.negative[${idx}] has description and prompt`,
      );
    });
  }
}

const rootMcp = readJson(pluginRoot, "mcp.json", pluginRelRoot);
if (rootMcp) {
  const srv = rootMcp.mcpServers?.nuva;
  expect(srv?.type === "streamable-http", `${pluginRelRoot}/mcp.json uses streamable-http transport`);
  expect(srv?.url === CANONICAL_MCP_URL, `${pluginRelRoot}/mcp.json points to ${CANONICAL_MCP_URL}`);
  expect(!srv?.headers, `${pluginRelRoot}/mcp.json has no static headers or API keys`);
  expect(
    !("extensions" in (srv ?? {})),
    `${pluginRelRoot}/mcp.json omits directory-only extensions so Codex CLI loads the MCP server`,
  );
}

const cursorPlugin = readJson(pluginRoot, ".cursor-plugin/plugin.json", pluginRelRoot);
if (cursorPlugin) {
  expect(
    cursorPlugin.name === IMMUTABLE_PLUGIN_NAME,
    `${pluginRelRoot}/.cursor-plugin/plugin.json name is "${IMMUTABLE_PLUGIN_NAME}"`,
  );
  expect(
    cursorPlugin.repository === CANONICAL_REPO_URL,
    `${pluginRelRoot}/.cursor-plugin/plugin.json repository matches ${CANONICAL_REPO_URL}`,
  );
  expect(!("hooks" in cursorPlugin), `${pluginRelRoot}/.cursor-plugin/plugin.json has zero lifecycle hooks`);
  assertPathExists(pluginRoot, cursorPlugin.logo, `${pluginRelRoot}/.cursor-plugin/plugin.json logo`);
  assertPathExists(pluginRoot, cursorPlugin.skills, `${pluginRelRoot}/.cursor-plugin/plugin.json skills`);
  assertPathExists(pluginRoot, cursorPlugin.mcpServers, `${pluginRelRoot}/.cursor-plugin/plugin.json mcpServers`);
}

const serverJson = readJson(pluginRoot, "server.json", pluginRelRoot);
if (serverJson) {
  expect(serverJson.name === "ai.nuvalab/nuva-video", `${pluginRelRoot}/server.json name is "ai.nuvalab/nuva-video"`);
  expect(SEMVER_RE.test(serverJson.version ?? ""), `${pluginRelRoot}/server.json has semver version`);
  expect(
    typeof serverJson.description === "string" &&
      serverJson.description.length > 0 &&
      serverJson.description.length <= 100,
    `${pluginRelRoot}/server.json description <= 100 chars (${serverJson.description?.length ?? 0})`,
  );
  expect(
    serverJson.repository?.url === CANONICAL_REPO_URL &&
      serverJson.repository?.source === "github" &&
      serverJson.repository?.subfolder === pluginRelRoot,
    `${pluginRelRoot}/server.json repository points to ${CANONICAL_REPO_URL} (${pluginRelRoot})`,
  );
  const remote = serverJson.remotes?.[0];
  expect(
    remote?.type === "streamable-http" && remote?.url === CANONICAL_MCP_URL,
    `${pluginRelRoot}/server.json remote is streamable-http ${CANONICAL_MCP_URL}`,
  );
  expect(!remote?.headers, `${pluginRelRoot}/server.json remote has no static headers`);
  const icons = serverJson.icons;
  expect(Array.isArray(icons) && icons.length > 0, `${pluginRelRoot}/server.json declares non-empty icons array`);
  if (Array.isArray(icons) && icons.length > 0) {
    icons.forEach((icon, idx) => {
      const label = `${pluginRelRoot}/server.json icons[${idx}]`;
      const isObj = Boolean(icon) && typeof icon === "object" && !Array.isArray(icon);
      expect(isObj && isValidHttpsIconUrl(icon.src), `${label} src is valid https:// URL <= 255 chars`);
      expect(
        isObj && SERVER_ICON_MIME_TYPES.has(icon.mimeType),
        `${label} mimeType is allowed (${icon?.mimeType ?? "missing"})`,
      );
      expect(
        isObj &&
          Array.isArray(icon.sizes) &&
          icon.sizes.length > 0 &&
          icon.sizes.every((s) => typeof s === "string" && SERVER_ICON_SIZE_RE.test(s)),
        `${label} sizes are valid WxH or "any"`,
      );
      expect(
        isObj && (icon.theme === undefined || SERVER_ICON_THEMES.has(icon.theme)),
        `${label} theme is omitted or "light"/"dark"`,
      );
    });
    expect(
      icons.some((icon) => icon?.mimeType === "image/png"),
      `${pluginRelRoot}/server.json icons includes at least one image/png entry`,
    );
  }
}

const clawhubJson = readJson(pluginRoot, "clawhub.json", pluginRelRoot);
if (clawhubJson) {
  expect(
    clawhubJson.name === IMMUTABLE_PLUGIN_NAME,
    `${pluginRelRoot}/clawhub.json name is "${IMMUTABLE_PLUGIN_NAME}"`,
  );
  expect(
    clawhubJson.repository === CANONICAL_REPO_URL,
    `${pluginRelRoot}/clawhub.json repository matches ${CANONICAL_REPO_URL}`,
  );
  assertPathExists(pluginRoot, clawhubJson.skill, `${pluginRelRoot}/clawhub.json skill`);
  expect(
    clawhubJson.mcp?.url === CANONICAL_MCP_URL,
    `${pluginRelRoot}/clawhub.json mcp.url is ${CANONICAL_MCP_URL}`,
  );
}

// 2b. Verify cross-store manifest version alignment and reject legacy IDs / stale pricing copy
const versionedManifestEntries = [
  [".claude-plugin/marketplace.json (metadata.version)", claudeMarketplace?.metadata?.version],
  [
    ".claude-plugin/marketplace.json (plugins[nuva-video].version)",
    claudeMarketplace?.plugins?.find((p) => p.name === IMMUTABLE_PLUGIN_NAME)?.version,
  ],
  [".cursor-plugin/marketplace.json (metadata.version)", cursorMarketplace?.metadata?.version],
  [`${pluginRelRoot}/.claude-plugin/plugin.json`, claudePlugin?.version],
  [`${pluginRelRoot}/.cursor-plugin/plugin.json`, cursorPlugin?.version],
  [`${pluginRelRoot}/plugin.json`, rootPlugin?.version],
  [`${pluginRelRoot}/clawhub.json`, clawhubJson?.version],
  [`${pluginRelRoot}/server.json`, serverJson?.version],
];
const expectedVersion = rootPlugin?.version;
expect(
  typeof expectedVersion === "string" &&
    SEMVER_RE.test(expectedVersion) &&
    versionedManifestEntries.every(([, v]) => v === expectedVersion),
  `All 7 cross-store manifests share identical semver version (${versionedManifestEntries.map(([k, v]) => `${k}=${v ?? "missing"}`).join(", ")})`,
);

expect(
  LEGACY_WIRE_MODEL_RE.test("minimax-h3") &&
    LEGACY_WIRE_MODEL_RE.test("minimax-h3-flash") &&
    LEGACY_WIRE_MODEL_RE.test("minimax-h3-turbo") &&
    !LEGACY_WIRE_MODEL_RE.test("MiniMax H3") &&
    STALE_PRICING_COPY_RE.test("reference token pool") &&
    STALE_PRICING_COPY_RE.test("video_token_pool") &&
    STALE_PRICING_COPY_RE.test("token\npool") &&
    STALE_PRICING_COPY_RE.test("4096 tokens") &&
    STALE_PRICING_COPY_RE.test("4,096-token") &&
    !CANONICAL_MODELS_URL_RE.test("https://api.nuvalab.ai/v1/models-old") &&
    !canonicalModelRe("h3-flash").test("h3-flash-preview"),
  "Legacy model ID, stale pricing, canonical ID, and discovery URL guards catch mutations without false-positives",
);

const UNSUPPORTED_COPY_RE =
  /(?<![a-z0-9])(?:cost-optimized|lossless|on-brand|guarantee(?:d|s|ing)?|#1|best-in-class|flagship\s+quality|fast\s+lower[\s-]+cost)(?![a-z0-9])/i;

const YAML_NON_STRING_PLAIN_RE = /^(?:null|~|true|false|yes|no|on|off|[-+]?(?:0|[1-9][0-9_]*)(?:\.[0-9_]+)?(?:[eE][-+]?[0-9]+)?|[-+]?\.(?:inf|nan)|0x[0-9a-fA-F_]+|0o[0-7_]+)$/i;

function validateSkillFrontmatter(fmBody, expectedSlug) {
  const errorsOut = [];
  const fields = new Map();
  for (const rawLine of fmBody.split(/\r?\n/)) {
    if (!rawLine.trim() || rawLine.trim().startsWith("#")) continue;
    const kv = rawLine.match(/^([A-Za-z0-9_-]+):(?:\s*(.*))?$/);
    if (!kv) {
      errorsOut.push(`unexpected line "${rawLine.trim().slice(0, 40)}"`);
      continue;
    }
    const key = kv[1];
    const rawVal = (kv[2] ?? "").trim();
    if (fields.has(key)) {
      errorsOut.push(`duplicate key "${key}"`);
      continue;
    }
    let val = rawVal;
    if (rawVal.startsWith('"')) {
      if (!rawVal.endsWith('"') || rawVal.length < 2) {
        errorsOut.push(`unbalanced double quotes on "${key}"`);
        continue;
      }
      const inner = rawVal.slice(1, -1);
      if (/(?<!\\)"/.test(inner)) {
        errorsOut.push(`unescaped inner double quote on "${key}"`);
        continue;
      }
      val = inner.replace(/\\"/g, '"').replace(/\\\\/g, "\\");
    } else if (rawVal.startsWith("'")) {
      if (!rawVal.endsWith("'") || rawVal.length < 2) {
        errorsOut.push(`unbalanced single quotes on "${key}"`);
        continue;
      }
      const inner = rawVal.slice(1, -1);
      if (/(?<!')'(?!')/.test(inner)) {
        errorsOut.push(`unescaped single quote on "${key}"`);
        continue;
      }
      val = inner.replace(/''/g, "'");
    } else if (!rawVal) {
      errorsOut.push(`empty or nested value for "${key}"`);
      continue;
    } else if (/^[\[\]{}>|*&!%@`]/.test(rawVal)) {
      errorsOut.push(`unsupported YAML collection/block/indicator scalar for "${key}" (use a quoted string)`);
      continue;
    } else if (YAML_NON_STRING_PLAIN_RE.test(rawVal)) {
      errorsOut.push(`non-string YAML scalar for "${key}" (use a quoted string)`);
      continue;
    } else if (rawVal.includes(": ") || rawVal.endsWith(":")) {
      errorsOut.push(`unquoted ": " inside plain scalar "${key}" (quote the value)`);
      continue;
    }
    fields.set(key, val);
  }
  if (fields.get("name") !== expectedSlug) {
    errorsOut.push(`name must equal "${expectedSlug}" (got "${fields.get("name") ?? ""}")`);
  }
  if (!fields.get("description") || !fields.get("description").trim()) {
    errorsOut.push("description must be non-empty");
  }
  return errorsOut;
}

const parsedManifestsForRegressionCheck = [
  [".claude-plugin/marketplace.json", claudeMarketplace],
  [".cursor-plugin/marketplace.json", cursorMarketplace],
  [`${pluginRelRoot}/.claude-plugin/plugin.json`, claudePlugin],
  [`${pluginRelRoot}/.cursor-plugin/plugin.json`, cursorPlugin],
  [`${pluginRelRoot}/plugin.json`, rootPlugin],
  [`${pluginRelRoot}/clawhub.json`, clawhubJson],
  [`${pluginRelRoot}/server.json`, serverJson],
];
for (const [rel, parsed] of parsedManifestsForRegressionCheck) {
  if (!parsed) continue;
  const strings = [];
  collectNestedStrings(parsed, rel, strings);
  const bad = strings.filter(([, val]) => LEGACY_WIRE_MODEL_RE.test(val) || STALE_PRICING_COPY_RE.test(val));
  expect(
    bad.length === 0,
    `${rel} contains zero legacy minimax-h3 wire IDs or stale token-pool pricing copy (${bad.map(([k]) => k).join(", ") || "none"})`,
  );
  const promoHits = strings.filter(([, val]) => UNSUPPORTED_COPY_RE.test(val));
  expect(
    promoHits.length === 0,
    `${rel} contains zero promotional/guarantee claims (${promoHits.map(([k, v]) => `${k}=${v.match(UNSUPPORTED_COPY_RE)?.[0]}`).join(", ") || "none"})`,
  );
}

// 3. Verify all 5 square PNG icons
for (const pngRel of [
  ".claude-plugin/icon.png",
  "assets/icon.png",
  "assets/icon-dark.png",
  "assets/logo.png",
  "assets/logo-dark.png",
]) {
  checkPngSquare(pluginRoot, pngRel, 512, 2048);
}

// 4. Verify all bundled skills under plugins/nuva-video/skills/<slug>/SKILL.md
const rootReadmeForCopy = fs.existsSync(rootReadmePath) ? fs.readFileSync(rootReadmePath, "utf8") : "";
expect(
  !UNSUPPORTED_COPY_RE.test(rootReadmeForCopy),
  `Root README.md contains zero promotional/guarantee claims (${rootReadmeForCopy.match(UNSUPPORTED_COPY_RE)?.[0] ?? "none"})`,
);
const EXPECTED_SKILLS = [
  "character-motion",
  "cinematography",
  "commercial-video",
  "nuva-video",
];
const fmSelfCheckBad = [
  "name: nuva-video\ndescription: Includes MiniMax H3: h3-full, h3-flash",
  "name: nuva-video\ndescription: [unfinished",
  "name: nuva-video\ndescription: [video]",
  "name: nuva-video\ndescription: null",
  "name: nuva-video\ndescription: true",
  "name: nuva-video\ndescription: 123",
  "name: nuva-video\ndescription: |",
];
const fmSelfCheckGood = validateSkillFrontmatter(
  'name: nuva-video\ndescription: "Includes MiniMax H3: h3-full, h3-flash"',
  "nuva-video",
);
expect(
  fmSelfCheckBad.every((sample) => validateSkillFrontmatter(sample, "nuva-video").length > 0) &&
    fmSelfCheckGood.length === 0,
  "SKILL.md YAML frontmatter guard rejects unquoted ': ', collections, block indicators, and non-string scalars while accepting quoted strings",
);
const discoveredSkillEntries = discoverSkillEntries(pluginRoot, IMMUTABLE_PLUGIN_NAME);
const discoveredSkillSlugs = discoveredSkillEntries
  .map((rel) => rel.split("/")[1])
  .sort();
expect(
  JSON.stringify(discoveredSkillSlugs) === JSON.stringify(EXPECTED_SKILLS),
  `${pluginRelRoot}/skills contains exact expected ${EXPECTED_SKILLS.length} skills (${discoveredSkillSlugs.join(", ") || "none"})`,
);
const expectedToolSetGlobal = new Set(EXPECTED_MCP_TOOLS);
for (const relSkill of discoveredSkillEntries) {
  const slug = relSkill.split("/")[1];
  const sPath = path.join(pluginRoot, relSkill);
  if (!fs.existsSync(sPath)) {
    fail(`Missing ${pluginRelRoot}/${relSkill}`);
    continue;
  }
  const sText = fs.readFileSync(sPath, "utf8");
  const sLines = sText.trimEnd().split("\n");
  const sFmMatch = sText.match(/^---\n([\s\S]*?)\n---/);
  const fmErrs = sFmMatch ? validateSkillFrontmatter(sFmMatch[1], slug) : ["missing --- YAML frontmatter block"];
  expect(
    fmErrs.length === 0,
    `${pluginRelRoot}/${relSkill} has strict YAML 1.2 frontmatter (${fmErrs.join("; ") || "ok"})`,
  );
  const maxLines = slug === IMMUTABLE_PLUGIN_NAME ? 130 : 100;
  const minLines = slug === IMMUTABLE_PLUGIN_NAME ? 65 : 50;
  expect(
    sLines.length >= minLines && sLines.length <= maxLines,
    `${pluginRelRoot}/${relSkill} line count (${sLines.length}) is concise (${minLines}-${maxLines} lines)`,
  );
  const unknownTools = [...new Set(sText.match(/\bnuva_(?!sk_)[a-z0-9_]+\b/g) ?? [])].filter(
    (name) => !expectedToolSetGlobal.has(name),
  );
  expect(
    unknownTools.length === 0,
    `${relSkill} contains zero unknown/phantom nuva_* tool names (${unknownTools.join(", ") || "none"})`,
  );
  expect(
    !LEGACY_WIRE_MODEL_RE.test(sText) && !STALE_PRICING_COPY_RE.test(sText),
    `${relSkill} contains zero legacy minimax-h3 wire IDs or stale token-pool pricing copy`,
  );
  expect(
    !UNSUPPORTED_COPY_RE.test(sText),
    `${relSkill} contains zero promotional/guarantee claims (${sText.match(UNSUPPORTED_COPY_RE)?.[0] ?? "none"})`,
  );
  if (slug === IMMUTABLE_PLUGIN_NAME) {
    for (const toolName of EXPECTED_MCP_TOOLS) {
      expect(sText.includes(toolName), `SKILL.md references MCP tool ${toolName}`);
    }
    expect(
      /^1\.\s+.*nuva_get_models_and_pricing/m.test(sText) &&
        CANONICAL_MODELS_URL_RE.test(sText) &&
        canonicalModelRe("h3-full").test(sText) &&
        canonicalModelRe("h3-flash").test(sText) &&
        canonicalModelRe("h3-turbo").test(sText) &&
        sText.includes('"model": "h3-full"') &&
        sText.includes("first_frame_file_id") &&
        sText.includes("last_frame_file_id"),
      "SKILL.md starts workflow with live discovery (nuva_get_models_and_pricing + exact GET /v1/models URL), lists canonical models (h3-full, h3-flash, h3-turbo), uses \"model\": \"h3-full\", and documents FL2V frame fields",
    );
    expect(
      sText.includes("https://platform.nuvalab.ai/SKILL.md"),
      "SKILL.md links canonical https://platform.nuvalab.ai/SKILL.md",
    );
    expect(
      sText.includes("https://platform.nuvalab.ai/llms.txt"),
      "SKILL.md links https://platform.nuvalab.ai/llms.txt",
    );
  }
}

// 5. Verify plugin README.md & LICENSE
const pluginReadmePath = path.join(pluginRoot, "README.md");
if (fs.existsSync(pluginReadmePath)) {
  const readmeText = fs.readFileSync(pluginReadmePath, "utf8");
  const wordCount = countNonCodeWords(readmeText);
  expect(wordCount >= 40, `${pluginRelRoot}/README.md has >= 40 non-code words (${wordCount})`);
  const expectedToolSet = new Set(EXPECTED_MCP_TOOLS);
  const unknownReadmeTools = [...new Set(readmeText.match(/\bnuva_(?!sk_)[a-z0-9_]+\b/g) ?? [])].filter(
    (name) => !expectedToolSet.has(name),
  );
  expect(
    unknownReadmeTools.length === 0,
    `${pluginRelRoot}/README.md contains zero unknown/phantom nuva_* tool names (${unknownReadmeTools.join(", ") || "none"})`,
  );
  expect(
    readmeText.includes(CANONICAL_REPO_SLUG),
    `${pluginRelRoot}/README.md references ${CANONICAL_REPO_SLUG}`,
  );
  expect(
    readmeText.includes("No Foundation-Model Training by Default (Paid API)"),
    `${pluginRelRoot}/README.md includes exact compliance copy "No Foundation-Model Training by Default (Paid API)"`,
  );
  expect(
    readmeText.includes("US Delaware C-Corp (Nuva Lab, Inc.)"),
    `${pluginRelRoot}/README.md includes exact entity copy "US Delaware C-Corp (Nuva Lab, Inc.)"`,
  );
  expect(
    !UNSUPPORTED_COPY_RE.test(readmeText),
    `${pluginRelRoot}/README.md contains zero promotional/guarantee claims (${readmeText.match(UNSUPPORTED_COPY_RE)?.[0] ?? "none"})`,
  );
} else {
  fail(`Missing ${pluginRelRoot}/README.md`);
}

const pluginLicensePath = path.join(pluginRoot, "LICENSE");
expect(
  fs.existsSync(pluginLicensePath) && fs.readFileSync(pluginLicensePath, "utf8").includes("MIT License"),
  `${pluginRelRoot}/LICENSE exists (MIT License)`,
);

// 6. Security, storefront & public-repo hygiene sweep across entire repository
const allFiles = walkFiles(repoRoot);
const forbiddenFileHits = allFiles
  .map((f) => path.relative(repoRoot, f))
  .filter(
    (rel) =>
      rel.endsWith(".app.json") ||
      rel.endsWith(".zip") ||
      rel.startsWith("hooks/") ||
      rel.includes("/hooks/") ||
      path.basename(rel) === "hooks.json",
  );
expect(
  forbiddenFileHits.length === 0,
  `Zero forbidden files (.app.json / hooks/* / *.zip) present (${forbiddenFileHits.join(", ") || "none"})`,
);

// Public-safe hygiene & credential patterns (constructed dynamically to avoid self-matching)
const nuvaApiKeyRe = /nuva_sk_live_[A-Za-z0-9_-]{12,}/;
const forbiddenContentRules = [
  { name: "premature retention claim (full phrase)", re: new RegExp(["zero", "data", "retention"].join("\\s+"), "i") },
  { name: "premature retention acronym", re: new RegExp(`\\b${"zd"}${"r"}\\b`, "i") },
  { name: "live Nuva API secret token", re: nuvaApiKeyRe },
  { name: "static Bearer secret token", re: /Bearer\s+(?!\$NUVA_API_KEY\b)[A-Za-z0-9._-]{20,}/ },
  { name: "generic cloud/VCS secret token", re: /\b(?:ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9]{24,})\b/ },
  { name: "non-canonical Nuva-Lab GitHub repo reference", re: /Nuva-Lab\/(?!nuva-plugins(?:\b|$))[A-Za-z0-9._-]+/i },
];

// Self-check that URL-safe base64 Nuva API keys (with `-` and `_`) trigger the secret detector
const syntheticUrlSafeKey = ["nuva", "sk", "live", "aB3-cD4_eF5gH6iJ7kL8mN9oP0qR1sT2uV"].join("_");
expect(
  nuvaApiKeyRe.test(syntheticUrlSafeKey) && !nuvaApiKeyRe.test("nuva_sk_live_..."),
  "API-key detector matches URL-safe base64 tokens (- and _) while allowing docs placeholder",
);

let hygieneViolations = 0;
for (const abs of allFiles) {
  const rel = path.relative(repoRoot, abs);
  if (rel.startsWith("scripts/") || rel.endsWith(".png") || rel.endsWith(".zip")) continue;
  const content = fs.readFileSync(abs, "utf8");
  for (const rule of forbiddenContentRules) {
    if (rule.re.test(content)) {
      hygieneViolations++;
      fail(`Hygiene violation (${rule.name}) in ${rel}`);
    }
  }
  if (rel.endsWith(".json")) {
    if (/"Authorization"\s*:/i.test(content) || /"x-api-key"\s*:/i.test(content)) {
      hygieneViolations++;
      fail(`Static credential header found in JSON manifest ${rel}`);
    }
  }
}
if (hygieneViolations === 0) {
  pass("Public-repo hygiene & secret scan passed with zero violations");
}

// 7. Test deterministic OpenAI ZIP build in an isolated temp directory (keeps repo clean)
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "nuva-openai-zip-"));
try {
  const tmpZip1 = path.join(tmpDir, "nuva-video-openai-plugin-1.zip");
  const tmpZip2 = path.join(tmpDir, "nuva-video-openai-plugin-2.zip");
  const zipRes1 = buildOpenAiZip({ pluginRoot, outFile: tmpZip1, pluginName: IMMUTABLE_PLUGIN_NAME });
  buildOpenAiZip({ pluginRoot, outFile: tmpZip2, pluginName: IMMUTABLE_PLUGIN_NAME });
  expect(
    zipRes1.bytes > 0 && zipRes1.bytes <= MAX_OPENAI_ZIP_BYTES,
    `OpenAI ZIP builds cleanly from ${pluginRelRoot} (${(zipRes1.bytes / 1024).toFixed(1)} KiB <= 100 MB)`,
  );
  const zipBuf1 = fs.readFileSync(tmpZip1);
  const zipBuf2 = fs.readFileSync(tmpZip2);
  expect(zipBuf1.equals(zipBuf2), "OpenAI ZIP build is byte-for-byte deterministic");
  const zipEntries = parseZipEntries(zipBuf1);
  const entryNames = [...zipEntries.keys()];
  const expectedSorted = getOpenAiZipEntries(IMMUTABLE_PLUGIN_NAME, pluginRoot);
  expect(
    JSON.stringify(entryNames) === JSON.stringify(expectedSorted),
    `OpenAI ZIP central directory contains exact ${expectedSorted.length} expected entries`,
  );

  // Verify OpenAI Directory OAuth 2.1 DCR metadata is injected into the packaged mcp.json
  const packagedMcpBuf = zipEntries.get("mcp.json");
  const packagedMcp = packagedMcpBuf ? JSON.parse(packagedMcpBuf.toString("utf8")) : null;
  const packagedSrv = packagedMcp?.mcpServers?.nuva;
  const packagedAuth = packagedSrv?.extensions?.["com.openai"]?.auth;
  expect(
    packagedSrv?.type === "streamable-http" && packagedSrv?.url === CANONICAL_MCP_URL && !packagedSrv?.headers,
    "OpenAI ZIP mcp.json declares streamable-http endpoint without static headers",
  );
  expect(packagedAuth?.type === "oauth", "OpenAI ZIP mcp.json auth type is oauth");
  expect(
    packagedAuth?.authorizationUrl === `${CANONICAL_AUTH_ORIGIN}/oauth2/authorize`,
    "OpenAI ZIP mcp.json authorizationUrl matches WorkOS issuer",
  );
  expect(
    packagedAuth?.tokenUrl === `${CANONICAL_AUTH_ORIGIN}/oauth2/token`,
    "OpenAI ZIP mcp.json tokenUrl matches WorkOS issuer",
  );
  expect(
    packagedAuth?.registrationUrl === `${CANONICAL_AUTH_ORIGIN}/oauth2/register`,
    "OpenAI ZIP mcp.json registrationUrl matches WorkOS issuer",
  );
  expect(packagedAuth?.client?.mode === "dcr", "OpenAI ZIP mcp.json OAuth client mode is dcr");
  expect(packagedAuth?.resource === CANONICAL_MCP_URL, "OpenAI ZIP mcp.json OAuth resource matches MCP URL");

  const packagedPluginBuf = zipEntries.get("plugin.json");
  const packagedPlugin = packagedPluginBuf ? JSON.parse(packagedPluginBuf.toString("utf8")) : null;
  const packagedTestCases = packagedPlugin?.extensions?.["com.openai"]?.review?.test_cases;
  expect(
    Array.isArray(packagedTestCases?.positive) &&
      packagedTestCases.positive.length === 5 &&
      Array.isArray(packagedTestCases?.negative) &&
      packagedTestCases.negative.length === 3,
    "OpenAI ZIP plugin.json includes exactly 5 positive and 3 negative review test cases",
  );
  expect(
    findOpenAiMetadataViolations(packagedPlugin).length === 0,
    "OpenAI ZIP plugin.json has zero third-party model/platform references",
  );

  // Verify CLI rejects missing/empty --plugin value without writing an output ZIP
  const badZipPath = path.join(tmpDir, "should-not-exist.zip");
  const badCliRun = spawnSync(
    process.execPath,
    [path.join(scriptDir, "build-openai-zip.mjs"), "--out", badZipPath, "--plugin"],
    { encoding: "utf8" },
  );
  expect(
    badCliRun.status !== 0 && !fs.existsSync(badZipPath),
    "build-openai-zip.mjs rejects missing --plugin value without writing archive",
  );

  // Verify discoverSkillEntries rejects a symlinked skills/ root directory
  const symlinkPluginRoot = path.join(tmpDir, "symlink-plugin");
  const externalSkillsDir = path.join(tmpDir, "external-skills");
  fs.mkdirSync(symlinkPluginRoot, { recursive: true });
  fs.mkdirSync(path.join(externalSkillsDir, "nuva-video"), { recursive: true });
  fs.writeFileSync(path.join(externalSkillsDir, "nuva-video", "SKILL.md"), "---\nname: nuva-video\ndescription: test\n---\n");
  fs.symlinkSync(externalSkillsDir, path.join(symlinkPluginRoot, "skills"));
  let symlinkRejected = false;
  try {
    discoverSkillEntries(symlinkPluginRoot, IMMUTABLE_PLUGIN_NAME);
  } catch {
    symlinkRejected = true;
  }
  expect(symlinkRejected, "discoverSkillEntries rejects symlinked skills/ root directory");
} catch (err) {
  fail(`OpenAI ZIP build failed: ${err.message}`);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

// 8. Optional `claude plugin validate --strict` if `claude` is on PATH
const whichClaude = spawnSync("which", ["claude"], { encoding: "utf8" });
if (whichClaude.status === 0 && whichClaude.stdout.trim()) {
  const claudeChecks = [
    {
      label: "claude plugin validate --strict . (root marketplace)",
      args: ["plugin", "validate", "--strict", repoRoot],
    },
    {
      label: "claude plugin validate --strict .claude-plugin/marketplace.json",
      args: ["plugin", "validate", "--strict", path.join(repoRoot, ".claude-plugin", "marketplace.json")],
    },
    {
      label: `claude plugin validate --profile directory --strict ${pluginRelRoot}`,
      args: ["plugin", "validate", "--profile", "directory", "--strict", pluginRoot],
    },
    {
      label: `claude plugin validate --strict ${pluginRelRoot}/.claude-plugin/plugin.json`,
      args: ["plugin", "validate", "--strict", path.join(pluginRoot, ".claude-plugin", "plugin.json")],
    },
  ];
  for (const chk of claudeChecks) {
    const run = spawnSync("claude", chk.args, { encoding: "utf8" });
    expect(
      run.status === 0,
      `${chk.label} passed${run.status === 0 ? "" : `: ${(run.stderr || run.stdout).trim()}`}`,
    );
  }
} else {
  console.log("[skip] claude CLI not found on PATH; skipping `claude plugin validate` checks");
}

// 9. Optional `codex plugin` marketplace smoke check in isolated CODEX_HOME if `codex` is on PATH
const whichCodex = spawnSync("which", ["codex"], { encoding: "utf8" });
if (whichCodex.status === 0 && whichCodex.stdout.trim()) {
  const tmpCodexHome = fs.mkdtempSync(path.join(os.tmpdir(), "nuva-codex-home-"));
  const codexEnv = { ...process.env, CODEX_HOME: tmpCodexHome };
  try {
    const addMkt = spawnSync("codex", ["plugin", "marketplace", "add", repoRoot], {
      encoding: "utf8",
      env: codexEnv,
    });
    expect(
      addMkt.status === 0,
      `codex plugin marketplace add passed${addMkt.status === 0 ? "" : `: ${(addMkt.stderr || addMkt.stdout).trim()}`}`,
    );

    const listRun = spawnSync("codex", ["plugin", "list", "--available", "--json"], {
      encoding: "utf8",
      env: codexEnv,
    });
    let listedMatch = false;
    if (listRun.status === 0) {
      try {
        const parsed = JSON.parse(listRun.stdout);
        const found = parsed.available?.find((p) => p.pluginId === `${IMMUTABLE_PLUGIN_NAME}@${MARKETPLACE_NAME}`);
        listedMatch = Boolean(
          found &&
            found.source?.path &&
            fs.realpathSync(found.source.path) === fs.realpathSync(pluginRoot),
        );
      } catch {
        listedMatch = false;
      }
    }
    expect(
      listedMatch,
      `codex plugin list --available resolves ${IMMUTABLE_PLUGIN_NAME}@${MARKETPLACE_NAME} to ${pluginRelRoot}`,
    );

    const installRun = spawnSync(
      "codex",
      ["plugin", "add", `${IMMUTABLE_PLUGIN_NAME}@${MARKETPLACE_NAME}`, "--json"],
      { encoding: "utf8", env: codexEnv },
    );
    expect(
      installRun.status === 0,
      `codex plugin add ${IMMUTABLE_PLUGIN_NAME}@${MARKETPLACE_NAME} passed${installRun.status === 0 ? "" : `: ${(installRun.stderr || installRun.stdout).trim()}`}`,
    );

    const mcpListRun = spawnSync("codex", ["mcp", "list", "--json"], {
      encoding: "utf8",
      env: codexEnv,
    });
    let mcpLoaded = false;
    if (mcpListRun.status === 0) {
      try {
        const mcpServers = JSON.parse(mcpListRun.stdout);
        const nuvaSrv = Array.isArray(mcpServers) ? mcpServers.find((s) => s.name === "nuva") : null;
        mcpLoaded = Boolean(
          nuvaSrv &&
            nuvaSrv.enabled === true &&
            nuvaSrv.transport?.url === CANONICAL_MCP_URL,
        );
      } catch {
        mcpLoaded = false;
      }
    }
    expect(
      mcpLoaded,
      `codex mcp list exposes enabled "nuva" MCP server (${CANONICAL_MCP_URL}) after plugin install`,
    );
  } finally {
    fs.rmSync(tmpCodexHome, { recursive: true, force: true });
  }
} else {
  console.log("[skip] codex CLI not found on PATH; skipping `codex plugin` marketplace checks");
}

for (const c of checks) {
  console.log(`${c.ok ? "[PASS]" : "[FAIL]"} ${c.label}`);
}

console.log(`\nSummary: ${checks.filter((c) => c.ok).length} passed, ${errors.length} failed.`);
if (errors.length > 0) {
  process.exit(1);
}
