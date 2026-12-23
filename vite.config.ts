import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(__dirname);

export default defineConfig({
  // Keep the original static pages in the production bundle alongside the
  // React scaffold. GitHub Pages serves these entry points directly.
  base: '/',
  plugins: [
    react(),
    {
      name: 'cv-download-paths',
      // The source page is also served directly by GitHub Pages. Vite copies
      // public/cv/ to cv/ in the built site, so adjust download links there.
      transformIndexHtml(html, { filename }) {
        return filename === resolve(root, 'cv/index.html')
          ? html.split('../public/cv/').join('./')
          : html;
      },
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'files/Whitfield-Heap_Ben_CV.pdf',
          source: readFileSync(resolve(root, 'public/cv/Ben-Whitfield-Heap-CV.pdf')),
        });
      },
    },
  ],
  build: {
    rollupOptions: {
      input: {
        home: resolve(root, 'index.html'),
        chapter1: resolve(root, 'chapter1/index.html'),
        chapter2: resolve(root, 'chapter2/index.html'),
        chapter3: resolve(root, 'chapter3/index.html'),
        chapter4: resolve(root, 'chapter4/index.html'),
        iris: resolve(root, 'iris.html'),
        cv: resolve(root, 'cv/index.html'),
        portfolio: resolve(root, 'portfolio/index.html'),
      },
    },
  },
});
