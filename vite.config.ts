import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

const geoServerPath = '/geoserver'

// https://vite.dev/config/
export default defineConfig({
	plugins: [vue()],
	server: {
		proxy: {
			[geoServerPath]: 'http://localhost:8080',
		},
	},
})
