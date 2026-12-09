import { readFileSync } from 'node:fs';
import path from 'node:path';
import typography from '@tailwindcss/typography';
import plugin from 'tailwindcss/plugin';

// design/tokens.json is the one source of colour, type and spacing decisions.
const tokens = JSON.parse(readFileSync(path.join(process.cwd(), 'design', 'tokens.json'), 'utf8'));
const vars = (set) => Object.fromEntries(Object.entries(set).map(([name, value]) => [`--color-${name}`, value]));
const names = Object.keys(tokens.color.light);

/** @type {import('tailwindcss').Config} */
export default {
  content: ['./app/**/*.{ts,tsx}', './content/**/*.mdx', './mdx-components.tsx'],
  theme: {
    extend: {
      colors: Object.fromEntries(names.map((name) => [name, `var(--color-${name})`])),
      fontFamily: tokens.font,
      borderRadius: tokens.radius,
      maxWidth: { measure: tokens.measure },
    },
  },
  plugins: [
    typography,
    plugin(({ addBase }) => addBase({
      ':root': vars(tokens.color.light),
      '@media (prefers-color-scheme: dark)': { ':root': vars(tokens.color.dark) },
    })),
  ],
};
