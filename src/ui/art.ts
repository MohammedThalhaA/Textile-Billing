/* Drawings of clothes for products without a photo, and for the loading screen */
// Drawings that stand in for a product photo until the shop has added one
const weaves: Record<string, (a: string, b: string, c: string) => [number, string]> = {
  plain: (a, b) => [12, `<rect width="12" height="12" fill="${a}"/><path d="M0 3h6M6 9h6" stroke="${b}" stroke-width="2"/>`],
  twill: (a, b) => [8, `<rect width="8" height="8" fill="${a}"/><path d="M-2 6 6-2M2 10 10 2" stroke="${b}" stroke-width="1.6"/>`],
  check: (a, b, c) => [34, `<rect width="34" height="34" fill="${a}"/><rect x="4" width="11" height="34" fill="${b}" opacity=".8"/><rect y="4" width="34" height="11" fill="${b}" opacity=".5"/><path d="M24 0v34M0 24h34" stroke="${c}" stroke-width="2"/>`],
  stripe: (a, b) => [12, `<rect width="12" height="12" fill="${a}"/><path d="M4 0v12" stroke="${b}" stroke-width="2.6"/>`],
  dots: (a, b) => [18, `<rect width="18" height="18" fill="${a}"/><circle cx="4.500" cy="4.500" r="2" fill="${b}"/><circle cx="13.500" cy="13.500" r="2" fill="${b}"/>`],
};
// name: weave, colours, and whether seams are drawn light (1) or dark (0)
export const tones: Record<string, (string | number)[]> = {
  sky: ["plain", "#b7d0ee", "#a5c3e7", 0], white: ["plain", "#ffffff", "#eef0f5", 0], navy: ["twill", "#27345a", "#33426c", 1],
  denim: ["twill", "#34598c", "#4871a8", 1], olive: ["plain", "#69724e", "#747d58", 1], black: ["twill", "#2b2d35", "#383b45", 1],
  brick: ["check", "#383d4c", "#fe4416", "#ffffff", 1], blue: ["check", "#e4ecf8", "#2f5fa8", "#ffffff", 0], line: ["stripe", "#ffffff", "#7fa3d4", 0],
  cream: ["plain", "#efe3c8", "#e6d7b6", 0], beige: ["twill", "#cfb991", "#c3ab80", 0], maroon: ["plain", "#7a1f35", "#86293f", 1],
  brown: ["twill", "#7c4b2c", "#875534", 1], mustard: ["plain", "#e0a62b", "#e6b140", 0], grey: ["twill", "#8d929e", "#989da9", 1], dotty: ["dots", "#1f3f5b", "#dfe8f6", 1],
};
export const shirtShape = "M70 40 58 46Q46 52 42 66L22 130 44 138 58 98V172q0 5 5 5h74q5 0 5-5V98l14 40 22-8L158 66Q154 52 142 46L130 40Q100 60 70 40Z";
const tee = "M72 40 46 50Q40 53 36 60L20 90 45 105 58 88V172q0 5 5 5h74q5 0 5-5V88l13 17 25-15L164 60Q160 53 154 50L128 40Q100 62 72 40Z";
const legs = "M62 34H138L148 178H109L100 88 91 178H52Z";
const buttons = (ys: number[], x = 100) => ys.map((y) => `<circle cx="${x}" cy="${y}" r="2.600" fill="var(--s)" stroke="none"/>`).join("");
const collar = `<path d="M70 40 82 30Q100 38 118 30L130 40 113 65 100 51 87 65Z" fill="var(--f)"/>`;
export const shapes: Record<string, [string, string]> = {
  shirt: [shirtShape, `${collar}<path d="M100 51V177M112 92h20v20l-10 6-10-6zM27 116l21 8M173 116l-21 8"/>${buttons([72, 94, 116, 138, 160], 95)}`],
  polo: [tee, `${collar}<path d="M92 60v34h16V60M27 78l24 16M173 78l-24 16"/>${buttons([72, 84])}`],
  tee: [tee, `<path d="M72 40Q100 62 128 40M78 38Q100 53 122 38M27 78l24 16M173 78l-24 16"/>`],
  trousers: [legs, `<path d="M61 47H139M100 47V88M78 47 72 178M122 47l6 131M66 50l9 24M134 50l-9 24M76 34v13M124 34v13"/>`],
  jeans: [legs, `<path d="M61 47H139M100 47V88M76 34v13M124 34v13"/><path d="M64 50q2 18 18 18V48M136 50q-2 18-18 18V48M58 166h32M142 166h-32M94 50v24q0 5 6 8" style="stroke:#f0b56a;opacity:.95"/>`],
  kurta: ["M74 36 58 44Q48 50 45 64L30 134 48 140 60 100 55 186H145L140 100 152 140 170 134 155 64Q152 50 142 44L126 36Q100 48 74 36Z", `<path d="M76 37Q100 47 124 37L122 29Q100 37 78 29Z" fill="var(--f)"/><path d="M92 46v58h16V46M34 118l19 7M166 118l-19 7M66 186l1-24M134 186l-1-24"/>${buttons([58, 72, 86])}`],
  blazer: [shirtShape, `<path d="M80 34 100 104 120 34Q100 48 80 34Z" fill="#fff"/><path d="M97 50h6l3 34-6 12-6-12z" fill="#fe4416" stroke="none"/><path d="M80 32 64 50 78 68 72 76 100 122 128 76 122 68 136 50 120 32 100 104Z" fill="var(--f)"/><path d="M100 122V177M66 134h20M114 134h20M112 92h14"/>${buttons([128, 146], 94)}`],
  belt: ["M20 84H146V116H20Q10 116 10 106V94Q10 84 20 84Z", `<path d="M22 92H118M22 108H118" stroke-dasharray="5 4"/><path d="M142 74h36q8 0 8 8v36q0 8-8 8h-36q-8 0-8-8V82q0-8 8-8zM148 88v24h24V88z" fill="#c9cedb" fill-rule="evenodd" style="stroke:#1b1e29;opacity:1"/>${[70, 86, 102, 118].map((x) => `<circle cx="${x}" cy="100" r="2.600" fill="var(--s)" stroke="none"/>`).join("")}`],
};

let n = 0;
/** A piece of clothing on a 200 by 200 field. hang adds the hanger. */
export function piece(name: string, hang: boolean) {
  let [kind, tone] = name.split(":");
  if (!shapes[kind]) kind = "shirt";
  if (!tones[tone]) tone = "sky";
  const [weave, a, b, ...rest] = tones[tone] as [string, string, string, ...(string | number)[]];
  const light = rest.pop();
  const [size, inside] = weaves[weave](a, b, String(rest[0] ?? ""));
  const [shape, seams] = shapes[kind];
  const id = `w${n++}`;
  const low = kind === "trousers" || kind === "jeans";
  const hanger = hang && kind !== "belt" ? `<path d="M100 36v-8q0-4 5-6a8.500 8.500 0 1 0-13-7M${low ? "60 37H140M66 37v9M134 37v9" : "100 34 68 46M100 34l32 12"}" fill="none" stroke="#1b1e29" stroke-width="4" stroke-linecap="round"/>` : "";
  return `<defs><pattern id="${id}" width="${size}" height="${size}" patternUnits="userSpaceOnUse">${inside}</pattern></defs>${hanger}<g${hang && low ? ' transform="translate(0 10)"' : ""} style="--f:url(#${id});--s:${light ? "#ffffff" : "#1b1e29"}" stroke-linejoin="round" stroke-linecap="round"><path d="${shape}" fill="url(#${id})" stroke="#1b1e29" stroke-opacity="${light ? 0.15 : 0.3}" stroke-width="2.500"/><g fill="none" stroke="var(--s)" stroke-width="2.200" opacity="${light ? 0.55 : 0.42}">${seams.replaceAll('fill="var(--f)"', `fill="url(#${id})"`)}</g></g>`;
}
export const drawing = (name: string, hang: boolean) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="${hang ? "14 0 172 190" : "4 14 192 180"}">${piece(name, hang)}</svg>`;

/** Finds a fitting drawing by the words of the name, such as "Slim jeans, dark blue" */
export function guessArt(name: string, colour = "") {
  const s = `${name} ${colour}`.toLowerCase();
  const first = (list: [RegExp, string][], or: string) => list.find(([r]) => r.test(s))?.[1] ?? or;
  const kind = first([[/jean|denim/, "jeans"], [/trouser|pant|chino|cargo|track|shorts/, "trousers"], [/polo/, "polo"], [/\bt[- ]?shirt|\btee|round neck|vest|innerwear/, "tee"], [/kurta|sherwani|dhoti|veshti/, "kurta"], [/blazer|suit|coat|jacket/, "blazer"], [/belt|wallet|tie/, "belt"]], "shirt");
  const tone = first([[/check/, "brick"], [/stripe|line/, "line"], [/dot|print/, "dotty"], [/navy/, "navy"], [/black/, "black"], [/white/, "white"], [/maroon|wine|red/, "maroon"], [/olive|green/, "olive"], [/brown|tan|coffee/, "brown"], [/mustard|yellow/, "mustard"], [/beige|khaki|sand/, "beige"], [/cream|off ?white|ivory/, "cream"], [/grey|gray|ash/, "grey"], [/sky|light blue/, "sky"], [/blue|denim|indigo/, "denim"]], { jeans: "denim", trousers: "navy", polo: "olive", tee: "white", kurta: "cream", blazer: "navy", belt: "brown", shirt: "sky" }[kind]!);
  return `${kind}:${tone}`;
}
