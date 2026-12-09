export default {
  sourceDir: ".",
  artifactsDir: "dist",
  ignoreFiles: [
    "package.json",
    "package-lock.json",
    "node_modules",
    "tests",
    "docs",
    "docs/**",
    "dist",
    "web-ext-artifacts",
    "README.md",
    "agent-checks.json",
    ".git",
    ".gitignore",
    "web-ext-config.js",
    "web-ext-config.cjs",
    "web-ext-config.mjs"
  ],
  build: {
    overwriteDest: true,
    filename: "anigamer-plus-firefox-{version}.xpi"
  }
};
