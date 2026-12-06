// Stages the npm packages for publishing, checks what each would pack, and
// with `--publish` publishes them in dependency order.
//
// Usage: bun scripts/npm-packages.mjs <out dir> [--publish]
//
// A package is published when its package.json has `publishConfig`. In the
// workspace, its `exports` name the TypeScript sources, so Storybook, Vitest
// and the pages' Vite builds read them as they are. The staged copy is what
// npm sees: `publishConfig.exports` replaces `exports` (as pnpm and Yarn do;
// npm does not), and a `workspace:` dependency becomes the version that
// package.json holds, which the release stamps from the tag. npm does not
// understand `workspace:`, so a package published from its own directory
// would not install.
//
// Each staged package is packed with `bun pm pack` and its tarball checked:
// every export target is packed, it carries JavaScript and declarations, and no source,
// test or `workspace:` dependency. Run `just packages` first to build them.

import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const publish = args.includes("--publish");
const out = args.find((arg) => !arg.startsWith("--"));
if (out === undefined) {
  console.error("usage: bun scripts/npm-packages.mjs <out dir> [--publish]");
  process.exit(2);
}

const dependencyFields = ["dependencies", "peerDependencies", "optionalDependencies"];

/** Every workspace package, by name. */
const workspace = new Map();
for (const dir of readdirSync(join(root, "packages")).sort()) {
  const path = join(root, "packages", dir, "package.json");
  if (!existsSync(path)) continue;
  const manifest = JSON.parse(readFileSync(path, "utf8"));
  workspace.set(manifest.name, { dir: join(root, "packages", dir), manifest });
}
const published = [...workspace.values()].filter((p) => p.manifest.publishConfig !== undefined);

/** The published packages, each after the workspace packages it depends on. */
function dependencyOrder(packages) {
  const order = [];
  const visit = (pkg, path) => {
    if (order.includes(pkg)) return;
    if (path.includes(pkg))
      throw new Error(`dependency cycle: ${path.map((p) => p.manifest.name)}`);
    for (const name of workspaceDependencies(pkg.manifest)) {
      const dependency = workspace.get(name);
      if (dependency !== undefined && packages.includes(dependency)) {
        visit(dependency, [...path, pkg]);
      }
    }
    order.push(pkg);
  };
  for (const pkg of packages) visit(pkg, []);
  return order;
}

function workspaceDependencies(manifest) {
  return dependencyFields.flatMap((field) =>
    Object.entries(manifest[field] ?? {})
      .filter(([, spec]) => spec.startsWith("workspace:"))
      .map(([name]) => name),
  );
}

/** The manifest npm publishes: the publish-time exports, workspace versions resolved. */
function publishedManifest(manifest) {
  const { exports, ...publishConfig } = manifest.publishConfig;
  const result = { ...manifest, exports: exports ?? manifest.exports, publishConfig };
  for (const field of dependencyFields) {
    if (result[field] === undefined) continue;
    result[field] = Object.fromEntries(
      Object.entries(result[field]).map(([name, spec]) => {
        if (!spec.startsWith("workspace:")) return [name, spec];
        const dependency = workspace.get(name);
        if (dependency?.manifest.publishConfig === undefined) {
          throw new Error(`${manifest.name} depends on ${name}, which is not published`);
        }
        return [name, dependency.manifest.version];
      }),
    );
  }
  return result;
}

/** Every path an export names, through conditions. */
function exportTargets(exports) {
  if (typeof exports === "string") return [exports];
  return Object.values(exports).flatMap(exportTargets);
}

function stage(pkg) {
  const dir = resolve(out, basename(pkg.dir));
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const manifest = publishedManifest(pkg.manifest);
  for (const entry of manifest.files ?? []) {
    const from = join(pkg.dir, entry);
    if (!existsSync(from)) {
      throw new Error(`${manifest.name}: ${entry} is missing (run \`just packages\`)`);
    }
    cpSync(from, join(dir, entry), { recursive: true });
  }
  cpSync(join(root, "LICENSE"), join(dir, "LICENSE"));
  // The packages are described together, so each page on npm shows the
  // repository's README rather than nothing.
  cpSync(join(root, "README.md"), join(dir, "README.md"));
  writeFileSync(join(dir, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  return { dir, manifest };
}

/** The paths in the package's tarball, relative to the package. */
async function packedFiles(dir) {
  const into = mkdtempSync(join(tmpdir(), "npm-pack-"));
  try {
    const tarball = execFileSync(
      "bun",
      ["pm", "pack", "--destination", into, "--quiet", "--ignore-scripts"],
      { cwd: dir, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] },
    ).trim();
    const archive = new Bun.Archive(await Bun.file(tarball).bytes());
    return [...(await archive.files()).keys()].map((path) => path.replace(/^package\//, ""));
  } finally {
    rmSync(into, { recursive: true, force: true });
  }
}

async function check({ dir, manifest }) {
  const packed = new Set(await packedFiles(dir));
  const failures = [];
  for (const target of exportTargets(manifest.exports)) {
    const path = target.replace(/^\.\//, "");
    if (!packed.has(path)) failures.push(`export ${target} is not packed`);
  }
  const files = [...packed];
  if (!packed.has("README.md")) failures.push("no README.md is packed");
  if (!files.some((f) => f.endsWith(".js"))) failures.push("no JavaScript is packed");
  if (!files.some((f) => f.endsWith(".d.ts"))) failures.push("no declarations are packed");
  for (const f of files) {
    if (f.endsWith(".ts") && !f.endsWith(".d.ts")) failures.push(`${f} is a source and is packed`);
    if (/\.test\./.test(f)) failures.push(`${f} is a test and is packed`);
  }
  for (const name of workspaceDependencies(manifest)) {
    failures.push(`${name} is still a workspace: dependency`);
  }
  if (failures.length > 0) {
    throw new Error(`${manifest.name}@${manifest.version}:\n  ${failures.join("\n  ")}`);
  }
  console.log(`${manifest.name}@${manifest.version}: ${files.length} files`);
}

/** Whether the registry already has this version, so a re-run skips it. */
function isPublished({ manifest }) {
  try {
    const found = execFileSync("bun", ["info", `${manifest.name}@${manifest.version}`, "version"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return found.trim() === manifest.version;
  } catch {
    return false;
  }
}

try {
  const staged = dependencyOrder(published).map(stage);
  for (const pkg of staged) await check(pkg);
  if (publish) {
    for (const pkg of staged) {
      if (isPublished(pkg)) {
        console.log(`${pkg.manifest.name}@${pkg.manifest.version} is already published`);
        continue;
      }
      // npm, not `bun publish`: Bun cannot yet record provenance, and does not
      // exchange the job's OIDC claim for a token (trusted publishing), so it
      // would need a stored token and publish without provenance.
      execFileSync("npm", ["publish", "--provenance", "--access", "public"], {
        cwd: pkg.dir,
        stdio: "inherit",
      });
    }
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
