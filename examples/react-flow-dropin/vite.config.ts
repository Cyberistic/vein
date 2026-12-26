import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const nm = (pkg: string) => fileURLToPath(new URL(`./node_modules/${pkg}`, import.meta.url))

export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: {
    alias: {
      react: nm('react'),
      'react-dom': nm('react-dom'),
    },
    dedupe: ['react', 'react-dom'],
  },
  server: {
    host: '127.0.0.1',
    port: 5181,
    strictPort: false,
    fs: {
      allow: ['../..'],
    },
  },
})
