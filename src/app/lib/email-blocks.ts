// The look every CMPD email shares: black words on white, with the app's black
// boxes only around the parts worth stopping at, and yellow for the one thing
// to remember and the button (Louis picked it on 25 Dec 2026: Gmail puts a
// white frame round every email, so an all-black one sat in it as a heavy
// block). Where a mail app lets us see that the phone is in dark mode, the
// page turns black and the logo turns white.
//
// An email is a list of blocks, and both the HTML and the plain text are made
// from that one list, so they can never say different things. `tiles`, `stats`,
// `points` and `note` are boxes; everything else sits straight on the page.
//
// Mail apps are not browsers: only tables and inline styles, no flex or grid,
// no SVG or WebP. Exercise pictures live on cmpdcollective.com
// (cmpd-landing/public), the two logos in this repo's public/email. Emails
// already in inboxes load them from there, so don't move or delete them.

const APP = process.env.NEXT_PUBLIC_APP_URL || 'https://app.cmpdcollective.com'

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
  /** Something to act on, in a tinted box. */
  | { kind: 'alert'; text: string; tone: 'red' | 'yellow' }
  /** Question and answer rows. */
  | { kind: 'fields'; rows: { label: string; value: string }[] }
  /** The yellow box, for the one thing to remember. */
  | { kind: 'note'; text: string }
  /** Pictures with a name and a line, two to a row. */
  | { kind: 'tiles'; href: string; items: { src: string; name: string; line: string }[] }
  /** Up to three big numbers in a row. */
  | { kind: 'stats'; items: { value: string; label: string }[] }
  /** Numbered points, a box each. */
  | { kind: 'points'; items: { title: string; body: string }[] }
  /** A thin line between two parts. */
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
const BOX = '#18181b'
const INK = '#18181b'
const FONT = `-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif`

/** Escaped, with links and email addresses made clickable in the colour around them. */
function words(text: string): string {
  const a = 'color:inherit; text-decoration:underline; word-break:break-word;'
  return escapeHtml(text)
    .replace(/(https:\/\/[^\s<]+[^\s<.,)])/g, `<a href="$1" style="${a}">$1</a>`)
    .replace(/(^|[\s(])([\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g, `$1<a href="mailto:$2" style="${a}">$2</a>`)
    .replace(/\n/g, '<br>')
}

/** Escaped, and never split at a hyphen: "push-up" stays on one line. */
const unbroken = (text: string) => escapeHtml(text).replace(/-/g, '&#8209;')

const table = (rows: string, style = '') =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;${style}">${rows}</table>`

const row = (inner: string, padding: string, style = '', attrs = '') =>
  `<tr><td${attrs} style="padding:${padding};${style}">${inner}</td></tr>`

const box = (inner: string, padding: string, bg = BOX, attrs = '', style = '') =>
  `<td${attrs} valign="top" bgcolor="${bg}" style="background:${bg}; border-radius:20px; padding:${padding};${style}">${inner}</td>`

/** Boxes side by side with an 8px gap, all as tall as the tallest. */
const sideBySide = (cells: string[], padding: string) =>
  row(
    table(
      `<tr>${cells
        .map((c) => box(c, padding, BOX, ` width="${Math.floor(100 / cells.length)}%"`))
        .join('<td width="8" style="width:8px; font-size:0; line-height:0;">&nbsp;</td>')}</tr>`,
      ' table-layout:fixed;',
    ),
    '0 0 8px',
  )

const space = (px: number) => row('&nbsp;', '0', ` height:${px}px; font-size:0; line-height:${px}px;`, ` height="${px}"`)

function draw(b: Block): string {
  switch (b.kind) {
    case 'title':
      return row(escapeHtml(b.text), '0 0 16px', ` color:${INK}; font-size:30px; line-height:1.12; font-weight:800; letter-spacing:-0.6px;`, ' class="ink"')
    case 'p':
      return row(words(b.text), '0 0 16px', ` color:#27272a; font-size:17px; line-height:1.55;${b.strong ? ' font-weight:700;' : ''}`, ' class="ink"')
    case 'small':
      return row(words(b.text), '0 0 16px', ' color:#71717a; font-size:14px; line-height:1.55;', ' class="sub"')
    case 'button': {
      const [bg, ink] = b.quiet ? [BOX, '#ffffff'] : [YELLOW, '#000000']
      return row(
        table(
          `<tr><td align="center"${b.quiet ? ' class="quiet"' : ''} bgcolor="${bg}" style="background:${bg}; border-radius:999px;"><a href="${escapeHtml(b.href)}" style="display:block; padding:18px 20px; color:${ink}; font-size:17px; line-height:1.2; font-weight:700; text-decoration:none;">${escapeHtml(b.label)}</a></td></tr>`,
        ),
        '8px 0 20px',
      )
    }
    case 'link':
      return row(`<a class="ink" href="${escapeHtml(b.href)}" style="color:${INK}; text-decoration:underline;">${escapeHtml(b.label)}</a>`, '0 0 24px', ' font-size:15px; line-height:1.45;', b.left ? '' : ' align="center"')
    case 'copylink':
      return row(`Or copy this link into your browser:<br><span style="word-break:break-all;">${escapeHtml(b.href)}</span>`, '0 0 16px', ' color:#71717a; font-size:14px; line-height:1.55;', ' class="sub"')
    case 'alert': {
      const [bg, edge, ink] = b.tone === 'red' ? ['#3f1d1d', '#ef4444', '#fecaca'] : ['#2a2205', YELLOW, '#fde68a']
      return row(
        table(`<tr>${box(words(b.text), '16px 18px', bg, '', ` border:1px solid ${edge}; color:${ink}; font-size:15px; line-height:1.5;`)}</tr>`),
        '4px 0 20px',
      )
    }
    case 'fields':
      return row(
        table(
          b.rows
            .map(
              (f) =>
                `<tr><td class="line" style="padding:12px 0; border-top:1px solid #e4e4e7;"><div class="sub" style="color:#71717a; font-size:13px; line-height:1.4; padding-bottom:3px;">${escapeHtml(f.label)}</div><div class="ink" style="color:${INK}; font-size:16px; line-height:1.5; white-space:pre-wrap;">${escapeHtml(f.value)}</div></td></tr>`,
            )
            .join(''),
        ),
        '0 0 12px',
      )
    case 'note':
      return row(table(`<tr>${box(words(b.text), '20px', YELLOW, '', ' color:#000000; font-size:17px; line-height:1.5; font-weight:500;')}</tr>`), '6px 0 24px')
    case 'tiles': {
      const cells = b.items.map(
        (t) =>
          `<a href="${escapeHtml(b.href)}" style="display:block; text-decoration:none;"><img src="${escapeHtml(t.src)}" alt="${escapeHtml(t.name)}" width="308" style="display:block; width:100%; height:auto; border:0; border-radius:20px 20px 0 0; color:#a1a1aa; font-size:13px;"><span style="display:block; padding:12px 14px 16px;"><span style="display:block; color:#ffffff; font-size:16px; line-height:1.25; font-weight:700;">${unbroken(t.name)}</span><span style="display:block; padding-top:4px; color:#a1a1aa; font-size:14px; line-height:1.4;">${escapeHtml(t.line)}</span></span></a>`,
      )
      const rows: string[] = []
      for (let i = 0; i < cells.length; i += 2) rows.push(sideBySide(cells.slice(i, i + 2), '0'))
      return space(4) + rows.join('') + space(6)
    }
    case 'stats':
      return (
        space(4) +
        sideBySide(
          b.items.map(
            (s) =>
              `<div style="color:${YELLOW}; font-size:25px; line-height:1.15; font-weight:800; letter-spacing:-0.5px;">${escapeHtml(s.value)}</div><div style="color:#a1a1aa; font-size:14px; line-height:1.4; padding-top:3px;">${escapeHtml(s.label)}</div>`,
          ),
          '16px 12px',
        ) +
        space(12)
      )
    case 'points':
      return (
        b.items
          .map((p, i) =>
            row(
              table(
                `<tr>${box(
                  table(
                    `<tr><td width="34" valign="top" style="width:34px;"><div style="width:34px; height:34px; border-radius:11px; background:${YELLOW}; color:#000000; font-size:17px; line-height:34px; font-weight:800; text-align:center;">${i + 1}</div></td><td valign="top" style="padding-left:14px;"><div style="color:#ffffff; font-size:18px; line-height:1.3; font-weight:700; padding-top:5px;">${escapeHtml(p.title)}</div><div style="color:#d4d4d8; font-size:16px; line-height:1.5; padding-top:6px;">${words(p.body)}</div></td></tr>`,
                  ),
                  '18px',
                )}</tr>`,
              ),
              '0 0 8px',
            ),
          )
          .join('') + space(12)
      )
    case 'gap':
      return row('<div class="line" style="border-top:1px solid #e4e4e7; font-size:0; line-height:0;">&nbsp;</div>', '4px 0 20px')
  }
}

// Gmail already leaves room at the sides, so ours is smaller there; every other
// app gets 18px. With the phone in dark mode Gmail puts our white page on its
// own near-black, so the page is a rounded card (the corners don't show on
// white). `u + .page` only ever matches in Gmail.
const GMAIL = `u + .page { background:transparent !important; }
    u + .page .page { border-radius:20px !important; }
    u + .page .side { padding-left:12px !important; padding-right:12px !important; }`

// Dark mode. The Gmail app never reads these rules; left alone it recolours the
// whole email itself (the yellow went brown and the page grey, seen on a phone
// 25 Dec 2026). `light only` in the meta tag tells it to leave our colours be,
// so Gmail always shows the white version. It works for nothing but that exact
// value. The `:root` line then puts dark mode back for Apple Mail, which does
// read these. An account that isn't Google's, opened in the Gmail app, may
// still be recoloured: the white edge in cmpd-black.png is for that.
//
// Its own <style>, so a mail app that throws out what it can't read loses only this.
const DARK = `@media (prefers-color-scheme: dark) {
      .page { background:#000000 !important; }
      .ink { color:#f4f4f5 !important; }
      .sub { color:#a1a1aa !important; }
      .line { border-color:#2e2e33 !important; }
      .quiet { background:#333338 !important; }
      .logo-black { display:none !important; }
      .logo-white { display:block !important; }
    }`

const logo = (name: 'black' | 'white', style: string) =>
  `<img class="logo-${name}" src="${APP}/email/cmpd-${name}.png" alt="CMPD" width="120" style="${style} width:120px; height:auto; border:0; font-size:22px; font-weight:700;">`

/** The grey line of text next to the subject in an inbox: the first real sentence. */
function preview(blocks: Block[]): string {
  const first = blocks.find((b) => b.kind === 'p' && !/^Hi\b.{0,60},$/.test(b.text))
  const text = first?.kind === 'p' ? first.text.replace(/\s+/g, ' ') : ''
  return text.length > 140 ? `${text.slice(0, 137).replace(/\s+\S*$/, '')}...` : text
}

/** The whole email. `footerHtml` must already be safe: escape anything typed by a person. */
export function emailHtml(blocks: Block[], footerHtml: string): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="color-scheme" content="light only">
    <meta name="supported-color-schemes" content="light dark">
    <style>${GMAIL}</style>
    <style>:root { color-scheme: light dark; }
    ${DARK}</style>
  </head>
  <body class="page" style="margin:0; padding:0; background:#ffffff; -webkit-text-size-adjust:100%;">
    <div style="display:none; max-height:0; overflow:hidden; mso-hide:all;">${escapeHtml(preview(blocks))}</div>
    <table class="page" role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#ffffff; font-family:${FONT};">
      <tr>
        <td class="side" align="center" style="padding:0 18px;">
          <!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0"><tr><td><![endif]-->
          ${table(
            [
              row(`${logo('black', 'display:block;')}<!--[if !mso]><!-->${logo('white', 'display:none;')}<!--<![endif]-->`, '20px 0 22px', ` color:${INK};`, ' class="ink"'),
              ...blocks.map(draw),
              row(`<div class="line" style="border-top:1px solid #e4e4e7; padding-top:18px;">${footerHtml}</div>`, '12px 0 32px', ' color:#71717a; font-size:13px; line-height:1.6;', ' class="sub"'),
            ].join('\n'),
            ` max-width:600px; margin:0 auto; font-family:${FONT}; text-align:left;`,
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
