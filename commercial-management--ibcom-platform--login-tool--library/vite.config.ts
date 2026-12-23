import dts from 'vite-plugin-dts';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [dts({ tsconfigPath: 'tsconfig.build.json', entryRoot: 'src' })],
  build: {
    target: 'es2020',
    sourcemap: true,
    minify: false,
    lib: {
      formats: ['es'],
      // Entry names mirror src/ so that each .js sits next to its .d.ts in dist/.
      entry: {
        index: 'src/index.ts',
        'components/index': 'src/components/index.ts',
      },
    },
    rolldownOptions: {
      output: {
        chunkFileNames: 'chunks/[name]-[hash].js',
      },
    },
  },
});
