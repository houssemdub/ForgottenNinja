import fs from "node:fs";
import path from "node:path";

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

let bundled = "const PRG_ROM = undefined;\nconst CHR_ROM = undefined;\nconst registerSubroutines = undefined;\n";
for (const mod of modules) {
  let code = fs.readFileSync(path.join(root, mod), "utf8");
  code = code.replace(/^\s*import\s+.*?;\s*$/gm, "");
  code = code.replace(/^\s*export\s+(?=const|let|var|function|class)/gm, "");
  bundled += `\n// === ${mod} ===\n` + code + "\n";
}

let html = fs.readFileSync(path.join(root, "index.html"), "utf8");
html = html.replace(
  '<script type="module" src="./src/main.js"></script>',
  `<script>\n(() => {\n${bundled}\n})();\n</script>`
);

const outPath = path.join(docsDir, "index.html");
fs.writeFileSync(outPath, html, "utf8");
console.log(`Bundled ROMless GitHub Pages HTML: ${outPath} (${(html.length / 1024).toFixed(1)} KB)`);
