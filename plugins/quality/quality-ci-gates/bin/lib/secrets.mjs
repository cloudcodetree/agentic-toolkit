// The shapes of credentials a commit must not add. Each is [name, pattern]. Length floors keep
// prose that names a prefix from matching: a credential is long and runs on without a space.
// Shapes with no prefix of their own are matched where they are assigned under a telling name, and
// never on a value read from elsewhere: a dot ends the value, so `process.env.SMTP_PASSWORD` passes.
const Q = `["']?`;
const ASSIGN = `${Q}\\s*[=:]\\s*${Q}`;

export const SHAPES = [
  ['private key block', '-----BEGIN (RSA |EC |DSA |OPENSSH |PGP |ENCRYPTED )?PRIVATE KEY'],
  ['AWS access key', '\\b(AKIA|ASIA)[0-9A-Z]{16}\\b'],
  ['GitHub token', '\\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}'],
  ['GitHub fine-grained token', 'github_pat_[A-Za-z0-9_]{30,}'],
  ['GitLab token', 'glpat-[A-Za-z0-9_-]{20,}'],
  ['Anthropic API key', 'sk-ant-[A-Za-z0-9_-]{20,}'],
  ['OpenAI API key', 'sk-(proj|svcacct|admin)-[A-Za-z0-9_-]{20,}'],
  ['OpenRouter API key', 'sk-or-[A-Za-z0-9_-]{20,}'],
  ['Stripe live key', '\\b(sk|rk)_live_[A-Za-z0-9]{20,}'],
  ['Slack token', 'xox[abpr]-[A-Za-z0-9-]{10,}'],
  ['Google API key', 'AIza[0-9A-Za-z_-]{35}'],
  ['Google OAuth client secret', 'GOCSPX-[A-Za-z0-9_-]{20,}'],
  ['Supabase secret key', 'sb_secret_[A-Za-z0-9_-]{20,}'],
  ['Supabase access token', 'sbp_[a-f0-9]{32,}'],
  ['npm token', '\\bnpm_[A-Za-z0-9]{30,}'],
  ['PyPI token', 'pypi-AgE[A-Za-z0-9_-]{50,}'],
  ['age identity', 'AGE-SECRET-KEY-1[A-Z0-9]{58}'],
  ['JSON web token', 'eyJ[A-Za-z0-9_-]{15,}\\.eyJ[A-Za-z0-9_-]{15,}\\.[A-Za-z0-9_-]{10,}'],
  ['database URL with a password', '(postgres(ql)?|mysql|mariadb|mongodb(\\+srv)?|redis|amqps?)://[^:/@\\s]+:[^@/\\s]{12,}@'],
  ['client secret assignment', `[Cc][Ll][Ii][Ee][Nn][Tt]_?[Ss][Ee][Cc][Rr][Ee][Tt]${ASSIGN}[A-Za-z0-9_-]{24,}`],
  ['API token assignment', `[Aa][Pp][Ii]_?([Tt][Oo][Kk][Ee][Nn]|[Kk][Ee][Yy]|[Ss][Ee][Cc][Rr][Ee][Tt])${ASSIGN}[A-Za-z0-9_-]{30,}`],
  ['SMTP password assignment', `[Ss][Mm][Tt][Pp]_?[Pp][Aa][Ss][Ss]([Ww][Oo][Rr][Dd])?${ASSIGN}([A-Za-z0-9_+/=-]{16,}|[a-z]{4} [a-z]{4} [a-z]{4} [a-z]{4})`],
  ['signing password assignment', `(STORE|KEY)_PASSWORD${ASSIGN}[^$\\s"'{.\`][^\\s"'.\`]{7,}`],
];

/** The shapes in force: the built-in ones and the project's `extra_patterns` ("name|regex" or a bare regex). */
export function shapes(extra = []) {
  const more = extra.map((entry, i) => {
    const bar = entry.indexOf('|');
    return bar > 0 ? [entry.slice(0, bar), entry.slice(bar + 1)] : [`project pattern ${i + 1}`, entry];
  });
  return [...SHAPES, ...more];
}
