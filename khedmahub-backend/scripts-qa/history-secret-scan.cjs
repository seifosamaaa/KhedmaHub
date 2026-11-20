// scripts-qa/history-secret-scan.cjs — scan all blobs in all local branches
// for secret-looking patterns WITHOUT printing values.
const { execSync } = require("child_process");

const patterns = [
  [/sk-[A-Za-z0-9]{20,}/, "OpenAI-style key"],
  [/re_[A-Za-z0-9]{20,}/, "Resend API key"],
  [/AKIA[0-9A-Z]{16}/, "AWS access key"],
  [/ghp_[A-Za-z0-9]{30,}/, "GitHub PAT"],
  [/gho_[A-Za-z0-9]{30,}/, "GitHub OAuth"],
  [/xox[baprs]-[A-Za-z0-9-]{10,}/, "Slack token"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "PEM private key"],
  [/eyJhbGciOi[A-Za-z0-9_.-]{40,}/, "JWT bearer token"],
  [/mysql:\/\/[^"'\s]+:[^"'\s@]+@/, "DB connection string with password"],
  [/mongodb(\+srv)?:\/\/[^"'\s]+:[^"'\s@]+@/, "Mongo connection string"],
  [/api[_-]?key["']?\s*[:=]\s*["'][A-Za-z0-9_-]{16,}["']/i, "inline api_key literal"],
];

const blobs = new Set();
const walk = (tree) => {
  let out;
  try {
    out = execSync(`git ls-tree -r ${tree}`, { encoding: "utf8", maxBuffer: 1 << 28 });
    if (tree === refs0[0]) console.error("ls-tree out len:", out.length, "first line:", JSON.stringify(out.split("\n")[0]));
  } catch (e) {
    console.error("ls-tree failed for", tree, String(e.message).slice(0, 80));
    return;
  }
  for (const line of out.split("\n")) {
    const m = line.match(/^blob ([0-9a-f]{40})\t(.+)$/);
    if (m) blobs.add(m[1] + "\t" + m[2]);
  }
};
const refs = execSync("git rev-list --all --max-count=2000", { encoding: "utf8" }).trim().split("\n");
const refs0 = refs;
console.error("refs:", refs.length, "first:", refs[0].slice(0, 8));
for (const ref of refs) {
  walk(ref);
  if (blobs.size > 200000) break;
}
console.error("blobs after walk:", blobs.size);

let scanned = 0;
const hits = [];
for (const entry of blobs) {
  const [sha, ...pathParts] = entry.split("\t");
  const p = pathParts.join("\t");
  if (!/\.(env|json|js|cjs|mjs|ts|md|txt|yml|yaml|html|sql|conf|example|log)$|Dockerfile|docker-compose/.test(p)) continue;
  if (/\.env\.example$|\.env\.production\.example$|package-lock\.json$/.test(p)) continue;
  let content;
  try {
    content = execSync(`git cat-file blob ${sha}`, { encoding: "utf8", maxBuffer: 1 << 24 });
  } catch { continue; }
  scanned++;
  for (const [re, name] of patterns) {
    if (re.test(content)) hits.push(`${name} @ ${p}`);
  }
}

console.log(JSON.stringify({ blobsListed: blobs.size, blobsScanned: scanned, hits: [...new Set(hits)] }, null, 1));
