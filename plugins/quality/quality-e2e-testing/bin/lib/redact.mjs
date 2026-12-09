// Recorded URLs end up in result.json, the report and a GitHub issue, so they never carry a
// secret. Keep origin and path. Drop the query, the fragment, userinfo and path parameters, and
// replace any path segment that looks like a credential. Pure.

const REDACTED = '[redacted]';
const JWT = /^eyJ[\w-]+\.[\w-]+\.[\w-]*$/;
const KEY_PREFIX = /^(?:sk|pk|rk|ghp|gho|ghs|ghu|ghr|github_pat|glpat|xox[abprs]|AKIA|ASIA|npm)[-_A-Za-z0-9]{8,}$/;
const HEX = /^[0-9a-f]{16,}$/i;
const LONG_MIXED = /^(?=.*\d)(?=.*[A-Za-z])[A-Za-z0-9_\-+=.%~]{20,}$/;

export const looksLikeSecret = segment => JWT.test(segment) || KEY_PREFIX.test(segment) || HEX.test(segment) || LONG_MIXED.test(segment);

/** `https://host:port/path` for a request URL. Never the query, fragment, userinfo or a secret-like
 *  segment. A data: or blob: URL carries its payload in the URL, so only the scheme is kept. */
export function safeUrl(href) {
  let url;
  try { url = new URL(href); } catch { return String(href).split(/[?#]/)[0].replace(/\/\/[^/@]*@/, '//'); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:' && url.protocol !== 'ws:' && url.protocol !== 'wss:') return url.protocol;
  const path = url.pathname.split('/').map(seg => {
    const bare = seg.split(';')[0];
    return looksLikeSecret(bare) ? REDACTED : bare;
  }).join('/');
  return `${url.origin}${path}`;
}

/** Free text with every http(s), ws(s), data: or blob: URL in it passed through `safeUrl`. */
export const redactUrlsIn = text => String(text ?? '').replace(/\b(?:https?|wss?|data|blob):[^\s'"`<>)\]]+/gi, safeUrl);
