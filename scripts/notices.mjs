// 生成 THIRD-PARTY-NOTICES.txt：列出真正打包进 main.js 的第三方库和许可证
import fs from "node:fs"; import path from "node:path"; import { build } from "esbuild";
const r = await build({ entryPoints: ["src/main.js"], bundle: true, inject: ["src/buffer-shim.js"], external: ["obsidian", "electron"], format: "cjs", target: "es2021", write: false, outfile: "x.js", metafile: true });
const used = [...new Set(Object.entries(Object.values(r.metafile.outputs)[0].inputs).filter(([, v]) => v.bytesInOutput > 0).map(([k]) => k.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0]).filter(Boolean))].sort();
let out = "Life Crumbs bundles the following third-party packages.\n";
for (const d of used) {
  const j = JSON.parse(fs.readFileSync(path.join(d, "package.json"), "utf8")), f = fs.readdirSync(d).find((x) => /^(licen[sc]e|copying)/i.test(x));
  console.log(j.name, j.version, j.license, f || "（包里没有许可证文件）");
  out += `\n${"=".repeat(70)}\n${j.name} ${j.version} (${j.license})\n\n${f ? fs.readFileSync(path.join(d, f), "utf8").trim() : `License: ${j.license}. Author: ${j.author?.name || j.author || "see package"}`}\n`;
}
fs.writeFileSync("THIRD-PARTY-NOTICES.txt", out.replace(/\r\n/g, "\n"));
