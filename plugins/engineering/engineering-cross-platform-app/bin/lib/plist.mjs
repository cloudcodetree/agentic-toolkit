// Reads a property list: XML directly, binary through macOS's plutil when it is there.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (text) => text.replace(/&(amp|lt|gt|quot|apos);/g, (_, name) => ENTITIES[name]);
const TAGS = new Set(['dict', 'array', 'key', 'string', 'integer', 'real', 'true', 'false', 'date', 'data']);

function tokenize(text) {
  const tokens = [];
  for (const [raw] of text.matchAll(/<[^>]*>|[^<]+/g)) {
    if (!raw.startsWith('<')) { tokens.push({ text: raw }); continue; }
    const tag = /^<(\/?)([a-zA-Z]+)[^>]*?(\/?)>$/.exec(raw);
    if (tag && TAGS.has(tag[2])) tokens.push({ tag: tag[2], close: tag[1] === '/', empty: tag[3] === '/' });
  }
  return tokens;
}

/** Parses XML plist text into plain values: dict, array, string, integer, real, true, false, date, data. */
export function parsePlistXml(text) {
  if (!text.includes('<plist')) throw new Error('not an XML plist');
  const tokens = tokenize(text);
  let i = 0;
  const skipBlank = () => { while (tokens[i]?.text !== undefined && !tokens[i].text.trim()) i += 1; };
  const textUntil = (tag) => {
    let out = '';
    while (i < tokens.length && !(tokens[i].close && tokens[i].tag === tag)) { out += tokens[i].text ?? ''; i += 1; }
    if (i >= tokens.length) throw new Error(`malformed plist: no </${tag}>`);
    i += 1;
    return decode(out);
  };
  const value = () => {
    skipBlank();
    const token = tokens[i];
    if (!token?.tag || token.close) throw new Error('malformed plist');
    i += 1;
    const { tag, empty } = token;
    if (tag === 'true' || tag === 'false') {
      if (!empty) textUntil(tag);
      return tag === 'true';
    }
    if (tag === 'dict' || tag === 'array') {
      const out = tag === 'dict' ? {} : [];
      if (empty) return out;
      for (;;) {
        skipBlank();
        if (tokens[i]?.close && tokens[i].tag === tag) { i += 1; return out; }
        if (tag === 'array') { out.push(value()); continue; }
        if (tokens[i]?.tag !== 'key') throw new Error('malformed plist: a dict value with no key');
        i += 1;
        const key = textUntil('key');
        out[key] = value();
      }
    }
    const body = empty ? '' : textUntil(tag);
    if (tag === 'integer') return Number.parseInt(body, 10);
    if (tag === 'real') return Number.parseFloat(body);
    return body;
  };
  return value();
}

/** Reads a plist file, converting a binary one with plutil. */
export function readPlist(path) {
  const buf = readFileSync(path);
  if (buf.subarray(0, 6).toString('latin1') === 'bplist') {
    // An absolute path never starts with "-", so plutil cannot read it as an option.
    const convert = spawnSync('plutil', ['-convert', 'xml1', '-o', '-', resolve(path)], { encoding: 'utf8' });
    if (convert.error || convert.status !== 0) throw new Error(`${path} is a binary plist and plutil could not convert it`);
    return parsePlistXml(convert.stdout);
  }
  return parsePlistXml(buf.toString('utf8'));
}
