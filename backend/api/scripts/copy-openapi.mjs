import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoOpenApi = path.resolve(__dirname, '../../../docs/openapi.yaml');
const targets = [
  path.resolve(__dirname, '../docs/openapi.yaml'),
  path.resolve(__dirname, '../dist/openapi.yaml'),
  path.resolve(__dirname, '../src/openapi.yaml'),
];

if (fs.existsSync(repoOpenApi)) {
  for (const dst of targets) {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(repoOpenApi, dst);
  }
}
