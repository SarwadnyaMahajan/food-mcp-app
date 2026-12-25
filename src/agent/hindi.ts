/**
 * Speech recognition writes Hindi in Devanagari. This spells it in Latin letters, the way people type Hinglish,
 * so one parser reads both. The model still gets the original text.
 */

const PAIRS = `
हां haan|हाँ haan|जी ji|नहीं nahi|नही nahi|मत mat|ना na|बिना bina|ठीक theek|है hai|हैं hain|हूं hoon|कर kar|करो karo|दो do|दीजिए dijiye|दे de|देना dena|दिखाओ dikhao|दिखा dikha
मुझे mujhe|मेरा mera|मेरी meri|मेरे mere|मैं main|मैंने maine|को ko|का ka|की ki|के ke|से se|में mein|मे mein|पे pe|पर par|और aur|या ya|तक tak|अंदर andar|कम kam|ज्यादा zyada|बिल्कुल bilkul|बिलकुल bilkul|बहुत bahut|थोड़ा thoda|सा sa|सी si
कुछ kuch|कोई koi|क्या kya|कौन kaun|कहां kahan|कितना kitna|कितने kitne|यह yeh|ये ye|वह woh|वो wo|इसको isko|इसे ise|वही wahi|हमेशा hamesha|पिछली pichli|पिछला pichla|बार baar|वाला wala|वाली wali
पहला pehla|पहली pehli|दूसरा dusra|दूसरी dusri|तीसरा teesra|तीसरी teesri|एक ek|तीन teen|चार char|पांच paanch|सौ sau|रुपये rupaye|रुपए rupaye|रुपयों rupaye|मिनट minute|मिनिट minute|घंटे hour|घंटा hour
चाहिए chahiye|चाहिये chahiye|खाना khana|खाने khana|खाऊंगा khaunga|खिलाओ khilao|मंगवा mangwa|मंगाओ mangao|मंगा mangwa|मंगवाओ mangao|ऑर्डर order|आर्डर order|डालना dalna|डालो dalo|डाल dal do|हटा hata|कार्ट cart|कैंसल cancel|कैंसिल cancel|रहने rehne|रुको ruko
तीखा teekha|तीखी teekhi|मिर्ची mirchi|मिर्च mirchi|मसालेदार spicy|स्पाइसी spicy|चटपटा chatpata|मीठा meetha|मीठी meetha|मिठाई mithai|हल्का halka|हलका halka|हल्की halka|सस्ता sasta|सस्ती sasta
एलर्जी allergy|अलर्जी allergy|शाकाहारी vegetarian|वेज veg|नॉनवेज nonveg|जैन jain|मांसाहारी nonveg
मूंगफली moongphali|मुंगफली moongphali|मूँगफली moongphali|दूध doodh|डेयरी dairy|गेहूं wheat|मैदा maida|सोया soya|अंडा anda|अंडे anda|काजू kaju|बादाम badam|अखरोट walnut|पिस्ता pistachio|मछली fish|झींगा prawn|केकड़ा crab|ग्लूटेन gluten|नट्स nuts
मसाला masala|मैसूर mysore|डोसा dosa|दोसा dosa|इडली idli|सांभर sambar|सांबर sambar|मेदु medu|वड़ा vada|वडा vada|उपमा upma|रवा rava|बिरयानी biryani|बिरियानी biryani|हैदराबादी hyderabadi|दम dum|पनीर paneer|चिकन chicken|मुर्गा chicken|मटन mutton|गोश्त mutton
टिक्का tikka|बटर butter|कड़ाही kadai|कढ़ाई kadai|चिल्ली chilli|मंचूरियन manchurian|हक्का hakka|नूडल्स noodles|नूडल noodles|फ्राइड fried|राइस rice|चावल chawal|जीरा jeera|लेमन lemon|शेजवान schezwan
पाव pav|भाजी bhaji|पानी pani|पूरी puri|पुरी puri|भेल bhel|दाबेली dabeli|चाट chaat|छोले chole|भटूरे bhature|दाल dal|मखनी makhani|थाली thali|आलू aloo|पराठा paratha|पराठे paratha|रोगन rogan|जोश josh|खिचड़ी khichdi|सलाद salad|रोल roll
गुलाब gulab|जामुन jamun|रसमलाई rasmalai|कस्टर्ड custard|फ्रूट fruit|ब्राउनी brownie|चॉकलेट chocolate|चिक्की chikki|नाश्ता nashta|लंच lunch|डिनर dinner`;

const LETTERS: Record<string, string> = {
  अ: "a", आ: "aa", इ: "i", ई: "ee", उ: "u", ऊ: "oo", ए: "e", ऐ: "ai", ओ: "o", औ: "au", ऑ: "o", ऋ: "ri",
  क: "k", ख: "kh", ग: "g", घ: "gh", ङ: "n", च: "ch", छ: "chh", ज: "j", झ: "jh", ञ: "n", ट: "t", ठ: "th", ड: "d", ढ: "dh", ण: "n",
  त: "t", थ: "th", द: "d", ध: "dh", न: "n", प: "p", फ: "ph", ब: "b", भ: "bh", म: "m", य: "y", र: "r", ल: "l", व: "v", श: "sh", ष: "sh", स: "s", ह: "h", ळ: "l",
};
const SIGNS: Record<string, string> = { "ा": "a", "ि": "i", "ी": "i", "ु": "u", "ू": "u", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o", "ृ": "ri", "ं": "n", "ः": "", "्": "" };

/** One spelling per word: the dot below and the two nasal marks vary between keyboards. */
const plain = (w: string) => w.normalize("NFC").replaceAll("\u093C", "").replaceAll("\u0901", "\u0902");
const WORDS = new Map(PAIRS.split(/[|\n]/).filter(Boolean).map((p) => {
  const space = p.indexOf(" ");
  return [plain(p.slice(0, space)), p.slice(space + 1)] as const;
}));

function spell(word: string): string {
  const chars = [...word];
  return chars.map((c, i) => {
    if (c in SIGNS) return SIGNS[c];
    const letter = LETTERS[c];
    if (!letter) return "";
    const next = chars[i + 1];
    const bare = /[क-ह]/.test(c) && next !== undefined && !(next in SIGNS); // an unwritten "a", dropped at the end of a word
    return bare ? `${letter}a` : letter;
  }).join("");
}

/** Devanagari digits hide phone numbers from the masking patterns, so they are always converted first. */
export const latinDigits = (text: string) => text.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));

export function romanise(text: string): string {
  if (!/[\u0900-\u097F]/.test(text)) return text;
  return latinDigits(text).replace(/[।॥]/g, ". ").replace(/[\u0900-\u097F]+/g, (w) => WORDS.get(plain(w)) ?? spell(plain(w)));
}
