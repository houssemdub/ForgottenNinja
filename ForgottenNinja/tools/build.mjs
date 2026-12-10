import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const distDir = path.join(root, "dist");
fs.mkdirSync(distDir, { recursive: true });

const modules = [
  "src/rom_data.js",
  "src/ppu/ppu.js",
  "src/apu/apu.js",
  "src/input/input.js",
  "src/cpu/cpu.js",
  "src/cpu/recompiled.js",
  "src/rebrand/rebrand.js",
  "src/cheats/cheats.js",
  "src/storage/storage.js",
  "src/main.js",
];

let bundled = "";
for (const mod of modules) {
  let code = fs.readFileSync(path.join(root, mod), "utf8");
  // Strip ES module import/export statements for single-file IIFE bundle
  code = code.replace(/^\s*import\s+.*?;\s*$/gm, "");
  code = code.replace(/^\s*export\s+(?=const|let|var|function|class)/gm, "");
  bundled += `\n// === ${mod} ===\n` + code + "\n";
}

let html = fs.readFileSync(path.join(root, "index.html"), "utf8");
html = html.replace(
  '<script type="module" src="./src/main.js"></script>',
  `<script>\n(() => {\n${bundled}\n})();\n</script>`
);

const outPath = path.join(distDir, "ForgottenNinja.html");
fs.writeFileSync(outPath, html, "utf8");
console.log(`Bundled standalone HTML: ${outPath} (${(html.length / 1024).toFixed(1)} KB)`);
