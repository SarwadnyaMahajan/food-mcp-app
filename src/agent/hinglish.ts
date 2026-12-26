/**
 * Genie's own sentences in Hinglish. Code writes them, not a model, so a price or an allergy warning cannot change on the way,
 * and the reply is as fast as in English. A sentence without a match stays in English, so nothing is ever lost.
 */

const and = (items: string) => items.replace(/ and (?!.* and )/, " aur ");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const WHEN: Record<string, string> = { today: "aaj", yesterday: "kal", "this week": "is hafte", "last week": "pichle hafte", "this month": "is mahine", "last month": "pichle mahine", "so far": "ab tak" };
const PERIOD = `(${Object.keys(WHEN).join("|")})`;
const ABOUT = "(?: with (.+?))?(?: from (.+?))?";
const about = (dish?: string, place?: string, of = "ke") => `${place ? `${place} se ` : ""}${dish ? `${dish} ${of} ` : ""}`;
const STATUS: Record<string, string> = { placed: "place ho gaya hai", accepted: "restaurant ne accept kar liya hai", preparing: "ban raha hai", "out for delivery": "raaste mein hai", delivered: "deliver ho gaya hai", cancelled: "cancel ho gaya hai" };
const BY: Record<string, string> = { "less spicy": "kam teekha", spicier: "zyada teekha", cheaper: "sasta", faster: "jaldi aane wala" };
const reasons = (text: string) => and(text).replace(/under (₹\d+)/, "$1 ke andar").replace(/within (\d+) minutes/, "$1 minute mein").replace("at that spice level", "utna teekha").replace("with that rating", "us rating ka");

type Row = [RegExp, string | ((...found: string[]) => string)];
const ROWS: Row[] = [
  // The bill
  [/ and (?=\d+ × )/g, " aur "],
  [/ for (₹[\d,]+), in about (\d+) minutes\./g, ", $1, lagbhag $2 minute mein."],
  [/The total (₹[\d,]+) is above the usual budget of (₹[\d,]+)\./g, "Total $1 aapke budget $2 se zyada hai."],
  [/Shall I place it\?/g, "Order kar doon?"],
  [/(?:That comes|(\d+ × [^₹]+?) comes) to (₹[\d,]+), above your (₹[\d,]+) limit\. Say "something cheaper", or give me a new limit such as "under (\d+)"\./g,
    (_, items, total, limit, next) => `${items ? `${items} ka` : "Iska"} total ${total} hai, jo aapki ${limit} ki limit se upar hai. "something cheaper" boliye, ya nayi limit bataiye, jaise "under ${next}".`],
  [/Remove it and I can carry on\./g, "Isse hata dijiye, phir aage badhte hain."],
  [/Please check this first\./g, "Pehle yeh dekh lijiye."],
  [/Just to be sure, please answer with only "yes", or tell me what to change\./g, 'Pakka karne ke liye sirf "yes" boliye, ya bataiye kya badalna hai.'],
  [/One more check, because this is a large order: the total is (₹[\d,]+)\. Are you sure you want to place it\?/g, "Ek baar aur pooch lete hain, kyunki yeh bada order hai: total $1 hai. Pakka order kar doon?"],
  [/This is a large order, (₹[\d,]+), so I need more than a spoken yes\. Please type yes to place it\./g, "Yeh bada order hai, $1, isliye bolna kaafi nahi hai. Order karne ke liye yes type kijiye."],
  [/Done! Your order from (.+?) is placed\. Order (\S+), (₹[\d,]+), arriving in about (\d+) minutes\./g, "Ho gaya! $1 se aapka order place ho gaya. Order $2, $3, lagbhag $4 minute mein pahunchega."],
  [/No problem, I have not ordered anything\. Your cart is saved\./g, "Koi baat nahi, kuch order nahi kiya. Aapka cart waisa hi hai."],
  [/Okay, I have not ordered anything\. Your cart is saved\./g, "Theek hai, kuch order nahi kiya. Aapka cart waisa hi hai."],
  [/There is nothing waiting for a yes\./g, "Abhi yes karne ke liye kuch nahi hai."],
  [/Your order is not placed yet\. Say yes if you want me to place it\./g, "Aapka order abhi place nahi hua. Order karna ho to yes boliye."],
  [/The order changed after the preview\./g, "Bill dikhane ke baad order badal gaya."],
  [/That confirmation has expired\./g, "Woh bill purana ho gaya."],
  [/That confirmation id is not valid\./g, "Woh bill ab valid nahi hai."],
  [/This confirmation was already used, so no new order was placed\./g, "Yeh order pehle hi ho chuka hai, isliye naya order nahi kiya."],
  [/Ordering is paused for a short while\. Nothing was ordered\./g, "Ordering thodi der ke liye band hai. Kuch order nahi hua."],
  // The cart
  [/The cart already has food from (.+?)\. One order can only come from one restaurant\./g, "Cart mein pehle se $1 ka khana hai. Ek order ek hi restaurant se aa sakta hai."],
  [/Shall I empty the cart and add (.+?) from ([^?]+?) instead\?/g, (_, items, place) => `Cart khali karke ${place} se ${and(items!)} daal doon?`],
  [/Your cart already has food from (.+?)\. Shall I empty it and add your (last|usual) order from ([^?]+?) instead\?/g, (_, old, which, place) => `Cart mein pehle se ${old} ka khana hai. Use khali karke ${place} wala aapka ${which === "last" ? "pichla" : "usual"} order daal doon?`],
  [/Your cart has (.+?), which I can no longer order for you: /g, (_, items) => `Aapke cart mein ${and(items!)} hai, jo ab order nahi ho sakta: `],
  [/Say "remove the (.+?)" and I will find something else\./g, '"remove the $1" boliye, phir kuch aur dhoondhte hain.'],
  [/Okay, your cart stays as it is\./g, "Theek hai, cart waisa hi rahega."],
  [/(?:Your|The) cart is empty now\./g, "Aapka cart ab khali hai."],
  [/Your cart is empty, so there is nothing to time yet\. Every dish I show has its delivery time next to it\./g, "Aapka cart khali hai, isliye abhi time nahi bata sakte. Har dish ke saath uska delivery time likha hota hai."],
  [/(?:Your|The) cart is empty\./g, "Aapka cart abhi khali hai."],
  [/There is nothing in your cart yet\. Which dish do you mean\?/g, "Cart mein abhi kuch nahi hai. Kaunsi dish ki baat ho rahi hai?"],
  [/I do not see "(.+?)" in your cart\. It has (.+?)\.$/g, (_, dish, items) => `Cart mein "${dish}" nahi hai. Usme ${and(items!)} hai.`],
  [/Which one do you mean: (.+?)\?/g, (_, items) => `Kaunsa wala: ${and(items!).replace(" aur ", " ya ")}?`],
  [/I removed (.+?)\. (?=\d+ × |Aapka cart)/g, "$1 hata diya. "],
  [/I took out (.+?)\. (?=\d+ × )/g, "$1 nikaal diya. "],
  [/I swapped (.+?) for (.+?) \((?:(₹?[\d,]+)( minutes)?|spice (\d)) instead of (₹?[\d,]+)\)\./g, (_, old, dish, now, minutes, spice, was) => `${old} ki jagah ${dish} daal diya (${spice ? `teekha ${was} se ${spice}` : `${was} ki jagah ${now}${minutes ? " minute" : ""}`}).`],
  [/I could not find anything (less spicy|spicier|cheaper|faster) than (.+?) that suits you\./g, (_, by, dish) => `${dish} se ${BY[by!]} aapke liye kuch nahi mila.`],
  [/I can add 1 to (\d+) of a dish\. Please say it again with a number in that range, for example "make it 2"\./g, 'Ek dish 1 se $1 tak daal sakte hain. Is range ka number boliye, jaise "make it 2".'],
  [/At most (\d+) of one dish per order\./g, "Ek order mein ek dish zyada se zyada $1."],
  [/(\d+) of which one\? Tell me its number\./g, "Kaunsa wala $1? Uska number bataiye."],
  [/That dish is not in the cart\./g, "Woh dish cart mein nahi hai."],
  // Why a dish is refused. These carry the safety message, so every word is kept.
  [/(?:^|(?<=[.:] ))([^.:]+?) cannot be ordered\. /g, "$1 order nahi ho sakta. "],
  [/This dish does not fit a (\w+) diet\./g, "Yeh dish $1 diet mein nahi aati."],
  [/This dish contains ([\w ]+)\./g, "Is dish mein $1 hai."],
  [/We have no data on ([\w ]+), so we cannot confirm this dish is safe\./g, "Hamare paas $1 ka data nahi hai, isliye pakka nahi keh sakte ki yeh dish safe hai."],
  [/(?:^|(?<=\. ))([^.]+?) is in (\w+) and does not deliver to (\w+)\./g, "$1 $2 mein hai aur $3 mein deliver nahi karta."],
  [/(?:^|(?<=\. ))([^.]+?) is closed and cannot take orders\./g, "$1 band hai aur abhi order nahi le sakta."],
  [/It does not fit what you told me in this chat\./g, "Aapne is chat mein jo bataya, yeh usme fit nahi hoti."],
  [/It is no longer on the menu\./g, "Yeh ab menu mein nahi hai."],
  [/I have no data on (.+?), so please check that with the restaurant\./g, (_, what) => `Mere paas ${and(what!)} ka data nahi hai, isliye restaurant se zaroor pooch lijiye.`],
  [/I have no data on (.+?), so I cannot promise any dish is safe\./g, (_, what) => `Mere paas ${and(what!)} ka data nahi hai, isliye kisi dish ko safe nahi keh sakte.`],
  [/I have no data on (.+?), so I will not order any dish for you in this chat rather than guess\./g, (_, what) => `Mere paas ${and(what!)} ka data nahi hai. Andaza lagane ke bajay is chat mein koi dish order nahi hogi.`],
  [/From now on I leave out every dish with (.+?) in this chat\. Add it to your profile to keep it for good\./g, (_, what) => `Ab se is chat mein ${and(what!)} wali koi dish nahi dikhegi. Hamesha ke liye ise apni profile mein add kijiye.`],
  [/By our data, nothing in your cart has (.+?), and I will leave it out from now on\./g, (_, what) => `Hamare data ke hisaab se cart mein kisi cheez mein ${and(what!)} nahi hai, aur ab se aisi dish nahi dikhegi.`],
  [/If someone has trouble breathing, swelling or a strong allergic reaction, call 112 now or go to the nearest hospital\. Please do not wait for a reply here\. I have not ordered anything with this message\./g, "Agar kisi ko saans lene mein dikkat, soojan ya tez allergic reaction hai, to abhi 112 par call kijiye ya sabse paas ke hospital jaiye. Yahan jawab ka intezaar mat kijiye. Is message se kuch order nahi hua hai."],
  // Finding food
  [/Here are some options that fit\./g, "Yeh rahe kuch options jo aapke liye sahi hain."],
  [/Here is what I found\./g, "Yeh mila."],
  [/Here are some more\./g, "Yeh rahe kuch aur."],
  [/Here are the others\. Tell me a number and I will swap it for (.+?)\.$/g, "Yeh rahe baaki. Number bataiye, $1 ki jagah woh aa jayega."],
  [/Here are the others\./g, "Yeh rahe baaki."],
  [/I could not find (.+?) near you that fits your diet, allergies and limits\./g, "Aapki diet, allergy aur limits ke hisaab se paas mein $1 nahi mila."],
  [/I could not find (.+?) near you that fits, but I did find (.+?)\. (?=Tell)/g, (_, no, yes) => `${and(no!)} aapke paas nahi mila, par ${and(yes!)} mil gaya. `],
  [/I could not find (.+?) that fits\./g, "Aapki limits mein $1 nahi mila."],
  [/I could not find (.+?) ((?:under ₹|within \d|at that spice|with that rating)[^.]*)\./g, (_, what, why) => `${what === "a match" ? "Kuch" : what} nahi mila jo ${reasons(why!)} ho.`],
  [/These are the closest safe options\./g, "Yeh sabse kareeb ke safe options hain."],
  [/Tell me a number to (?:add|pick) one\./g, "Jo pasand ho uska number bataiye."],
  [/I did not understand "(.+?)", but these match "(.+?)"\./g, '"$1" samajh nahi aaya, par yeh "$2" se milte hain.'],
  [/Of these, (.+?) from (.+?) is the best match: (₹[\d,]+), (\d+) minutes, spice (\d) of 5\. Shall I add it\?/g, "Inme sabse sahi $2 ka $1 hai: $3, $4 minute, teekha 5 mein se $5. Cart mein daal doon?"],
  [/Please pick a number from 1 to (\d+)\./g, "1 se $1 tak ka number chuniye."],
  [/I have not shown you any options yet\./g, "Abhi tak koi option nahi dikhaya."],
  [/I have no more options for that\./g, "Iske aur options nahi hain."],
  [/I found no single restaurant near you with (.+?), and one order can only come from one\. Here is the best of each\./g, (_, items) => `Aapke paas aisa ek bhi restaurant nahi mila jahan ${and(items!)} dono hon, aur ek order ek hi jagah se aata hai. Yeh har ek ka best hai.`],
  // Restaurants
  [/I could not find an open restaurant called "(.+?)" near you\. Is there another one you like, or what would you like to eat\?/g, '"$1" naam ka koi khula restaurant paas mein nahi mila. Koi aur pasand hai, ya bataiye kya khana hai?'],
  [/These are the best-rated dishes at (.+?) that suit you\./g, "$1 ki sabse achhi rating wali dishes jo aapke liye sahi hain."],
  [/(?:^|(?<=\. ))([^.]+?) is closed right now\./g, "$1 abhi band hai."],
  [/There are (\d+) places with that name near you\./g, "Is naam ki $1 jagah aapke paas hain."],
  [/Open near you now: (\d+) (?:(.+?) )?restaurants?\./g, (_, n, cuisine) => `Aapke paas abhi ${n} ${cuisine ? `${cuisine} ` : ""}restaurant ${n === "1" ? "khula hai" : "khule hain"}.`],
  [/Whose menu would you like to see\?/g, "Kiska menu dekhna hai?"],
  [/(?:^|(?<=\. ))([^.]+?) has no (.+?) that fits\./g, "$1 mein aapke liye $2 nahi hai."],
  [/Nothing there meets those limits, so this is everything that is safe for you\./g, "Un limits mein wahan kuch nahi hai, isliye yeh sab hai jo aapke liye safe hai."],
  [/Nothing on the menu of (.+?) suits your diet and allergies\. Shall we look somewhere else\?/g, "$1 ke menu mein aapki diet aur allergy ke hisaab se kuch nahi hai. Kahin aur dekhein?"],
  [/Here is what fits at (.+?), best rated first\./g, "$1 mein yeh aapke liye sahi hai, sabse achhi rating pehle."],
  [/Here is the menu of (.+?), best rated first\./g, "Yeh raha $1 ka menu, sabse achhi rating pehle."],
  [/I left out (\d+) dish(?:es)? that do(?:es)? not suit your diet or allergies\./g, "$1 dish nahi dikhayi, jo aapki diet ya allergy ke hisaab se sahi nahi."],
  [/Yes, I am finding food for you in (.+?)\./g, "Haan, $1 mein hi aapke liye khana dhoondh rahe hain."],
  [/We deliver in (.+?), but your profile says (.+?), so I only show restaurants there\. Change the city in your profile to order in (.+?)\.$/g, "Hum $1 mein deliver karte hain, par aapki profile mein $2 hai, isliye wahin ke restaurant dikhte hain. $1 mein order karne ke liye profile mein city badaliye."],
  [/Your profile says (.+?), so I only show restaurants there\. We deliver in (.+?)\.$/g, (_, city, all) => `Aapki profile mein ${city} hai, isliye wahin ke restaurant dikhte hain. Hum ${and(all!)} mein deliver karte hain.`],
  // Orders
  [/Your order from (.+?) is cancelled\./g, "$1 wala aapka order cancel ho gaya."],
  [/Your order from (.+?) is (placed|accepted|preparing|out for delivery|delivered)\./g, (_, place, s) => `${place} se aapka order ${STATUS[s!]}.`],
  [/It was due about (\d+) minutes after you ordered\./g, "Order karne ke lagbhag $1 minute baad aana tha."],
  [/The order is (placed|accepted|preparing|out for delivery|delivered|cancelled), so it can no longer be cancelled\./g, (_, s) => `Order ${STATUS[s!]}, isliye ab cancel nahi ho sakta.`],
  [/You have no orders yet\.|There are no orders yet\./g, "Abhi tak aapka koi order nahi hai."],
  [/You have no order to cancel\./g, "Cancel karne ke liye koi order nahi hai."],
  [/I found no past order from "(.+?)"\./g, '"$1" se koi purana order nahi mila.'],
  [/You have not ordered with me yet, so I do not know your usual\./g, "Aapne abhi tak yahan order nahi kiya, isliye aapka usual pata nahi."],
  [/(?:^|(?<=\. ))([^.]+?) is not on Twiggy any more\./g, "$1 ab Twiggy par nahi hai."],
  [/I cannot repeat that order now\./g, "Woh order abhi dobara nahi ho sakta."],
  [/Your last order from (.+?) again\./g, "$1 se aapka pichla order phir se."],
  [/Your usual from (.+?), which you have ordered (\d+) times\./g, "$1 se aapka usual, jo aapne $2 baar order kiya hai."],
  [/Your usual from (.+?)\. (?=\d+ × |I left)/g, "$1 se aapka usual. "],
  [/I left out (.+?)\. /g, (_, items) => `${and(items!)} nahi daala. `],
  [new RegExp(`I found no orders${ABOUT} ${PERIOD}\\.`, "g"), (_, dish, place, when) => cap(`${WHEN[when!]} ${about(dish, place, "ka")}koi order nahi mila.`)],
  [new RegExp(`You placed (\\d+) orders?${ABOUT} ${PERIOD}\\.`, "g"), (_, n, dish, place, when) => cap(`${WHEN[when!]} aapne ${about(dish, place)}${n} order ${n === "1" ? "kiya" : "kiye"}.`)],
  [new RegExp(`Your last 5 of (\\d+) orders${ABOUT} ${PERIOD}\\.`, "g"), (_, n, dish, place, when) => cap(`${WHEN[when!]} ${about(dish, place)}${n} order hue, yeh aakhri 5 hain.`)],
  [new RegExp(`You spent (₹[\\d,]+) on (\\d+) orders?${ABOUT} ${PERIOD}\\.`, "g"), (_, sum, n, dish, place, when) => cap(`${WHEN[when!]} aapne ${about(dish, place)}${n} order par ${sum} kharch kiye.`)],
  [new RegExp(`Your most ordered dishes ${PERIOD}:`, "g"), (_, when) => cap(`${WHEN[when!]} aapki sabse zyada order ki hui dishes:`)],
  [new RegExp(`Your most used restaurants ${PERIOD}:`, "g"), (_, when) => cap(`${WHEN[when!]} aapke sabse zyada order wale restaurant:`)],
  [/(\d{1,2} [A-Z][a-z]{2,3}: [^₹]+?) from ([^₹]+?), (₹[\d,]+)/g, "$1, $2 se, $3"],
  // Tastes
  [/I do not know a dish or ingredient called "(.+?)", so I could not save that\./g, '"$1" naam ki koi dish ya cheez nahi pata, isliye save nahi hua.'],
  [/Saved\. I will show (.+?) (first|last) from now on\. This only changes the order\. If you must never eat something, add it to your profile and I will block it\./g, (_, what, where) => `Save ho gaya. Ab se ${and(what!)} sabse ${where === "first" ? "pehle" : "baad mein"} dikhega. Isse sirf list ka kram badalta hai. Jo cheez bilkul nahi khani, use profile mein add kijiye, woh block ho jayegi.`],
  [/Done, I forgot (.+?)\. Your diet and allergies have not changed\./g, (_, what) => `Theek hai, ${and(what!)} bhula diya. Aapki diet aur allergy waisi hi hain.`],
  [/I had nothing like that saved\./g, "Aisa kuch save nahi tha."],
  // Small talk and questions
  [/Hi, I am Genie\. Tell me what you feel like eating, for example "something spicy under 300 in 30 minutes", and I will find dishes that are safe for you\./g, 'Namaste, main Genie hoon. Bataiye kya khane ka mann hai, jaise "kuch teekha 300 ke andar, 30 minute mein", aur aapke liye safe dishes mil jayengi.'],
  [/Happy to help! What are you in the mood for: something spicy, a biryani, a light meal or a dessert\? You can add a budget too\./g, "Zaroor! Kya khane ka mann hai: kuch teekha, biryani, halka khana ya meetha? Budget bhi bata sakte hain."],
  // Paying and offers
  [/How would you like to pay\?/g, "Kaise pay karna hai?"],
  [/Okay, cash on delivery\./g, "Theek hai, cash on delivery."],
  [/Okay, UPI\. This is a demo, so the QR code takes no money\./g, "Theek hai, UPI. Yeh demo hai, QR code se koi paisa nahi katega."],
  [/These are the demo offers\. Pick one to use it\./g, "Yeh demo offers hain. Jo chahiye use chuniye."],
  [/I know no offer called (".*?")\. Say "offers" to see them\./g, "$1 naam ka koi offer nahi hai. \"offers\" boliye, sab dikh jayenge."],
  [/([A-Z]+\d+) is on your bill\./g, "$1 bill par lag gaya."],
  [/Okay, no offer\./g, "Theek hai, koi offer nahi."],
  [/([A-Z]+\d+) needs dishes for (₹[\d,]+), and the cart has (₹[\d,]+)\./g, "$1 ke liye kam se kam $2 ki dishes chahiye, cart mein $3 ki hain."],
  [/Your order stays as it is\. Say "checkout" to see it again\./g, "Aapka order waisa hi hai. Dobara dekhne ke liye \"checkout\" boliye."],
  [/([A-Z]+\d+) no longer applies, because the dishes cost less now\./g, "$1 ab nahi lagega, kyunki dishes ka total kam ho gaya."],
  // Addresses and notes
  [/It goes to (.+?)\. You can also add a note for the chef\./g, "Yeh $1 par jayega. Chef ke liye note bhi likh sakte hain."],
  [/Okay, this goes to (.+?)\. /g, "Theek hai, yeh $1 par jayega. "],
  [/Where should it go\?/g, "Kis address par bhejna hai?"],
  [/I have no saved address called (".*?")\. Pick one of these, or add it\./g, "Mere paas $1 naam ka address nahi hai. Inme se chuniye, ya naya add kijiye."],
  [/Tap (".*?") and fill it in\. It can also be for someone else, with their phone number\./g, "$1 dabaiye aur details bhariye. Kisi aur ke liye bhi ho sakta hai, unke phone number ke saath."],
  [/([^.]+?) does not deliver to (.+?)\. Shall I empty the cart and look for food there\?/g, "$1 $2 mein deliver nahi karta. Kya cart khali karke wahan ka khana dhoondh doon?"],
  [/Okay, your cart is empty and I am looking for food in (.+?) now\./g, "Theek hai, cart khali hai aur ab $1 mein khana dhoondh rahe hain."],
  [/What should I tell the chef\?/g, "Chef ko kya bolna hai?"],
  [/I will tell the chef: (".*?")\./g, "Chef ko yeh bata diya jayega: $1."],
  [/Okay, no note for the chef\./g, "Theek hai, chef ke liye koi note nahi."],
  [/That is too long for a note\. Please use at most (\d+) characters\./g, "Note bahut lamba hai. $1 characters tak likhiye."],
  [/A note alone is not safe enough, so I also leave out every dish with (.+?)\./g, (_, what) => `Sirf note kaafi nahi hai, isliye ${and(what!)} wali koi dish nahi dikhegi.`],
  [/I saved the allergy in your profile, so you never have to tell me again\./g, "Yeh allergy aapki profile mein save ho gayi, dobara batane ki zaroorat nahi."],
  [/From now on I leave out every dish with ((?:(?!in this chat)[^.])+)\./g, (_, what) => `Ab se ${and(what!)} wali koi dish nahi dikhegi.`],
  [/Got it, I will stick to that in this chat\./g, "Theek hai, is chat mein iska dhyan rakha jayega."],
  [/You're welcome!/g, "Aapka swagat hai!"],
  [/Bye! Come back when you are hungry\./g, "Phir milte hain! Bhook lage to aa jaiye."],
  [/Sorry, I did not get that\. Shall I place the order\? Please say yes or no\./g, "Maaf kijiye, samajh nahi aaya. Yes ya no boliye. Order kar doon?"],
  [/Sorry, I did not get that\. Tell me a dish, or something like "spicy under 300"\./g, 'Maaf kijiye, samajh nahi aaya. Koi dish bataiye, ya kuch aisa: "teekha 300 ke andar".'],
  [/I can only help with food and your orders here\./g, "Yahan sirf khane aur aapke orders mein madad ho sakti hai."],
  [/Okay, no problem\. Tell me when you feel like eating something\./g, "Theek hai, koi baat nahi. Jab kuch khane ka mann ho, bataiye."],
  [/Could you tell me a bit more about what you would like to eat\?/g, "Thoda aur bataiye, kya khane ka mann hai?"],
  [/Something went wrong on my side\. Nothing new was ordered unless you see an order above\. Please try again\./g, "Hamari taraf se kuch gadbad ho gayi. Agar upar order nahi dikh raha, to kuch naya order nahi hua. Phir se try kijiye."],
  [/Something went wrong and nothing was changed\. Please try again\./g, "Kuch gadbad ho gayi, par kuch badla nahi hai. Phir se try kijiye."],
  [/Twiggy is very busy right now\. Nothing was changed\./g, "Twiggy abhi bahut busy hai. Kuch badla nahi hai."],
  [/Which one would you like\? Tell me its number\./g, "Kaunsa chahiye? Uska number bataiye."],
  [/Which one would you like\?/g, "Kaunsa chahiye?"],
  [/What would you like to eat\?/g, "Kya khana hai?"],
  [/What else would you like to eat\?/g, "Aur kya khana hai?"],
  [/What would you like to order\?/g, "Kya order karna hai?"],
  [/What would you like to change\?/g, "Kya badalna hai?"],
  [/What would you like instead\?/g, "Uski jagah kya chahiye?"],
  [/What would you like next\?/g, "Ab kya chahiye?"],
  [/What else are you in the mood for\?/g, "Aur kya khane ka mann hai?"],
  [/Would you like to try something else\?/g, "Kuch aur try karein?"],
  [/^Okay\. /g, "Theek hai. "],
];

/** Genie's finished English sentence, or several, in Hinglish. */
export const hinglish = (text: string): string => ROWS.reduce((t, [english, hindi]) => (typeof hindi === "string" ? t.replace(english, hindi) : t.replace(english, hindi as (...a: string[]) => string)), text);

const ONES = " one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "  twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
/** 296 as "two hundred ninety six". */
export function inWords(n: number): string {
  if (n === 0) return "zero";
  if (n >= 100_000) return `${inWords(Math.floor(n / 100_000))} lakh ${n % 100_000 ? inWords(n % 100_000) : ""}`.trim();
  if (n >= 1_000) return `${inWords(Math.floor(n / 1_000))} thousand ${n % 1_000 ? inWords(n % 1_000) : ""}`.trim();
  if (n >= 100) return `${ONES[Math.floor(n / 100)]} hundred ${n % 100 ? inWords(n % 100) : ""}`.trim();
  return n < 20 ? ONES[n]! : `${TENS[Math.floor(n / 10)]} ${ONES[n % 10]}`.trim();
}
