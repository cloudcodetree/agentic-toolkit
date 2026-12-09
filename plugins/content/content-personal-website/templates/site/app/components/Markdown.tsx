import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeSlug from 'rehype-slug';

// Raw HTML in a post is shown as text, never run: no rehype-raw on purpose.
export default function Markdown({ children }: { children: string }) {
  return (
    <div className="prose">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeSlug]}
        components={{
          a: ({ href = '', children: text }) =>
            /^https?:\/\//.test(href)
              ? <a href={href} rel="noopener noreferrer">{text}</a>
              : <a href={href}>{text}</a>,
        }}
      >
        {children}
      </ReactMarkdown>
    </div>
  );
}
