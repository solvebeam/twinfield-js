// Renders src/assets/og-image.svg to public/og-image.png, the social preview image.

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const docsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

await sharp(path.join(docsDir, 'src/assets/og-image.svg')).png().toFile(path.join(docsDir, 'public/og-image.png'));

console.log('Rendered src/assets/og-image.svg → public/og-image.png.');
