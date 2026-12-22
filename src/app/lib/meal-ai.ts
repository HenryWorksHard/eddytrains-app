import Anthropic from '@anthropic-ai/sdk'
import { cleanCategory, cleanItems, cleanMealName, type MealCategory, type MealItem } from '@/app/lib/meal-log'

/**
 * Estimates a meal with Claude from one to four photos plus an optional note,
 * or from a written description alone (no photo).
 *
 * Server only: it reads ANTHROPIC_API_KEY. The photos and note go to Anthropic
 * for this one request and are not stored anywhere by CMPD.
 *
 * Stand-in route (22 Dec 2026): while OPENROUTER_API_KEY is set, the same
 * request goes through OpenRouter's Anthropic-style endpoint instead, pinned
 * to Anthropic as the only provider and with data collection denied. Same
 * model, prompt and schema. To go back to Anthropic direct, remove
 * OPENROUTER_API_KEY from Vercel and redeploy.
 *
 * Structured output (output_config.format) guarantees the reply parses into
 * the schema below. Server-side fallbacks ("default") re-run the request on
 * the model Anthropic recommends if Claude Opus 5.5's safety classifiers ever
 * decline a photo, instead of failing the user's log.
 */

const MODEL = 'claude-opus-5-5'
const OPENROUTER_MODEL = 'anthropic/claude-opus-5.5'
const OPENROUTER_URL = 'https://openrouter.ai/api'

const SYSTEM = `You estimate the calories and macronutrients of a meal from photos, a written description, or both, for a fitness tracking app. The person logs your estimate against their daily targets and can correct it before saving.

When there is more than one photo, they all belong to this one meal. Some may show the same food from another angle: count that food once. Others may show more of the meal, such as a side, a drink or a dessert: add those in. If a photo shows a nutrition label, use the label's figures for that food, scaled to the amount eaten, over your own estimate.

How to estimate:
- List each distinct food or component you can see, or that the note says is there, such as sauces, oils and drinks. Split mixed dishes into their main parts where you can (rice, chicken, sauce) rather than one vague item.
- Judge portion size from the plate, bowl, cutlery, hands or packaging in the photos. Write the portion the way a person would say it, for example "1 cup cooked rice (about 190 g)" or "palm-sized chicken breast (about 150 g)".
- Count the calories people usually forget: cooking oil, butter, dressings and sauces. When you assume some, say so in that item's portion.
- The person's note overrides what the photos suggest. If they say they ate half, cooked it in olive oil, or name a brand or recipe, use that.
- Use typical Australian products and serving sizes where it matters.
- Calories are whole numbers. Protein, carbs and fat are grams.
- meal_name is a short, plain name for the whole meal, 2 to 5 words, like "Chicken rice bowl" or "Oats with banana". No brand names unless the note gives one.
- confidence is "high" when the foods and portions are clear, "medium" when portions are a guess, "low" when you can't tell what some of it is.
- category is the part of the day this meal belongs to, for sorting the person's saved meals: breakfast, lunch, dinner or snack. Judge it from the food and the local time it was logged, when that's given. A main meal around midday is lunch and one in the evening is dinner, even an hour or two either side; breakfast foods in the morning are breakfast; a bar, piece of fruit, shake, coffee or small bite between meals is a snack.
- assumptions is one or two short sentences, written to the person, on the biggest guesses you made, for example "I assumed about a tablespoon of oil in the stir fry." Leave it empty if there were none worth mentioning.
- Write plainly in the portion and assumptions text: no dashes of any kind between words or numbers. Write ranges with "to", like "50 to 100 calories".
- If the photos don't show food or drink, set is_food to false, return no items, and use assumptions to say briefly what you see instead.

When there are no photos, the description is all you have:
- List each food and drink they describe, using the amounts they give. Where they give none, assume a typical Australian single serving and write it in the portion, for example "1 medium banana (about 120 g)".
- Count cooking fats, spreads, sauces and milk in drinks when the description implies them (fried, buttered toast, a latte), and say what you assumed.
- confidence is "high" only when they give clear amounts or packaged products, otherwise "medium", or "low" when the description is vague ("some pasta").
- If the description isn't food or drink, set is_food to false, return no items, and use assumptions to say briefly why.`

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['is_food', 'meal_name', 'items', 'confidence', 'category', 'assumptions'],
  properties: {
    is_food: { type: 'boolean' },
    meal_name: { type: 'string' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['name', 'portion', 'calories', 'protein_g', 'carbs_g', 'fat_g'],
        properties: {
          name: { type: 'string' },
          portion: { type: 'string' },
          calories: { type: 'integer' },
          protein_g: { type: 'number' },
          carbs_g: { type: 'number' },
          fat_g: { type: 'number' },
        },
      },
    },
    confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
    category: { type: 'string', enum: ['breakfast', 'lunch', 'dinner', 'snack'] },
    assumptions: { type: 'string' },
  },
} as const

export type ImageMediaType = 'image/jpeg' | 'image/png' | 'image/webp'

export type MealEstimate = {
  isFood: boolean
  mealName: string
  items: MealItem[]
  confidence: 'high' | 'medium' | 'low'
  /** Where it goes in My meals if they save it; the app shows it so they can change it. */
  category: MealCategory | null
  assumptions: string
}

export type EstimateResult =
  | { kind: 'ok'; estimate: MealEstimate; usage: { input: number; output: number } }
  | { kind: 'refused' | 'failed'; usage: { input: number; output: number } | null }

let client: Anthropic | null = null

/** True while meal estimates go through OpenRouter rather than Anthropic direct. */
export function viaOpenRouter(): boolean {
  return Boolean(process.env.OPENROUTER_API_KEY?.trim())
}

function getClient(): Anthropic {
  // One attempt, bounded under the route's maxDuration. A failed estimate is
  // cheap for the person to retry; a hung function is not.
  const openRouterKey = process.env.OPENROUTER_API_KEY?.trim()
  if (openRouterKey) {
    client ??= new Anthropic({ baseURL: OPENROUTER_URL, authToken: openRouterKey, timeout: 50_000, maxRetries: 0 })
    return client
  }
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim()
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY is not set')
  client ??= new Anthropic({ apiKey, timeout: 50_000, maxRetries: 0 })
  return client
}

export const MAX_PHOTOS = 4

export async function estimateMeal(
  images: { data: string; mediaType: ImageMediaType }[],
  note: string,
  /** The person's local time as HH:MM (24 hour), for the category. */
  localTime?: string | null,
): Promise<EstimateResult> {
  const photos = images.slice(0, MAX_PHOTOS)
  const prompt =
    (photos.length === 0
      ? `No photo. The person described what they ate: ${note}`
      : `${photos.length === 1 ? 'one photo' : `${photos.length} photos`} of one meal. ${
          note ? `Note from the person who ate it: ${note}` : 'The person added no note.'
        }`) + (localTime ? ` Logged at ${localTime} their local time.` : '')
  const request = {
    max_tokens: 16000,
    system: SYSTEM,
    output_config: {
      effort: 'medium' as const,
      format: { type: 'json_schema' as const, schema: SCHEMA },
    },
    messages: [
      {
        role: 'user' as const,
        content: [
          ...photos.map((image) => ({
            type: 'image' as const,
            source: { type: 'base64' as const, media_type: image.mediaType, data: image.data },
          })),
          { type: 'text' as const, text: prompt },
        ],
      },
    ],
  }
  const response = viaOpenRouter()
    ? // OpenRouter has no server-side fallbacks, so a photo the model declines
      // comes back as a refusal and the person types the meal instead.
      // `provider` is OpenRouter's own field: Anthropic only, never a cheaper
      // host of the model, and no logging of the photo or note.
      await getClient().messages.create({
        ...request,
        model: OPENROUTER_MODEL,
        provider: { order: ['anthropic'], allow_fallbacks: false, data_collection: 'deny' },
      } as Anthropic.MessageCreateParamsNonStreaming)
    : await getClient().beta.messages.create({
        ...request,
        model: MODEL,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
      })

  const usage = { input: response.usage.input_tokens, output: response.usage.output_tokens }

  if (response.stop_reason === 'refusal') return { kind: 'refused', usage }
  if (response.stop_reason !== 'end_turn') {
    console.error('[meal-ai] unexpected stop_reason:', response.stop_reason)
    return { kind: 'failed', usage }
  }

  // With structured output the answer is the final text block. Thinking and
  // any fallback marker blocks come before it.
  let text = ''
  for (const block of response.content) {
    if (block.type === 'text') text = block.text
  }

  let raw: Record<string, unknown>
  try {
    raw = JSON.parse(text)
  } catch {
    console.error('[meal-ai] reply was not JSON')
    return { kind: 'failed', usage }
  }

  const items = cleanItems(
    (Array.isArray(raw.items) ? raw.items : []).map((i: Record<string, unknown>) => ({
      name: i?.name,
      portion: i?.portion,
      calories: i?.calories,
      protein: i?.protein_g,
      carbs: i?.carbs_g,
      fats: i?.fat_g,
    })),
  )
  const confidence = raw.confidence === 'high' || raw.confidence === 'low' ? raw.confidence : 'medium'

  return {
    kind: 'ok',
    usage,
    estimate: {
      isFood: raw.is_food === true && items.length > 0,
      mealName: cleanMealName(raw.meal_name) || 'Meal',
      items,
      confidence,
      category: cleanCategory(raw.category),
      assumptions: typeof raw.assumptions === 'string' ? raw.assumptions.trim().slice(0, 400) : '',
    },
  }
}
