import esbuild from "esbuild";
import { copyFileSync, mkdirSync } from "node:fs";

const watch = process.argv.includes("--watch");
mkdirSync("dist", { recursive: true });
const copyAssets = {
  name: "copy-assets",
  setup(build) {
    build.onEnd(() => {
      for (const f of ["manifest.json", "styles.css"]) copyFileSync(f, `dist/${f}`);
    });
  },
};
const ctx = await esbuild.context({
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: ["obsidian", "electron"],
  format: "cjs",
  target: "es2021",
  sourcemap: watch ? "inline" : false,
  outfile: "dist/main.js",
  logLevel: "info",
  plugins: [copyAssets],
});
if (watch) await ctx.watch();
else {
  await ctx.rebuild();
  await ctx.dispose();
}
