// Explicit allowlist: files from private reviews, worlds or local caches must
// never be discovered by a wildcard and served as part of this build.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';
const root = fileURLToPath(new URL('..', import.meta.url));
const input = path.join(root, 'docs'),
  output = path.join(root, 'dist');
import { publicFiles as files } from './files.mjs';
function check(dir, prefix = '') {
  if (!fs.existsSync(dir)) return;
  if (!fs.lstatSync(dir).isDirectory()) throw Error('Expected a directory at ' + prefix);
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const name = prefix + entry.name;
    if (
      dir === input &&
      name === '.nojekyll' &&
      entry.isFile() &&
      !fs.statSync(path.join(dir, name)).size
    )
      continue;
    if (entry.isDirectory() && files.some((f) => f.startsWith(name + '/')))
      check(path.join(dir, entry.name), name + '/');
    else if (!entry.isFile() || !files.includes(name))
      throw Error('Unexpected path in build tree: ' + name);
  }
}
check(input);
check(output);
const bundle = files.map((name) => {
  const bytes = fs.readFileSync(path.join(input, name));
  if (name.endsWith('.js')) new Script(bytes.toString('utf8'), { filename: name });
  return [name, bytes];
});
for (const [file, bytes] of bundle) {
  const target = path.join(output, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  if (fs.existsSync(target) && fs.lstatSync(target).nlink !== 1)
    throw Error('Unexpected hard link: ' + file);
  fs.writeFileSync(target, bytes);
}
console.log('Built ' + bundle.length + ' verified static files in dist/.');
