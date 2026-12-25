import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { and, eq, gte, sql } from "drizzle-orm";
import { t, type DB } from "@/db";
import { today } from "@/lib/format";
import { answer, type Answer, type Article } from "@/lib/reading";
import { Stop } from "@/lib/stop";

/* Reading the photo of a supplier's bill with Claude, the AI of Anthropic.
   Only this file talks to it. The key comes from the server (ANTHROPIC_API_KEY), never from the database or the browser. */

/** Each reading costs money, so a shop cannot run away with it by mistake */
const MOST_A_DAY = 200;

const task = `You read bills of clothing wholesalers in India for a shop that enters them in its billing software. Write down what is on the paper. A person compares your answer with the paper afterwards: a missing value costs them a few seconds, an invented one ends up in their stock and their accounts. So whatever is not there or cannot be read is null.

How the paper becomes the answer:
- lines holds one entry for each article, colour and rate. When the paper has a row for each size of the same article, colour and rate, those rows together are one entry.
- name is the article as it is written, without its size, colour and number. Write out what is clearly shortened: SHRT is shirt, TRS is trousers.
- sizes holds every size of the line. A range means every size in it: 38-44 is 38, 40, 42, 44, and M-XXL is M, L, XL, XXL. When the paper only says how many pieces there are together, pieces of each size is null.
- rate is the price of one piece. When the paper gives the price of a dozen or of a box, work out the price of one piece.
- discount is what comes off the whole bill. A discount on one line shows in the amount of that line.
- added is everything that is put on top of the items before the final amount: taxes, transport, packing. Leave the round-off out.
- bill_date: the day stands first on these bills, 05/12/2026 is 5 December 2026.
- box is where the line stands on the picture, in pixels from the upper left corner. For a PDF it is null.
- When it is not a bill, is_bill is false and lines is empty.`;

export async function readBill(file: { type: string; data: Uint8Array }): Promise<Answer> {
  const data = Buffer.from(file.data).toString("base64");
  let stop: string | null = null;
  try {
    const client = new Anthropic({ maxRetries: 1, timeout: 110_000 });
    const answering = client.beta.messages.stream({
      model: "claude-opus-5-6",
      max_tokens: 32_000,
      // When the model declines a harmless bill, another one reads it within the same call
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: betaZodOutputFormat(answer) },
      system: task,
      messages: [{
        role: "user",
        content: [
          file.type === "application/pdf"
            ? { type: "document", source: { type: "base64", media_type: "application/pdf", data } }
            : { type: "image", source: { type: "base64", media_type: file.type as "image/jpeg" | "image/png" | "image/webp", data } },
          { type: "text", text: `Read this bill. Today is ${today()}.` },
        ],
      }],
    });
    answering.on("streamEvent", (e) => { if (e.type === "message_delta") stop = e.delta.stop_reason; });
    const m = await answering.finalMessage();
    if (m.stop_reason !== "end_turn" || !m.parsed_output) throw new Stop("This photo could not be read. Take it from straight above, in good light, and try again.");
    if (!m.parsed_output.is_bill) throw new Stop("This does not look like a bill with items on it.");
    if (!m.parsed_output.lines.length) throw new Stop("No items were found on this photo. Take it a little closer and try again.");
    return m.parsed_output;
  } catch (e) {
    if (e instanceof Stop) throw e;
    // The reason stands in the log of the server. People in the shop read what they can do about it.
    console.error("Reading a bill photo:", stop ?? "", e instanceof Error ? `${e.name}: ${e.message.slice(0, 300)}` : e);
    if (stop === "max_tokens") throw new Stop("This bill is too long for one go. Take a photo of each page and read them one after the other.");
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError || e instanceof Anthropic.CredentialsError) throw new Stop("Reading photos is not set up yet: the key on the server is missing or not right. The file README.md says how it is done.");
    if (e instanceof Anthropic.PaymentRequiredError || (e instanceof Anthropic.APIError && e.type === "billing_error")) throw new Stop("The credit for reading photos is used up. It is filled up in the Claude Console.");
    if (e instanceof Anthropic.RateLimitError || e instanceof Anthropic.InternalServerError) throw new Stop("Many photos are being read just now. Please try again in a minute.");
    if (e instanceof Anthropic.APIConnectionError) throw new Stop("The reading service cannot be reached. Please check the internet and try again.");
    if (e instanceof Anthropic.BadRequestError || e instanceof Anthropic.ContentTooLargeError) throw new Stop("This photo was not accepted. Try another photo, or write the purchase by hand.");
    throw new Stop("This photo could not be read. Please try once more.");
  }
}

export const readingWord = "Read a bill photo";
export async function mayRead(db: DB, branchId: number) {
  const [x] = await db.select({ n: sql<number>`count(*)::int` }).from(t.audit).where(and(eq(t.audit.branchId, branchId), eq(t.audit.action, readingWord), gte(t.audit.at, new Date(Date.now() - 864e5))));
  if (x.n >= MOST_A_DAY) throw new Stop(`${MOST_A_DAY} photos were read in one day. That is the limit, so that no cost runs away.`);
}

/** Every article of the branch, one row for each colour */
export async function articles(db: DB, branchId: number): Promise<Article[]> {
  const rows = await db.select({
    productId: t.products.id, name: t.products.name, code: t.products.code, brand: t.products.brand, colour: t.variants.colour,
    sizes: sql<string[]>`array_agg(${t.variants.size})`, codes: sql<string[]>`array_agg(${t.variants.sku}) || array_agg(${t.variants.barcode})`,
  }).from(t.variants).innerJoin(t.products, eq(t.products.id, t.variants.productId)).where(and(eq(t.variants.branchId, branchId), eq(t.variants.active, true)))
    .groupBy(t.products.id, t.products.name, t.products.code, t.products.brand, t.variants.colour);
  return rows.map((r) => ({ ...r, brand: r.brand ?? "", codes: r.codes.filter(Boolean) }));
}
