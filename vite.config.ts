import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
	plugins: [cloudflare()],
	fmt: {
		useTabs: true,
		ignorePatterns: ["skills/cognitive-bridge/scripts/cb.mjs"],
	},
	lint: {
		ignorePatterns: ["skills/cognitive-bridge/scripts/cb.mjs"],
		options: { typeAware: true, typeCheck: true },
	},
});
