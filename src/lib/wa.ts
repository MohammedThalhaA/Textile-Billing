/** Puts the words into a message: "Hello {name}" */
export const fill = (text: string, words: Record<string, string>) => text.replace(/\{(\w+)\}/g, (all, k) => words[k] ?? all).replace(/ {2,}/g, " ").trim();
/** Opens WhatsApp with the message ready. The person presses Send. */
export const waLink = (phone: string, text: string) => `https://wa.me/${phone ? `91${phone}` : ""}?text=${encodeURIComponent(text)}`;
