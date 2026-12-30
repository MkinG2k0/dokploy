import { defineConfig } from "vitest/config";
export default defineConfig({
	test: {
		include: ["__test__/deploybox/features.test.ts"],
		environment: "node",
	},
});
