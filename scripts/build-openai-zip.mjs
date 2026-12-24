#!/usr/bin/env node
/**
 * Deterministic OpenAI Universal Plugin Directory ZIP builder (zero external dependencies).
 *
 * Usage:
 *   node scripts/build-openai-zip.mjs [--plugin nuva-video] [--out dist/nuva-video-openai-plugin.zip]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

export const MAX_OPENAI_ZIP_BYTES = 100 * 1024 * 1024; // 100 MB
const KEBAB_CASE_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const OPENAI_OAUTH_DEFAULTS = {
  "nuva-video": {
    nuva: {
      type: "oauth",
      authorizationUrl: "https://auth.nuvalab.ai/oauth2/authorize",
      tokenUrl: "https://auth.nuvalab.ai/oauth2/token",
      registrationUrl: "https://auth.nuvalab.ai/oauth2/register",
      client: {
        mode: "dcr",
      },
      resource: "https://mcp.nuvalab.ai/mcp",
      baseScopes: ["openid", "profile", "email", "offline_access"],
    },
  },
};

export function discoverSkillEntries(pluginRoot, pluginName = "nuva-video") {
  if (!KEBAB_CASE_RE.test(pluginName)) {
    throw new Error(`Invalid plugin name: ${pluginName}`);
  }
  const skillsDir = path.join(pluginRoot, "skills");
  let skillsStat;
  try {
    skillsStat = fs.lstatSync(skillsDir);
  } catch (err) {
    if (err && err.code === "ENOENT") {
      return [`skills/${pluginName}/SKILL.md`];
    }
    throw err;
  }
  if (skillsStat.isSymbolicLink()) {
    throw new Error("Symlinks are forbidden for skills/ directory.");
  }
  if (!skillsStat.isDirectory()) {
    throw new Error("skills/ entry must be a regular directory.");
  }
  const names = fs
    .readdirSync(skillsDir)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const entries = [];
  for (const slug of names) {
    const entryPath = path.join(skillsDir, slug);
    const entryStat = fs.lstatSync(entryPath);
    if (entryStat.isSymbolicLink()) {
      throw new Error(`Symlinks are forbidden inside skills/: ${slug}`);
    }
    if (!entryStat.isDirectory()) {
      continue;
    }
    if (!KEBAB_CASE_RE.test(slug)) {
      throw new Error(`Invalid skill directory name (must be kebab-case): ${slug}`);
    }
    const skillFile = path.join(entryPath, "SKILL.md");
    if (!fs.existsSync(skillFile)) {
      throw new Error(`Skill directory is missing SKILL.md: skills/${slug}`);
    }
    const skillStat = fs.lstatSync(skillFile);
    if (skillStat.isSymbolicLink() || !skillStat.isFile()) {
      throw new Error(`Skill entry must be a regular file (no symlinks): skills/${slug}/SKILL.md`);
    }
    entries.push(`skills/${slug}/SKILL.md`);
  }
  const primary = `skills/${pluginName}/SKILL.md`;
  if (!entries.includes(primary)) {
    entries.push(primary);
    entries.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  }
  return entries;
}

export function getOpenAiZipEntries(pluginName = "nuva-video", pluginRoot = null) {
  if (!KEBAB_CASE_RE.test(pluginName)) {
    throw new Error(`Invalid plugin name: ${pluginName}`);
  }
  const skillEntries = pluginRoot
    ? discoverSkillEntries(pluginRoot, pluginName)
    : [`skills/${pluginName}/SKILL.md`];
  return [
    "LICENSE",
    "README.md",
    "assets/icon-dark.png",
    "assets/icon.png",
    "assets/logo-dark.png",
    "assets/logo.png",
    "mcp.json",
    "plugin.json",
    ...skillEntries,
  ].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export const OPENAI_ZIP_ENTRIES = getOpenAiZipEntries("nuva-video");

// Standard IEEE 802.3 CRC-32 lookup table
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC32_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Builds a deterministic PKZIP archive buffer from sorted { name, data } entries.
 * Uses fixed DOS timestamp 1980-01-01 00:00:00 (time=0x0000, date=0x0021).
 */
function createDeterministicZip(entries) {
  const sorted = [...entries].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  const dosTime = 0x0000;
  const dosDate = 0x0021; // 1980-01-01

  for (const entry of sorted) {
    const nameBytes = Buffer.from(entry.name, "utf8");
    const raw = entry.data;
    const deflated = zlib.deflateRawSync(raw, { level: 9 });
    const useDeflate = deflated.length < raw.length;
    const method = useDeflate ? 8 : 0;
    const payload = useDeflate ? deflated : raw;
    const checksum = crc32(raw);

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed: 2.0
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(dosTime, 10);
    localHeader.writeUInt16LE(dosDate, 12);
    localHeader.writeUInt32LE(checksum, 14);
    localHeader.writeUInt32LE(payload.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBytes.length, 26);
    localHeader.writeUInt16LE(0, 28); // extra len

    localParts.push(localHeader, nameBytes, payload);

    // Central directory header (46 bytes + filename)
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(0x0314, 4); // version made by: UNIX, 2.0
    centralHeader.writeUInt16LE(20, 6); // version needed: 2.0
    centralHeader.writeUInt16LE(0x0800, 8); // UTF-8 flag
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(dosTime, 12);
    centralHeader.writeUInt16LE(dosDate, 14);
    centralHeader.writeUInt32LE(checksum, 16);
    centralHeader.writeUInt32LE(payload.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBytes.length, 28);
    centralHeader.writeUInt16LE(0, 30); // extra len
    centralHeader.writeUInt16LE(0, 32); // comment len
    centralHeader.writeUInt16LE(0, 34); // disk start
    centralHeader.writeUInt16LE(0, 36); // internal attrs
    centralHeader.writeUInt32LE((0o100644 << 16) >>> 0, 38); // external attrs (regular file 0644)
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBytes);
    offset += localHeader.length + nameBytes.length + payload.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(sorted.length, 8);
  eocd.writeUInt16LE(sorted.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

/**
 * Produces the OpenAI Universal Plugin Directory `mcp.json` object, injecting
 * `extensions["com.openai"].auth` metadata while keeping the on-disk `mcp.json`
 * compatible with Codex CLI local marketplace installs.
 */
export function buildOpenAiMcpJson(pluginRoot, pluginName = "nuva-video") {
  const mcpJson = JSON.parse(fs.readFileSync(path.join(pluginRoot, "mcp.json"), "utf8"));
  const serverEntries = Object.entries(mcpJson.mcpServers ?? {});
  if (serverEntries.length === 0) {
    throw new Error("mcp.json must declare at least one entry in mcpServers.");
  }

  const enrichedServers = {};
  const pluginOAuthMap = OPENAI_OAUTH_DEFAULTS[pluginName] ?? {};
  for (const [serverName, server] of serverEntries) {
    if (server.headers && Object.keys(server.headers).length > 0) {
      throw new Error(`Static headers / API keys are forbidden in mcp.json (${serverName}).`);
    }
    const existingAuth = server.extensions?.["com.openai"]?.auth;
    const defaultAuth = pluginOAuthMap[serverName];
    const auth = existingAuth ?? defaultAuth;
    if (!auth || auth.type !== "oauth" || auth.client?.mode !== "dcr") {
      throw new Error(
        `mcp.json (${serverName}) must declare OpenAI OAuth 2.1 DCR auth metadata for ZIP packaging.`,
      );
    }
    enrichedServers[serverName] = {
      ...server,
      extensions: {
        ...(server.extensions ?? {}),
        "com.openai": {
          ...(server.extensions?.["com.openai"] ?? {}),
          auth,
        },
      },
    };
  }

  return {
    ...mcpJson,
    mcpServers: enrichedServers,
  };
}

function assertOpenAiSubmissionRules(pluginRoot, pluginName) {
  // Reject forbidden files in plugin tree
  if (fs.existsSync(path.join(pluginRoot, ".app.json"))) {
    throw new Error("Forbidden .app.json found in plugin root.");
  }
  if (fs.existsSync(path.join(pluginRoot, "hooks"))) {
    throw new Error("Forbidden hooks/ directory found in plugin root.");
  }

  const pluginJson = JSON.parse(fs.readFileSync(path.join(pluginRoot, "plugin.json"), "utf8"));
  if ("hooks" in pluginJson || pluginJson.extensions?.["com.openai"]?.hooks) {
    throw new Error("Lifecycle hooks are forbidden in OpenAI Universal Plugin Directory packages.");
  }

  return buildOpenAiMcpJson(pluginRoot, pluginName);
}

export function buildOpenAiZip({ pluginRoot, outFile, pluginName = "nuva-video" }) {
  const openAiMcpJson = assertOpenAiSubmissionRules(pluginRoot, pluginName);

  const zipEntries = getOpenAiZipEntries(pluginName, pluginRoot);
  const entries = [];
  for (const rel of zipEntries) {
    if (rel.endsWith(".app.json") || rel.startsWith("hooks/")) {
      throw new Error(`Refusing to package forbidden entry: ${rel}`);
    }
    if (rel === "mcp.json") {
      const data = Buffer.from(JSON.stringify(openAiMcpJson, null, 2) + "\n", "utf8");
      entries.push({ name: rel, data });
      continue;
    }
    const abs = path.join(pluginRoot, rel);
    if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
      throw new Error(`Required OpenAI ZIP entry missing: ${rel}`);
    }
    const data = fs.readFileSync(abs);
    if (data.length === 0) {
      throw new Error(`Required OpenAI ZIP entry is empty: ${rel}`);
    }
    entries.push({ name: rel, data });
  }

  const zipBuf = createDeterministicZip(entries);
  if (zipBuf.length > MAX_OPENAI_ZIP_BYTES) {
    throw new Error(
      `OpenAI ZIP exceeds 100 MB limit (${zipBuf.length} > ${MAX_OPENAI_ZIP_BYTES} bytes).`,
    );
  }

  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, zipBuf);

  return {
    outFile,
    bytes: zipBuf.length,
    entries: entries.map((e) => e.name),
  };
}

function parseCliArgs(args) {
  let pluginName = "nuva-video";
  let outFile = null;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--plugin") {
      const next = args[i + 1];
      if (!next || !next.trim() || next.startsWith("--")) {
        throw new Error(
          "Usage error: --plugin requires a non-empty kebab-case plugin name (e.g. --plugin nuva-video).",
        );
      }
      pluginName = next.trim();
      i++;
    } else if (arg === "--out") {
      const next = args[i + 1];
      if (!next || !next.trim() || next.startsWith("--")) {
        throw new Error("Usage error: --out requires a non-empty output file path.");
      }
      outFile = path.resolve(next.trim());
      i++;
    } else {
      throw new Error(
        `Usage error: unrecognized argument "${arg}". Expected [--plugin <name>] [--out <path>].`,
      );
    }
  }
  return { pluginName, outFile };
}

function main() {
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(scriptDir, "..");

  const { pluginName, outFile } = parseCliArgs(process.argv.slice(2));
  if (!KEBAB_CASE_RE.test(pluginName)) {
    throw new Error(`Invalid --plugin name (must be kebab-case): ${pluginName}`);
  }

  const pluginRoot = path.join(repoRoot, "plugins", pluginName);
  if (!fs.existsSync(pluginRoot) || !fs.statSync(pluginRoot).isDirectory()) {
    throw new Error(`Plugin directory not found: ${pluginRoot}`);
  }

  const resolvedOut = outFile ?? path.join(repoRoot, "dist", `${pluginName}-openai-plugin.zip`);
  const result = buildOpenAiZip({ pluginRoot, outFile: resolvedOut, pluginName });
  const kb = (result.bytes / 1024).toFixed(1);
  console.log(
    `Built OpenAI plugin ZIP for ${pluginName}: ${result.outFile} (${kb} KiB, ${result.entries.length} files)`,
  );
}

function isDirectInvocation() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  }
}

if (isDirectInvocation()) {
  try {
    main();
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
