import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import {copyFileSync,existsSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';

const logoPath=resolve('public/brand/iss-logo.png');
const suppliedLogo=process.env.WORKFORCE360_LOGO ||
  'C:/Users/ewis/AppData/Local/Temp/codex-clipboard-33935105-2d7f-4b3d-8300-6c230ec7310f.png';
if(!existsSync(logoPath)&&existsSync(suppliedLogo)){
  mkdirSync(resolve('public/brand'),{recursive:true});
  copyFileSync(suppliedLogo,logoPath);
}

export default defineConfig({
  plugins:[react(),tailwind()],
  resolve:{alias:{'@':resolve('src')}},
  server:{host:'127.0.0.1',port:5173,strictPort:true,proxy:{'/api':'http://127.0.0.1:4100'}}
});
