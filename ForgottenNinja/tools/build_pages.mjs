import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const root = path.resolve(import.meta.dirname, "..");
const docsDir = path.join(root, "docs");
fs.mkdirSync(docsDir, { recursive: true });

// ROMless modules only — zero copyrighted ROM or lifted PRG data
const modules = [
  "src/ppu/ppu.js",
  "src/apu/apu.js",
  "src/input/input.js",
  "src/cpu/cpu.js",
  "src/cpu/lifter.js",
  "src/rebrand/rebrand.js",
  "src/cheats/cheats.js",
  "src/storage/storage.js",
  "src/main.js",
];

function stripEsm(code) {
  return code
    .replace(/^\s*import\s+[\s\S]*?from\s+["'][^"']+["']\s*;?\s*$/gm, "")
    .replace(/^\s*import\s+["'][^"']+["']\s*;?\s*$/gm, "")
    .replace(/^\s*export\s+(?=async\s+function|const|let|var|function|class)/gm, "");
}

let bundled = "const PRG_ROM = undefined;\nconst CHR_ROM = undefined;\nconst registerSubroutines = undefined;\n";
for (const mod of modules) {
  const code = stripEsm(fs.readFileSync(path.join(root, mod), "utf8"));
  bundled += `\n// === ${mod} ===\n` + code + "\n";
}

const iife = `(() => {\n${bundled}\n})();`;
// Compile-check bundled JS so syntax errors can never ship
new vm.Script(iife, { filename: "ForgottenNinja.pages.js" });

let html = fs.readFileSync(path.join(root, "index.html"), "utf8");
html = html.replace(
  '<script type="module" src="./src/main.js"></script>',
  `<script>\n${iife}\n</script>`
);

const outPath = path.join(docsDir, "index.html");
fs.writeFileSync(outPath, html, "utf8");
console.log(`Bundled & syntax-verified ROMless Pages HTML: ${outPath} (${(html.length / 1024).toFixed(1)} KB)`);
