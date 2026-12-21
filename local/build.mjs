import { mkdirSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const entryPoint = resolve(rootDir, "local", "cli.ts");
const outFile = resolve(rootDir, "skills", "cognitive-bridge", "scripts", "cb.mjs");

mkdirSync(dirname(outFile), { recursive: true });

await build({
	entryPoints: [entryPoint],
	outfile: outFile,
	bundle: true,
	platform: "node",
	format: "esm",
	target: "node22",
	minify: true,
	legalComments: "none",
	external: ["node:*"],
	banner: {
		js: "#!/usr/bin/env node\n",
	},
});

const sizeKb = (statSync(outFile).size / 1024).toFixed(1);
console.log(`Built ${outFile} (${sizeKb} KiB)`);
