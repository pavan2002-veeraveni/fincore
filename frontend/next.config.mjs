import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(process.env['VERCEL'] ? {} : { output: 'standalone' }),
  outputFileTracingRoot: path.resolve(__dirname, '..'),
  transpilePackages: ['@fincore/contracts'],
  poweredByHeader: false,
};

export default nextConfig;
