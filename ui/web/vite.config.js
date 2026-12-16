import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

// 개발 서버에서만 쓰는 로컬 pokemons.json.gz 탐색 경로.
// (배포 시에는 deploy.yml 이 gh-pages 의 data/pokemons.json.gz 를 그대로 유지한다.)
const localDataCandidates = [
  path.resolve(root, '.cache/pokemons.json.gz'),
  path.resolve(root, '../../_pd_inspect/pokemons.json.gz'),
  path.resolve(root, '../../../_pd_inspect/pokemons.json.gz'),
  path.resolve(root, 'public/data/pokemons.json.gz'),
];

function serveLocalPokemonData() {
  return {
    name: 'pokemon-dictionary-local-data',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url || '').split('?')[0];
        if (!url.endsWith('/data/pokemons.json.gz')) return next();
        const file = localDataCandidates.find((candidate) => fs.existsSync(candidate));
        if (!file) return next();
        res.setHeader('Content-Type', 'application/gzip');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('ETag', `"local-${fs.statSync(file).size}"`);
        fs.createReadStream(file).pipe(res);
      });
    },
  };
}

export default defineConfig({
  // GitHub Pages(/pokemon-dictionary/)와 Cloudflare Pages(/) 어느 경로에서도 동작하도록 상대 경로 사용
  base: './',
  plugins: [serveLocalPokemonData()],
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
  build: {
    outDir: 'dist',
    target: 'es2020',
    sourcemap: false,
  },
});
