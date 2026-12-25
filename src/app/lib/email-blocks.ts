// The look every CMPD email shares: black all the way to the edges, the logo,
// and the app's rounded cards nearly the full width of a phone (Louis picked
// it on 25 Dec 2026, because the old single box left no room for the words).
//
// An email is a list of blocks, and both the HTML and the plain text are made
// from that one list, so they can never say different things. Blocks next to
// each other share a card. `tiles`, `stats`, `points` and `note` are cards of
// their own, and `gap` starts a new one.
//
// Mail apps are not browsers: only tables and inline styles, no flex or grid,
// no SVG or WebP. Pictures live on cmpdcollective.com (cmpd-landing/public).

const SITE = process.env.LANDING_URL || 'https://cmpdcollective.com'

export type Block =
  | { kind: 'title'; text: string }
  | { kind: 'p'; text: string; strong?: boolean }
  /** Smaller and greyer, for the line under a button. */
  | { kind: 'small'; text: string }
  | { kind: 'button'; label: string; href: string; quiet?: boolean }
  /** A text link, centred under a button unless `left`. */
  | { kind: 'link'; label: string; href: string; left?: boolean }
  /** The button's address written out, for when a mail app will not open it. */
  | { kind: 'copylink'; href: string }
  /** Something to act on, in a tinted box inside the card. */
  | { kind: 'alert'; text: string; tone: 'red' | 'yellow' }
  /** Question and answer rows. */
  | { kind: 'fields'; rows: { label: string; value: string }[] }
  /** The yellow card, for the one thing to remember. */
  | { kind: 'note'; text: string }
  /** Pictures with a name and a line, two to a row. */
  | { kind: 'tiles'; href: string; items: { src: string; name: string; line: string }[] }
  /** Up to three big numbers in a row. */
  | { kind: 'stats'; items: { value: string; label: string }[] }
  /** Numbered points, a card each. */
  | { kind: 'points'; items: { title: string; body: string }[] }
  | { kind: 'gap' }

/**
 * Escape a value before it goes into an email's HTML. Names and org names
 * come from people (the public /signup form included); unescaped, someone
 * could sign up a victim's address with markup in their org name and send
 * them a phishing email from app@cmpdcollective.com.
 */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

const YELLOW = '#facc15'
const CARD = '#1a1a1a'
const FONT = `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif`

/** Escaped, with links and email addresses made clickable. */
function words(text: string, color = YELLOW): string {
  return escapeHtml(text)
    .replace(/(https:\/\/[^\s<]+[^\s<.,)])/g, `<a href="$1" style="color:${color}; text-decoration:none; word-break:break-word;">$1</a>`)
    .replace(/(^|[\s(])([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g, `$1<a href="mailto:$2" style="color:${color}; text-decoration:underline;">$2</a>`)
    .replace(/\n/g, '<br>')
}

const table = (rows: string, style = '') =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;${style}">${rows}</table>`

const row = (inner: string, padding: string, style = '', attrs = '') =>
  `<tr><td${attrs} style="padding:${padding};${style}">${inner}</td></tr>`

/** Rows that sit inside a grey card, together with the ones around them. */
function cardRow(b: Block): string {
  switch (b.kind) {
    case 'title':
      return row(escapeHtml(b.text), '0 18px 14px', 'color:#ffffff; font-size:28px; line-height:1.15; font-weight:800; letter-spacing:-0.5px;')
    case 'p':
      return row(words(b.text), '0 18px 16px', `color:${b.strong ? '#ffffff' : '#e4e4e7'}; font-size:17px; line-height:1.55;${b.strong ? ' font-weight:700;' : ''}`)
    case 'small':
      return row(words(b.text), '0 18px 16px', 'color:#a1a1aa; font-size:14px; line-height:1.55;')
    case 'button':
      return row(
        table(
          `<tr><td align="center" bgcolor="${b.quiet ? '#333333' : YELLOW}" style="background:${b.quiet ? '#333333' : YELLOW}; border-radius:999px;"><a href="${escapeHtml(b.href)}" style="display:block; padding:17px 20px; color:${b.quiet ? '#ffffff' : '#000000'}; font-size:17px; line-height:1.2; font-weight:700; text-decoration:none;">${escapeHtml(b.label)}</a></td></tr>`,
        ),
        '6px 18px 18px',
      )
    case 'link':
      return row(`<a href="${escapeHtml(b.href)}" style="color:${YELLOW}; text-decoration:none;">${escapeHtml(b.label)}</a>`, '0 18px 18px', 'font-size:15px; line-height:1.45;', b.left ? '' : ' align="center"')
    case 'copylink':
      return row(`Or copy this link into your browser:<br><span style="color:#d4d4d8; word-break:break-all;">${escapeHtml(b.href)}</span>`, '0 18px 16px', 'color:#a1a1aa; font-size:14px; line-height:1.55;')
    case 'alert': {
      const [bg, edge, ink] = b.tone === 'red' ? ['#3f1d1d', '#ef4444', '#fecaca'] : ['#2a2205', YELLOW, '#fde68a']
      return row(
        table(`<tr><td bgcolor="${bg}" style="background:${bg}; border:1px solid ${edge}; border-radius:16px; padding:14px 16px; color:${ink}; font-size:15px; line-height:1.5;">${words(b.text, ink)}</td></tr>`),
        '2px 18px 18px',
      )
    }
    case 'fields':
      return row(
        table(
          b.rows
            .map(
              (f) =>
                `<tr><td style="padding:12px 0; border-top:1px solid #333333;"><div style="color:#a1a1aa; font-size:13px; line-height:1.4; padding-bottom:3px;">${escapeHtml(f.label)}</div><div style="color:#ffffff; font-size:16px; line-height:1.5; white-space:pre-wrap;">${escapeHtml(f.value)}</div></td></tr>`,
            )
            .join(''),
        ),
        '0 18px 8px',
      )
    default:
      return ''
  }
}

const card = (rows: string, bg = CARD) =>
  row(table(`<tr><td bgcolor="${bg}" style="background:${bg}; border-radius:24px; padding:22px 0 8px;">${table(rows)}</td></tr>`), '0 8px 8px')

/** Cells side by side with an 8px gap, all as tall as the tallest. */
const sideBySide = (cells: string[], style: string) =>
  row(
    table(
      `<tr>${cells
        .map((c) => `<td width="${Math.floor(100 / cells.length)}%" valign="top" bgcolor="${CARD}" style="background:${CARD}; border-radius:24px;${style}">${c}</td>`)
        .join('<td width="8" style="width:8px; font-size:0; line-height:0;">&nbsp;</td>')}</tr>`,
      ' table-layout:fixed;',
    ),
    '0 8px 8px',
  )

function ownCards(b: Block): string {
  switch (b.kind) {
    case 'note':
      return card(row(words(b.text, '#000000'), '0 18px 14px', 'color:#000000; font-size:17px; line-height:1.5; font-weight:500;'), YELLOW)
    case 'tiles': {
      const cells = b.items.map(
        (t) =>
          `<a href="${escapeHtml(b.href)}" style="display:block; text-decoration:none;"><img src="${escapeHtml(t.src)}" alt="${escapeHtml(t.name)}" width="308" style="display:block; width:100%; height:auto; border:0; border-radius:24px 24px 0 0; color:#a1a1aa; font-size:13px;"><span style="display:block; padding:12px 14px 16px;"><span style="display:block; color:#ffffff; font-size:16px; line-height:1.25; font-weight:700;">${escapeHtml(t.name)}</span><span style="display:block; padding-top:4px; color:#a1a1aa; font-size:14px; line-height:1.4;">${escapeHtml(t.line)}</span></span></a>`,
      )
      const rows: string[] = []
      for (let i = 0; i < cells.length; i += 2) rows.push(sideBySide(cells.slice(i, i + 2), ''))
      return rows.join('')
    }
    case 'stats':
      return sideBySide(
        b.items.map(
          (s) =>
            `<div style="color:${YELLOW}; font-size:25px; line-height:1.15; font-weight:800; letter-spacing:-0.5px;">${escapeHtml(s.value)}</div><div style="color:#a1a1aa; font-size:14px; line-height:1.4; padding-top:3px;">${escapeHtml(s.label)}</div>`,
        ),
        ' padding:16px 14px;',
      )
    case 'points':
      return b.items
        .map((p, i) =>
          card(
            `<tr><td width="34" valign="top" style="width:34px; padding:0 0 14px 18px;"><div style="width:34px; height:34px; border-radius:11px; background:${YELLOW}; color:#000000; font-size:17px; line-height:34px; font-weight:800; text-align:center;">${i + 1}</div></td><td valign="top" style="padding:0 18px 14px 14px;"><div style="color:#ffffff; font-size:18px; line-height:1.3; font-weight:700; padding-top:5px;">${escapeHtml(p.title)}</div><div style="color:#e4e4e7; font-size:16px; line-height:1.55; padding-top:6px;">${words(p.body)}</div></td></tr>`,
          ),
        )
        .join('')
    default:
      return ''
  }
}

const OWN_CARD = new Set<Block['kind']>(['note', 'tiles', 'stats', 'points', 'gap'])

/** The grey line of text next to the subject in an inbox: the first real sentence. */
function preview(blocks: Block[]): string {
  const first = blocks.find((b) => b.kind === 'p' && !/^Hi\b.{0,60},$/.test(b.text))
  const text = first?.kind === 'p' ? first.text.replace(/\s+/g, ' ') : ''
  return text.length > 140 ? `${text.slice(0, 137).replace(/\s+\S*$/, '')}...` : text
}

/** The whole email. `footerHtml` must already be safe: escape anything typed by a person. */
export function emailHtml(blocks: Block[], footerHtml: string): string {
  const out: string[] = []
  let open = ''
  const close = () => {
    if (open) out.push(card(open))
    open = ''
  }
  for (const b of blocks) {
    if (OWN_CARD.has(b.kind)) {
      close()
      out.push(ownCards(b))
    } else open += cardRow(b)
  }
  close()

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="dark">
    <meta name="supported-color-schemes" content="dark">
  </head>
  <body style="margin:0; padding:0; background:#000000; -webkit-text-size-adjust:100%;">
    <div style="display:none; max-height:0; overflow:hidden; mso-hide:all;">${escapeHtml(preview(blocks))}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#000000" style="background:#000000; font-family:${FONT};">
      <tr>
        <td align="center">
          <!--[if mso]><table role="presentation" width="640" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
          ${table(
            [
              row(`<img src="${SITE}/email/cmpd.png" alt="CMPD" width="108" height="33" style="display:block; width:108px; height:auto; border:0; color:#ffffff; font-size:22px; font-weight:700;">`, '24px 20px 22px', '', ' align="center"'),
              ...out,
              row(footerHtml, '14px 26px 32px', 'color:#8b8b94; font-size:13px; line-height:1.6;'),
            ].join('\n'),
            ` max-width:640px; margin:0 auto; font-family:${FONT}; text-align:left;`,
          )}
          <!--[if mso]></td></tr></table><![endif]-->
        </td>
      </tr>
    </table>
  </body>
</html>`
}

function plain(b: Block): string[] {
  switch (b.kind) {
    case 'gap':
      return []
    case 'button':
    case 'link':
      return [/^(mailto|tel):/.test(b.href) ? b.label : `${b.label}: ${b.href}`]
    // The button above it already has the address.
    case 'copylink':
      return []
    case 'fields':
      return b.rows.map((f) => `${f.label}: ${f.value}`)
    case 'tiles':
      return [b.items.map((t, i) => `${i + 1}. ${t.name}: ${t.line}`).join('\n')]
    case 'stats':
      return [b.items.map((s) => `${s.value} ${s.label}`).join(', ')]
    case 'points':
      return b.items.map((p, i) => `${i + 1}. ${p.title}. ${p.body}`)
    default:
      return [b.text]
  }
}

export function emailText(blocks: Block[], footer: string[]): string {
  return [...blocks.flatMap(plain), '--', ...footer].join('\n\n')
}

/** "Name <a@b>" or "a@b" -> "a@b", so the sender name can be Eddy's. */
export function bareAddress(from: string): string {
  const m = from.match(/<([^>]+)>/)
  return (m ? m[1] : from).trim()
}
