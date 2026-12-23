/**
 * The bigha has no standard size: it is three times as large in Nepal as in
 * Assam, and differs between districts of one state. So every size is a unit
 * of its own, "bigha_1338" for one of 1,338 square metres, and areas recorded
 * in different regions can be added and compared.
 */

/** What plain "bigha", from before sizes could be chosen, has always been counted as. */
const UNSPECIFIED = 2500;

/** Sizes in common use, in square metres, and where. Names of places are in units.bigha_places. */
export const BIGHA_SIZES = [1338, 2529, 1619, 632, 843, 809, 2023, 1115, 6773] as const;

export const isBigha = (unit: string | null | undefined): boolean => /^bighas?(_\d+)?$/i.test(unit?.trim() ?? '');

export const bighaUnit = (squareMetres: number): string => `bigha_${Math.round(squareMetres)}`;

/** True for a bigha whose size nobody has confirmed. */
export const isUnspecifiedBigha = (unit: string | null | undefined): boolean => isBigha(unit) && !/\d/.test(unit!);

/** The size of a bigha unit in square metres, or null for any other unit. */
export const bighaSquareMetres = (unit: string | null | undefined): number | null =>
  isBigha(unit) ? Number(unit!.match(/\d+/)?.[0] ?? UNSPECIFIED) : null;

/**
 * The bigha of a state, or null where several are in use (Uttar Pradesh,
 * Rajasthan, Uttarakhand) or the state is not known. People type the state
 * themselves, in English or in their own script.
 */
const BY_STATE: [size: (typeof BIGHA_SIZES)[number], state: RegExp][] = [
  [1338, /assam|bengal|bangladesh|असम|অসম|আসাম|पश्चिम बंगाल|পশ্চিমবঙ্গ|বাংলাদেশ/],
  [2529, /bihar|jharkhand|बिहार|झारखंड/],
  [809, /himachal|हिमाचल/],
  [2023, /punjab|haryana|पंजाब|हरियाणा|ਪੰਜਾਬ/],
  [1115, /madhya pradesh|मध्य प्रदेश/],
  [6773, /nepal|नेपाल/],
];

export const usualBighaIn = (state: string | null | undefined): string | null => {
  const size = BY_STATE.find(([, name]) => name.test(state?.toLowerCase() ?? ''))?.[0];
  return size ? bighaUnit(size) : null;
};

/** An area unit for files, which are in English and have to say how large the bigha is. */
export const unitForFile = (unit: string | null | undefined): string => {
  const size = bighaSquareMetres(unit);
  return size === null ? (unit ?? '') : `bigha (${size} sq m)`;
};
