import { escapeHtml, getAppUrl } from './email'

// The look every CMPD marketing email shares: the dark card, the logo, the
// yellow button. Used by the free guide emails (guide-emails.ts) and the ones
// written on Contacts (campaigns.ts). An email is a list of blocks, and both
// the HTML and the plain text are made from that one list, so they can never
// say different things.

export type Block =
  | { kind: 'p'; text: string }
  | { kind: 'button'; label: string; href: string }
  /** A picture that links somewhere. Left out of the plain text version. */
  | { kind: 'image'; src: string; alt: string; href: string; width: number; height: number }
  /** A quiet text link under a button. */
  | { kind: 'link'; label: string; href: string }

function linkify(escaped: string): string {
  return escaped.replace(
    /(https:\/\/[^\s<]+)/g,
    '<a href="$1" style="color:#facc15; text-decoration:none;">$1</a>',
  )
}

/** The whole email. `footerHtml` must already be safe: escape anything typed by a person. */
export function emailHtml(blocks: Block[], footerHtml: string): string {
  const logoUrl = `${getAppUrl()}/logo.svg`
  const rows = blocks
    .map((b) => {
      switch (b.kind) {
        case 'p':
          return `
                <tr>
                  <td style="color:#d4d4d8; font-size:16px; line-height:1.6; padding-bottom:16px;">${linkify(escapeHtml(b.text))}</td>
                </tr>`
        case 'image':
          return `
                <tr>
                  <td style="padding:8px 0 20px;">
                    <a href="${b.href}" style="text-decoration:none;"><img src="${b.src}" alt="${escapeHtml(b.alt)}" width="${b.width}" height="${b.height}" style="display:block; width:100%; max-width:${b.width}px; height:auto; border:0;" /></a>
                  </td>
                </tr>`
        case 'link':
          return `
                <tr>
                  <td style="padding:0 0 24px; font-size:14px; line-height:1.5;">
                    <a href="${b.href}" style="color:#facc15; text-decoration:none;">${escapeHtml(b.label)}</a>
                  </td>
                </tr>`
        default:
          return `
                <tr>
                  <td style="padding:8px 0 24px;">
                    <a href="${b.href}" style="display:inline-block; background:#facc15; color:#000; padding:14px 28px; border-radius:12px; font-weight:700; text-decoration:none; font-size:16px;">${escapeHtml(b.label)}</a>
                  </td>
                </tr>`
      }
    })
    .join('')

  return `
    <!doctype html>
    <html>
      <body style="margin:0; padding:0; background:#0a0a0a; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;">
        <table width="100%" cellpadding="0" cellspacing="0" style="background:#0a0a0a; padding:48px 24px;">
          <tr>
            <td align="center">
              <table width="560" cellpadding="0" cellspacing="0" style="max-width:560px; background:#18181b; border-radius:16px; padding:40px;">
                <tr>
                  <td style="padding-bottom:24px;">
                    <div style="width:48px; height:48px; border-radius:12px; background:#000; display:inline-block; overflow:hidden;">
                      <img src="${logoUrl}" alt="CMPD" width="48" height="48" style="display:block; width:48px; height:48px; border-radius:12px;" />
                    </div>
                  </td>
                </tr>${rows}
                <tr>
                  <td style="color:#71717a; font-size:12px; line-height:1.6; border-top:1px solid #27272a; padding-top:16px;">
                    ${footerHtml}
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
    </html>
  `
}

export function emailText(blocks: Block[], footer: string[]): string {
  return [
    ...blocks.flatMap((b) => (b.kind === 'p' ? [b.text] : b.kind === 'image' ? [] : [`${b.label}: ${b.href}`])),
    '--',
    ...footer,
  ].join('\n\n')
}

/** "Name <a@b>" or "a@b" -> "a@b", so the sender name can be Eddy's. */
export function bareAddress(from: string): string {
  const m = from.match(/<([^>]+)>/)
  return (m ? m[1] : from).trim()
}
