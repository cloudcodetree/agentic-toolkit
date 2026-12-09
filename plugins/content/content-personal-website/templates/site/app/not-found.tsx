import Link from 'next/link';

export default function NotFound() {
  return (
    <section>
      <h1 className="text-3xl font-bold">404: page not found</h1>
      <p className="mt-4 text-muted">The page moved or never existed.</p>
      <p className="mt-6"><Link href="/" className="text-accent underline">Go home</Link></p>
    </section>
  );
}
