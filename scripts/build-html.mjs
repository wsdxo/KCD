import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const templatePath = path.join(root, 'template.html');
const outPath = path.join(root, 'index.html');
const template = fs.readFileSync(templatePath, 'utf8');
const script = '<script type="module" src="/src/client/main.ts"></script>';
if (!template.includes('<!--SCRIPT-->')) {
  throw new Error('template.html is missing <!--SCRIPT--> placeholder');
}
fs.writeFileSync(outPath, template.replace('<!--SCRIPT-->', script), 'utf8');
console.log('Generated index.html from template.html');
