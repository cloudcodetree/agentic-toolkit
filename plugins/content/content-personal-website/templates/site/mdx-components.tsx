import type { MDXComponents } from 'mdx/types';
import Callout from './app/components/Callout';

// Components every MDX lesson and project write-up may use without importing.
export function useMDXComponents(components: MDXComponents): MDXComponents {
  return {
    Callout,
    a: ({ href = '', children }) =>
      /^https?:\/\//.test(href) ? <a href={href} rel="noopener noreferrer">{children}</a> : <a href={href}>{children}</a>,
    ...components,
  };
}
