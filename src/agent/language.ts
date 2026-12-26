/** Which language to answer in. Kept apart from the sentences, because the browser needs only this. */
export type Lang = "hi" | "en";

/** Words that only Hindi has. "Do", "teen", "main" and "to" are left out, because English has them too. */
const HINDI = /[\u0900-\u097F]|\b(?:ku+ch+|kuchh|muj+he?|mujhko|cha+h?iy?e|dikha+(?:o|do|iye|na)?|bata+(?:o|iye|na)|kar(?:o|do|na|ke|iye)|kar (?:do|dijiye|de)|kr ?do|de ?do|dijiye|hai|hain|hoon|nahi+n?|nhi|haa+n+|haanji|aur|kya|kaise|kaisa|kahan|kitn[aei]|kaun|(?:kaun|kon) ?sa|wal[aei]|te+kh[aei]|tikh[aei]|mee+th[aei]|mith[aei]|halk[aei]|sast[aei]|[zj]yada|thod[aei]|bahut|bohot|ac+h+[aei]|the+k|thik|khana|khaana|khane|bhook?h?|mer[aei]|mein|se|ke|ki|ka|ko|liye|andar|tak|lao|mangwa(?:o|do)?|mangao|bhej(?:o|do)?|hata(?:o|do)|wahi|yeh|woh|sirf|pehl[aei]|dusr[aei]|teesr[aei]|shukriya|dhanyava?a?d|abhi|jaldi|bina|rupa+ye|banao|chaleg[ai]|dalna|dalo|daal(?:o|do|na)?)\b/i;
/** Enough English to be sure. "Yes", "2" or "masala dosa" could follow either language, so they change nothing. */
const ENGLISH = /\b(?:i|i'm|i'd|i'll|the|what|which|is|are|please|show|me|my|would|can|could|something|anything|give|want|need|how|you|your|find|with|without|for)\b/i;

/** The language to answer in. Short or neutral messages keep the one the chat already has. */
export function languageOf(text: string, before: Lang = "en"): Lang {
  if (HINDI.test(text)) return "hi";
  return ENGLISH.test(text) && text.trim().split(/\s+/).length >= 3 ? "en" : before;
}
