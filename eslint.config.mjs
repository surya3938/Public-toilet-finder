import { defineConfig } from 'eslint/config'
import base from '@dataport/eslint-config-geodev'
import browser from '@dataport/eslint-config-geodev/browser'
import node from '@dataport/eslint-config-geodev/node'
import typescript from '@dataport/eslint-config-geodev/typescript'
import vue from '@dataport/eslint-config-geodev/vue'

export default defineConfig(
	{ files: ['src/**/*.ts', 'src/**/*.vue'], extends: [base, browser, typescript], languageOptions: { parserOptions: { extraFileExtensions: ['.vue'] } } },
	{ files: ['src/**/*.vue'], extends: [vue], rules: { 'vue/html-indent': ['error', 'tab'] } },
	{ files: ['vite.config.ts'], extends: [base, node, typescript], languageOptions: { parserOptions: { extraFileExtensions: ['.vue'] } } },
)
