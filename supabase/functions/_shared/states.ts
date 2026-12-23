/**
 * The states and union territories of India as this app writes them, with the
 * other ways they are written: by people, in English or their own script, and
 * by the government's price list.
 */
const STATES: [name: string, others: RegExp][] = [
  ['Andaman and Nicobar Islands', /andaman|अंडमान/],
  ['Andhra Pradesh', /andhra|आंध्र|ఆంధ్ర/],
  ['Arunachal Pradesh', /arunachal|अरुणाचल/],
  ['Assam', /assam|asom|असम|অসম|আসাম/],
  ['Bihar', /bihar|बिहार/],
  ['Chandigarh', /chandigarh|चंडीगढ़|चण्डीगढ़/],
  ['Chhattisgarh', /ch+at+isgarh|छत्तीसगढ़/],
  ['Dadra and Nagar Haveli and Daman and Diu', /dadra|daman|दादरा|दमन/],
  ['Delhi', /delhi|दिल्ली/],
  ['Goa', /\bgoa\b|गोवा/],
  ['Gujarat', /gujarat|गुजरात|ગુજરાત/],
  ['Haryana', /haryana|हरियाणा/],
  ['Himachal Pradesh', /himachal|हिमाचल/],
  ['Jammu and Kashmir', /jammu|kashmir|जम्मू|कश्मीर/],
  ['Jharkhand', /jharkhand|झारखंड|झारखण्ड/],
  ['Karnataka', /karnataka|कर्नाटक|ಕರ್ನಾಟಕ/],
  ['Kerala', /kerala|केरल|കേരള/],
  ['Ladakh', /ladakh|लद्दाख/],
  ['Lakshadweep', /lakshadweep|लक्षद्वीप/],
  ['Madhya Pradesh', /madhya|मध्य/],
  ['Maharashtra', /maharashtra|महाराष्ट्र/],
  ['Manipur', /manipur|मणिपुर/],
  ['Meghalaya', /meghalaya|मेघालय/],
  ['Mizoram', /mizoram|मिज़ोरम|मिजोरम/],
  ['Nagaland', /nagaland|नागालैंड/],
  ['Odisha', /odisha|orissa|ओडिशा|उड़ीसा|ଓଡ଼ିଶା/],
  ['Puducherry', /puducherry|pondicherry|पुडुचेरी/],
  ['Punjab', /punjab|पंजाब|ਪੰਜਾਬ/],
  ['Rajasthan', /rajasthan|राजस्थान/],
  ['Sikkim', /sikkim|सिक्किम/],
  ['Tamil Nadu', /tamil|तमिल|தமிழ்/],
  ['Telangana', /telangana|तेलंगाना|తెలంగాణ/],
  ['Tripura', /tripura|त्रिपुरा|ত্রিপুরা/],
  ['Uttar Pradesh', /uttar pradesh|^u\.?p\.?$|उत्तर प्रदेश/],
  ['Uttarakhand', /utt?a?rakhand|uttaranchal|उत्तराखंड|उत्तराखण्ड/],
  ['West Bengal', /bengal|पश्चिम बंगाल|পশ্চিমবঙ্গ|পশ্চিম বঙ্গ/],
];

/** The state meant by a text, or null when it names none in India. */
export const stateOf = (text: string | null | undefined): string | null => {
  const written = (text ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  return (written && STATES.find(([, others]) => others.test(written))?.[0]) || null;
};

export const STATE_NAMES = STATES.map(([name]) => name);
