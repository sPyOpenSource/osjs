import fs from "node:fs";
import path from "node:path";
import wabtFactory from "wabt";

const rootDir = process.cwd();
const watPath = path.join(rootDir, "src", "wasm", "engine.wat");
const outPath = path.join(rootDir, "src", "wasm", "engine.wasm");

const wabt = await wabtFactory();
const watSource = fs.readFileSync(watPath, "utf8");
const parsed = wabt.parseWat(watPath, watSource, {
  mutable_globals: true,
});
const { buffer } = parsed.toBinary({ write_debug_names: false });
fs.writeFileSync(outPath, Buffer.from(buffer));
console.log(`Compiled ${path.relative(rootDir, outPath)} (${buffer.byteLength} bytes)`);
parsed.destroy();
