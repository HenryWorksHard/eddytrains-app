import {
  escapeHtml,
  getAppUrl,
  getFromAddress,
  getReplyTo,
  getResend,
} from './email'

// The five emails someone gets after asking for a free guide on
// cmpdcollective.com/guides. Email 1 is the guide itself, sent at once. Emails
// 2 to 5 go out on days 2, 4, 7 and 10 from the daily cron, and stop early if
// they buy, unsubscribe or ask for a different guide (see guide-leads.ts).
//
// Written in Eddy's voice and signed by him, because replies come to a real
// inbox (the reply-to on /platform/emails) and a reply is the best sign
// someone is close to buying. Eddy reviews this copy before it goes live.
//
// Every email carries a one-click unsubscribe (link and List-Unsubscribe
// header) and says who sent it and why, as the Spam Act 2003 requires.

export type GuideSlug = 'shoulder' | 'lower-back' | 'knee' | 'hip' | 'neck' | 'return'

export const GUIDE_SLUGS: GuideSlug[] = ['shoulder', 'lower-back', 'knee', 'hip', 'neck', 'return']

export const isGuideSlug = (value: unknown): value is GuideSlug =>
  typeof value === 'string' && (GUIDE_SLUGS as string[]).includes(value)

type GuideInfo = {
  /** The guide's name, as on the site. */
  title: string
  /** What the follow-ups are about. */
  topic: string
  /** The program the guide comes from. Name, weeks and price match the landing site's programs.ts. */
  program: string
  weeks: number
  price: string
  /** Email 3's middle mistake, the one that is different for each area. */
  mistake: { title: string; body: string }
}

// Prices match cmpd-landing/app/programs.ts and the Stripe prices (lookup key
// cmpd_program_<slug>, checked 20 Dec 2026). Change all three together.
export const GUIDE_INFO: Record<GuideSlug, GuideInfo> = {
  knee: {
    title: 'The knee starter',
    topic: 'stronger knees',
    program: 'Knee Strength',
    weeks: 10,
    price: '199.99',
    mistake: {
      title: 'Only training the knee',
      body: 'Your knee is held up by your hips, hamstrings and calves as much as your quads. Train those too, or the knee keeps doing work that is not its job.',
    },
  },
  shoulder: {
    title: 'The shoulder starter',
    topic: 'stronger shoulders',
    program: 'Shoulder Strength',
    weeks: 8,
    price: '159.99',
    mistake: {
      title: 'Only training the shoulder',
      body: 'A shoulder is held in place by your upper back and shoulder blade. If those are weak, the joint has to make up the difference.',
    },
  },
  'lower-back': {
    title: 'The lower back starter',
    topic: 'a stronger lower back',
    program: 'Lower Back Strength',
    weeks: 8,
    price: '159.99',
    mistake: {
      title: 'Only training the back',
      body: 'Your lower back is protected by your glutes, hips and trunk. When they are strong, the back stops taking every load on its own.',
    },
  },
  hip: {
    title: 'The hip starter',
    topic: 'stronger hips',
    program: 'Hip & Glute Strength',
    weeks: 8,
    price: '159.99',
    mistake: {
      title: 'Endless band walks',
      body: 'Hips get strong the same way everything else does: load through range. A band around your knees builds very little after the first few weeks.',
    },
  },
  neck: {
    title: 'The neck starter',
    topic: 'a stronger neck and upper back',
    program: 'Neck & Upper Back Strength',
    weeks: 6,
    price: '119.99',
    mistake: {
      title: 'Stretching it and hoping',
      body: 'A tight neck is usually a tired neck. The muscles that hold your head and shoulder blades up need strength, and stretching does not build it.',
    },
  },
  return: {
    title: 'The comeback starter',
    topic: 'getting back into training',
    program: 'Return to Training',
    weeks: 12,
    price: '239.99',
    mistake: {
      title: 'Starting where you left off',
      body: 'Your strength comes back faster than your tendons and joints adapt. Train like you did before the break and something gives in week two or three.',
    },
  },
}

const SITE = process.env.LANDING_URL || 'https://cmpdcollective.com'
const SESSIONS_PER_WEEK = 4

export type GuideEmailLead = {
  first_name: string
  guide: GuideSlug
  unsubscribe_token: string
}

type Block =
  | { kind: 'p'; text: string }
  | { kind: 'button'; label: string; href: string }
  /** A picture that links somewhere. Left out of the plain text version. */
  | { kind: 'image'; src: string; alt: string; href: string; width: number; height: number }
  /** A quiet text link under a button. */
  | { kind: 'link'; label: string; href: string }

type Rendered = { subject: string; html: string; text: string }

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

function links(lead: GuideEmailLead, step: number) {
  const utm = `utm_source=guide&utm_medium=email&utm_campaign=guide-${lead.guide}&utm_content=e${step}`
  return {
    guide: `${SITE}/guides/${lead.guide}/read`,
    pdf: `${SITE}/guides/${lead.guide}.pdf`,
    // The four exercises in one picture, made with the PDFs by the landing
    // site's scripts/guide-booklet.mts.
    picture: `${SITE}/guides/email/${lead.guide}.jpg`,
    program: `${SITE}/program/${lead.guide}?${utm}`,
    // Plain, because it is shown as text in the PS.
    custom: `${SITE}/custom`,
    unsubscribePage: `${getAppUrl()}/guides/unsubscribe?t=${lead.unsubscribe_token}`,
    unsubscribeOneClick: `${getAppUrl()}/api/guides/unsubscribe?t=${lead.unsubscribe_token}`,
  }
}

/** The words of each email, as blocks, so the HTML and plain text never disagree. */
function content(step: number, lead: GuideEmailLead): { subject: string; blocks: Block[] } {
  const g = GUIDE_INFO[lead.guide]
  const l = links(lead, step)
  const sessions = g.weeks * SESSIONS_PER_WEEK
  const perSession = (Number(g.price) / sessions).toFixed(2)
  const hi = `Hi ${lead.first_name},`

  switch (step) {
    case 1:
      return {
        subject: `Here is ${lower(g.title)}`,
        blocks: [
          { kind: 'p', text: hi },
          { kind: 'p', text: `Here is ${lower(g.title)}: four exercises from week one of ${g.program}, how to do each one, where you should feel it, and how often.` },
          { kind: 'image', src: l.picture, alt: `The four exercises in ${lower(g.title)}`, href: l.guide, width: 480, height: 468 },
          { kind: 'button', label: 'Open the guide', href: l.guide },
          { kind: 'link', label: 'Or save the PDF, with a tick sheet for your first four sessions', href: l.pdf },
          { kind: 'p', text: 'Do them twice a week for the next two weeks, with at least two days between. Keep the pain rule in mind: up to about 4 out of 10 during a set is fine, as long as it settles within a day and is no worse the next morning.' },
          { kind: 'p', text: `Over the next ten days I will send you a few short emails about ${g.topic}. If you have a question, just reply. It comes straight to me.` },
          { kind: 'p', text: 'Eddy' },
        ],
      }
    case 2:
      return {
        subject: 'Why most people stall after two weeks',
        blocks: [
          { kind: 'p', text: hi },
          { kind: 'p', text: 'Here is what usually happens after a couple of weeks of the starter.' },
          { kind: 'p', text: 'The exercises start to feel easy. That is a good sign: your body is adapting. It is also where most people stop getting stronger. They either keep doing the same thing at the same weight, or they feel good and jump to something heavy.' },
          { kind: 'p', text: 'Strength comes from adding a little more, in the right order, every week. More load, then more range, then harder positions. Skip a step and it complains. Never take one and nothing changes.' },
          { kind: 'p', text: `That order is what ${g.program} is. ${g.weeks} weeks where every session is decided for you, and you log your weights in the CMPD app so you can see them go up.` },
          { kind: 'button', label: `See ${g.program}`, href: l.program },
          { kind: 'p', text: 'Eddy' },
        ],
      }
    case 3:
      return {
        subject: 'The three mistakes I see most',
        blocks: [
          { kind: 'p', text: hi },
          { kind: 'p', text: 'Three things I see over and over in people who come to me after months of the same problem.' },
          { kind: 'p', text: '1. Resting it until it feels better. Rest settles a flare-up. Weeks of it make the area weaker, and the next flare-up comes sooner.' },
          { kind: 'p', text: `2. ${g.mistake.title}. ${g.mistake.body}` },
          { kind: 'p', text: '3. Going by feel. On good days you do too much, on bad days nothing. A plan decides for you, so the progress keeps coming either way.' },
          { kind: 'p', text: `${g.program} is built to avoid all three, with the whole progression set before you start.` },
          { kind: 'button', label: 'See how it works', href: l.program },
          { kind: 'p', text: 'Eddy' },
        ],
      }
    case 4:
      return {
        subject: `What ${g.weeks} weeks of ${g.program} looks like`,
        blocks: [
          { kind: 'p', text: hi },
          { kind: 'p', text: `A quick look at what comes after the starter in ${g.program}.` },
          { kind: 'p', text: 'It runs in three phases. First you settle in, with work like the guide. Then you build: load comes in and the range opens up. Then you strengthen: heavier loads and harder positions.' },
          { kind: 'p', text: 'Four sessions a week, 30 to 45 minutes each, and every session trains your whole body, so nothing else goes backwards while you work on one area.' },
          { kind: 'p', text: 'Every session is in the CMPD app: the exercises in order, how to do each one, and a log of your weights so you can see them go up. It is on the App Store for iPhone and works in any browser.' },
          { kind: 'p', text: `It is $${g.price} once, for ${sessions} sessions. That is $${perSession} a session, with no subscription to cancel.` },
          { kind: 'button', label: `See ${g.program}`, href: l.program },
          { kind: 'p', text: 'Eddy' },
        ],
      }
    default:
      return {
        subject: 'Last one from me',
        blocks: [
          { kind: 'p', text: hi },
          { kind: 'p', text: 'This is the last email in this series.' },
          { kind: 'p', text: `If the starter has been going well, now is the time to take the next step, while the habit is still there. ${g.program} is ${g.weeks} weeks, four sessions a week, every session laid out in the app. $${g.price} once.` },
          { kind: 'button', label: `Start ${g.program}`, href: l.program },
          { kind: 'p', text: 'If now is not the time, that is fine. Keep doing the starter twice a week, and when it gets easy, add a little weight.' },
          { kind: 'p', text: 'Not sure it suits you? Reply and ask. I read every one.' },
          { kind: 'p', text: 'Eddy' },
          { kind: 'p', text: `PS: The programs are general strength training. If you are dealing with an actual injury, fill in the injury form and I will write a program for you: ${l.custom}` },
        ],
      }
  }
}

function linkify(escaped: string): string {
  return escaped.replace(
    /(https:\/\/[^\s<]+)/g,
    '<a href="$1" style="color:#facc15; text-decoration:none;">$1</a>',
  )
}

export function renderGuideEmail(step: number, lead: GuideEmailLead): Rendered {
  const g = GUIDE_INFO[lead.guide]
  const l = links(lead, step)
  const { subject, blocks } = content(step, lead)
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

  const footer = `You are getting this because you asked for ${lower(g.title)} at cmpdcollective.com.`

  const html = `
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
                    ${step > 1 ? `Your guide is always here: <a href="${l.guide}" style="color:#a1a1aa;">${escapeHtml(lower(g.title))}</a>.<br>` : ''}
                    ${escapeHtml(footer)}<br>
                    <a href="${l.unsubscribePage}" style="color:#a1a1aa;">Unsubscribe</a> in one click.<br>
                    CMPD Collective, contact@cmpdcollective.com
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </body>
    </html>
  `

  const text = [
    ...blocks.flatMap((b) => (b.kind === 'p' ? [b.text] : b.kind === 'image' ? [] : [`${b.label}: ${b.href}`])),
    '--',
    ...(step > 1 ? [`Your guide: ${l.guide}`] : []),
    footer,
    `Unsubscribe: ${l.unsubscribePage}`,
    'CMPD Collective, contact@cmpdcollective.com',
  ].join('\n\n')

  return { subject, html, text }
}

/** "Name <a@b>" or "a@b" -> "a@b", so the sender name can be Eddy's. */
function bareAddress(from: string): string {
  const m = from.match(/<([^>]+)>/)
  return (m ? m[1] : from).trim()
}

export async function sendGuideEmail(step: number, lead: GuideEmailLead & { email: string }) {
  const { subject, html, text } = renderGuideEmail(step, lead)
  const l = links(lead, step)
  const result = await getResend().emails.send({
    from: `Eddy at CMPD <${bareAddress(getFromAddress())}>`,
    to: lead.email,
    replyTo: await getReplyTo(),
    subject,
    html,
    text,
    headers: {
      'List-Unsubscribe': `<${l.unsubscribeOneClick}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
    tags: [
      { name: 'template', value: `guide_${step}` },
      { name: 'guide', value: lead.guide.replace(/[^a-zA-Z0-9_-]/g, '_') },
    ],
  })
  if (result.error) throw new Error(`Resend error: ${result.error.message}`)
  return result.data?.id ?? null
}
