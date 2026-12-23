// Regras iniciais de correção, sem reformatar ou migrar o código legado.
module.exports = [
  { ignores: ["node_modules/**", "assets/**", "bin/**", "coverage/**", "backup*/**"] },
  {
    files: ["**/*.js", "**/*.cjs"],
    languageOptions: { ecmaVersion: 2024, sourceType: "commonjs" },
    rules: {
      "no-dupe-keys": "error",
      "no-duplicate-case": "error",
      "no-unreachable": "error",
      "no-unsafe-finally": "error",
      "valid-typeof": "error",
    },
  },
];
