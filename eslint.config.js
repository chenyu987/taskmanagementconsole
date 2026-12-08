import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist", "convex/_generated", "node_modules"] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: { ecmaVersion: 2022, globals: { ...globals.browser, ...globals.node } },
    plugins: { "react-hooks": reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
    },
  },
  {
    // 输入法：中文输入法里按回车是确认选字，不能当成回车。判断回车一律用 src/lib/keys.ts 的 isEnterKey
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/keys.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "BinaryExpression[right.value='Enter'], BinaryExpression[left.value='Enter'], SwitchCase[test.value='Enter']",
          message: "判断回车请用 src/lib/keys.ts 的 isEnterKey（中文输入法确认选字的回车不能触发；见 CLAUDE.md）",
        },
      ],
    },
  },
  {
    // 秒开：前端的 useQuery 一律从 src/lib/useQuery.ts 导入（先显示这台设备上次的数据）
    files: ["src/**/*.{ts,tsx}"],
    ignores: ["src/lib/useQuery.ts", "src/lib/useMutation.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "convex/react", importNames: ["useQuery"], message: "请从 @/lib/useQuery 导入 useQuery（秒开缓存，见 CLAUDE.md）" },
            { name: "convex/react", importNames: ["useMutation"], message: "请从 @/lib/useMutation 导入 useMutation（修改立刻显示，见 CLAUDE.md）" },
          ],
        },
      ],
    },
  },
  {
    // 权限规则：公开函数只能用 lib/functions.ts 的 authedQuery / authedMutation
    files: ["convex/**/*.ts"],
    ignores: ["convex/lib/functions.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["**/_generated/server"],
              importNames: ["query", "mutation", "action", "httpAction"],
              message: "公开函数请用 convex/lib/functions.ts 的 authedQuery / authedMutation（见 CLAUDE.md 权限规则）",
            },
          ],
        },
      ],
    },
  },
);
