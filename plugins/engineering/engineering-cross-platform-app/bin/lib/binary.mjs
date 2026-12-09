// Readers for the binary headers the release checks look at: ELF program and section headers
// (Android and Linux native libraries) and Mach-O architectures (macOS executables).

const ELF_MAGIC = 0x464c457f; // "\x7fELF" read little-endian
const PT_LOAD = 1;

/** An ELF file's class, LOAD segment alignments and section names. Throws when it is not ELF. */
export function readElf(buf) {
  if (buf.length < 52 || buf.readUInt32LE(0) !== ELF_MAGIC) throw new Error('not an ELF file');
  const is64 = buf[4] === 2;
  const little = buf[5] === 1;
  const u16 = (at) => (little ? buf.readUInt16LE(at) : buf.readUInt16BE(at));
  const u32 = (at) => (little ? buf.readUInt32LE(at) : buf.readUInt32BE(at));
  const word = (at) => (is64 ? Number(little ? buf.readBigUInt64LE(at) : buf.readBigUInt64BE(at)) : u32(at));
  const phoff = word(is64 ? 32 : 28);
  const shoff = word(is64 ? 40 : 32);
  const phentsize = u16(is64 ? 54 : 42);
  const phnum = u16(is64 ? 56 : 44);
  const shentsize = u16(is64 ? 58 : 46);
  const shnum = u16(is64 ? 60 : 48);
  const shstrndx = u16(is64 ? 62 : 50);
  const loadAligns = [];
  for (let i = 0; i < phnum; i += 1) {
    const at = phoff + i * phentsize;
    if (at + phentsize > buf.length) throw new Error('truncated program headers');
    if (u32(at) !== PT_LOAD) continue;
    loadAligns.push(word(at + (is64 ? 48 : 28)));
  }
  const sections = [];
  if (shoff && shnum && shstrndx < shnum && shoff + shnum * shentsize <= buf.length) {
    const sectionAt = (i) => shoff + i * shentsize;
    const strtab = word(sectionAt(shstrndx) + (is64 ? 24 : 16));
    for (let i = 0; i < shnum; i += 1) {
      const nameOffset = u32(sectionAt(i));
      let end = strtab + nameOffset;
      while (end < buf.length && buf[end] !== 0) end += 1;
      sections.push(buf.toString('latin1', strtab + nameOffset, end));
    }
  }
  return { bits: is64 ? 64 : 32, loadAligns, sections };
}

const CPU = new Map([
  [0x0100000c, 'arm64'],
  [0x01000007, 'x86_64'],
  [7, 'i386'],
  [12, 'arm'],
]);
const name = (type) => CPU.get(type) ?? `cpu-${type.toString(16)}`;

/** The architectures a Mach-O executable holds, sorted: one for a thin file, each slice of a fat one. */
export function machoArchs(buf) {
  if (buf.length < 8) throw new Error('not a Mach-O file');
  const big = buf.readUInt32BE(0);
  if (big === 0xcafebabe || big === 0xcafebabf) {
    const wide = big === 0xcafebabf;
    const count = buf.readUInt32BE(4);
    const archs = [];
    for (let i = 0; i < count; i += 1) archs.push(name(buf.readUInt32BE(8 + i * (wide ? 32 : 20))));
    return archs.sort();
  }
  const little = buf.readUInt32LE(0);
  if (little === 0xfeedfacf || little === 0xfeedface) return [name(buf.readUInt32LE(4))];
  throw new Error('not a Mach-O file');
}
