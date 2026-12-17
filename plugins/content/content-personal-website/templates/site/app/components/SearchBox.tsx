'use client';

import { useEffect, useRef, useState } from 'react';
import MiniSearch from 'minisearch';

interface Record { id: string; kind: string; title: string; excerpt: string; tags: string[]; url: string }

// Keyword search in the browser over public/search-index.json. The index is
// fetched once, on first focus, so pages that never search never pay for it.
export default function SearchBox() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Record[]>([]);
  const [failed, setFailed] = useState(false);
  const index = useRef<{ mini: MiniSearch<Record>; byId: Map<string, Record> } | null>(null);
  const loading = useRef<Promise<void> | null>(null);

  const load = () => {
    loading.current ??= fetch('/search-index.json')
      .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<Record[]>; })
      .then((list) => {
        const mini = new MiniSearch<Record>({ fields: ['title', 'excerpt', 'tags'], searchOptions: { boost: { title: 2 }, prefix: true, fuzzy: 0.2 } });
        mini.addAll(list);
        index.current = { mini, byId: new Map(list.map((r) => [r.id, r])) };
      })
      .catch(() => { setFailed(true); loading.current = null; });
    return loading.current;
  };

  useEffect(() => {
    const q = query.trim();
    if (!q) { setResults([]); return; }
    let live = true;
    load().then(() => {
      if (!live || !index.current) return;
      const { mini, byId } = index.current;
      setResults(mini.search(q).slice(0, 10).map((r) => byId.get(String(r.id))!).filter(Boolean));
    });
    return () => { live = false; };
  }, [query]);

  return (
    <div role="search" className="mb-10">
      <label htmlFor="site-search" className="sr-only">Search the site</label>
      <input
        id="site-search"
        type="search"
        placeholder="Search posts, tutorials and projects"
        value={query}
        onFocus={load}
        onChange={(e) => setQuery(e.target.value)}
        className="w-full rounded-card border border-line bg-surface px-4 py-2 placeholder:text-muted"
      />
      {failed && <p className="mt-2 text-sm text-muted">Search is unavailable right now.</p>}
      {query.trim() && !failed && (
        <ul className="mt-4 space-y-3" aria-live="polite">
          {results.length === 0 && <li className="text-muted">No matches.</li>}
          {results.map((r) => (
            <li key={r.id}>
              <a href={r.url} className="font-medium hover:text-accent">{r.title}</a>
              <span className="ml-2 text-xs uppercase text-muted">{r.kind}</span>
              <p className="text-sm text-muted">{r.excerpt}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
