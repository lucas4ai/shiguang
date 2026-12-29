import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        // Async copy keeps Vite 8's native (rolldown) teardown stable on Windows.
      async closeBundle(error?: Error): Promise<void> {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            await fs.promises.cp(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    build: {
      // R6：拆包把 1.5MB 单文件主包拆成多个 ≤~350KB 的稳定 vendor chunk，
      // 避免任何慢网络/代理下「一个大 JS 写不完」直接白屏（详见 docs/design/typography.md / deployment README）。
      rolldownOptions: {
        output: {
          codeSplitting: {
            maxSize: 320 * 1024,
            groups: [
              { name: 'vendor-react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 40 },
              // mermaid：必须整包落进一个不按体积拆分的 chunk。
              // maxSize 拆包会把 mermaid.core 内部互相循环 import 的模块切成多个 chunk，
              // 模块顶层 `getConfig()` 在依赖 chunk 求值完成前被调用 → 生产构建里
              // 抛 “x is not a function”（Safari/Chrome 都一样，dev 预打包是单文件所以不复现）。
              // 见 src/components/MermaidBlock.tsx 与 src/utils/mermaidDiagram.test.ts。
              {
                name: 'vendor-mermaid',
                test: /[\\/]node_modules[\\/]mermaid[\\/]/,
                priority: 50,
                maxSize: Infinity,
                includeDependenciesRecursively: false,
              },
              { name: 'vendor-katex', test: /[\\/]node_modules[\\/]katex[\\/]/, priority: 35 },
              // R12：Radix / floating-ui 只被懒加载的图谱 Tooltip 与 `?` 快捷键 Dialog 使用，
              // 单独成组避免被并进首屏共享 vendor chunk（默认不进首屏）。
              {
                name: 'vendor-radix',
                test: /[\\/]node_modules[\\/](@radix-ui|@floating-ui|react-remove-scroll|react-remove-scroll-bar|aria-hidden|react-focus-guards|react-focus-scope|react-dismissable-layer|react-popper|react-portal|react-presence|react-primitive|react-slot|react-context|react-compose-refs|react-use-controllable-state|react-use-layout-effect|react-use-callback-ref|react-use-escape-keydown|react-hide-at-focus-outside|use-callback-ref|use-sidecar)[\\/]/,
                priority: 20,
              },
              { name: 'vendor-icons', test: /[\\/]node_modules[\\/]lucide-react[\\/]/, priority: 30 },
              { name: 'vendor', test: /[\\/]node_modules[\\/]/, priority: 10 },
            ],
          },
        },
      },
    },
    optimizeDeps: {
      include: ['react', 'react-dom', 'react-dom/client', 'lucide-react'],
    },
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: {
        '@': path.resolve(__dirname, '.'),
        '@shiguang/core': path.resolve(__dirname, 'packages/core/src/index.ts'),
        '@shiguang/spec': path.resolve(__dirname, 'packages/spec'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
