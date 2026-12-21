import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  plugins: [{
    name: 'local-entry',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return html.replace('<link rel="stylesheet" href="./app.css">', '')
          .replace('<script defer src="./app.js"></script>', '<script type="module" src="/src/main.ts"></script>');
      }
    }
  }],
  build: {
    lib: { entry: 'src/main.ts', name: 'EliteInvoicerPro', formats: ['iife'], fileName: () => 'app.js', cssFileName: 'app' },
    outDir: 'dist'
  }
});
