// Food ontology, reviewed by hand. Loaded into Postgres by the seed script.
// `contains` lists only ingredients that are certain from what the dish is.
// "Often made with" does not belong here, because every entry can block a dish.

/** ingredient -> allergen */
export const INGREDIENTS: Record<string, string | null> = {
  paneer: "dairy", milk: "dairy", butter: "dairy", wheat: "gluten", soy_sauce: "soy",
  peanut: "peanut", egg: "egg", prawn: "shellfish", crab: "shellfish", fish: "fish",
  chicken: null, mutton: null, potato: null, rice: null, lentil: null,
};

/** category -> search words */
export const CATEGORIES: Record<string, { aliases: string[] }> = {
  biryani: { aliases: ["biryani", "biriyani", "briyani"] },
  dosa: { aliases: ["dosa", "dosai"] },
  noodles: { aliases: ["noodles", "noodle", "chowmein", "chow mein"] },
  fried_rice: { aliases: ["fried rice"] },
  chaat: { aliases: ["chaat", "chat"] },
  curry: { aliases: ["curry", "gravy", "sabzi"] },
  salad: { aliases: ["salad"] },
  seafood: { aliases: ["seafood", "sea food"] },
  dessert: { aliases: ["dessert", "desserts", "sweet", "sweets", "mithai", "meetha"] },
  snack: { aliases: ["snack", "snacks", "nashta"] },
  breakfast: { aliases: ["breakfast"] },
  light_meal: { aliases: ["light", "halka", "healthy"] },
};

/** ingredient names people search for */
export const INGREDIENT_ALIASES: Record<string, string[]> = {
  paneer: ["paneer", "cottage cheese"], chicken: ["chicken", "murgh"], mutton: ["mutton", "lamb", "gosht"],
  egg: ["egg", "anda"], prawn: ["prawn", "prawns", "shrimp", "jhinga"], crab: ["crab", "kekda"],
  fish: ["fish", "machli", "machhi"], potato: ["aloo", "potato"], rice: ["rice", "chawal"],
  lentil: ["dal", "daal", "lentil", "lentils"],
};

/** dish -> { is_a, contains, aliases } */
export const DISHES: Record<string, { is_a?: string[]; contains?: string[]; aliases?: string[] }> = {
  "Mysore Masala Dosa": { is_a: ["dosa", "breakfast"], contains: ["potato"] },
  "Masala Dosa": { is_a: ["dosa", "breakfast"], contains: ["potato"] },
  "Rava Upma": { is_a: ["breakfast"], contains: ["wheat"], aliases: ["upma"] },
  "Idli Sambar": { is_a: ["breakfast", "light_meal"], aliases: ["idli", "idly"] },
  "Medu Vada": { is_a: ["breakfast", "snack"] },
  "Lemon Rice": { contains: ["rice"] },
  "Chettinad Chicken": { is_a: ["curry"], contains: ["chicken"], aliases: ["chicken chettinad"] },
  "Veg Manchurian": { contains: ["wheat", "soy_sauce"], aliases: ["manchurian", "gobi manchurian"] },
  "Kung Pao Chicken": { contains: ["chicken", "peanut", "soy_sauce"] },
  "Chilli Paneer": { contains: ["paneer", "soy_sauce"], aliases: ["chili paneer", "chilly paneer", "paneer chilli"] },
  "Schezwan Fried Rice": { is_a: ["fried_rice"], contains: ["rice", "soy_sauce"], aliases: ["schezwan rice", "szechuan fried rice"] },
  "Egg Fried Rice": { is_a: ["fried_rice"], contains: ["rice", "egg", "soy_sauce"] },
  "Veg Hakka Noodles": { is_a: ["noodles"], contains: ["wheat", "soy_sauce"], aliases: ["hakka noodles"] },
  "Paneer Biryani": { is_a: ["biryani"], contains: ["paneer", "rice"] },
  "Egg Biryani": { is_a: ["biryani"], contains: ["egg", "rice"] },
  "Veg Dum Biryani": { is_a: ["biryani"], contains: ["rice"], aliases: ["veg biryani", "vegetable biryani"] },
  "Mutton Biryani": { is_a: ["biryani"], contains: ["mutton", "rice"] },
  "Hyderabadi Chicken Biryani": { is_a: ["biryani"], contains: ["chicken", "rice"], aliases: ["chicken biryani", "hyderabadi biryani"] },
  "Pav Bhaji": { is_a: ["snack"], contains: ["wheat", "butter", "potato"] },
  "Vada Pav": { is_a: ["snack"], contains: ["wheat", "potato"], aliases: ["wada pav", "vada pao"] },
  "Pani Puri": { is_a: ["chaat", "snack"], contains: ["wheat"], aliases: ["golgappa", "gol gappa", "puchka"] },
  "Dabeli": { is_a: ["snack"], contains: ["wheat", "potato"] },
  "Bhel Puri": { is_a: ["chaat", "snack"], aliases: ["bhel"] },
  "Chicken Kathi Roll": { is_a: ["snack"], contains: ["chicken", "wheat"], aliases: ["kathi roll", "chicken roll"] },
  "Sprouts Chaat": { is_a: ["chaat", "light_meal"] },
  "Paneer Tikka Salad": { is_a: ["salad", "light_meal"], contains: ["paneer"] },
  "Millet Khichdi": { is_a: ["light_meal"], aliases: ["khichdi"] },
  "Grilled Chicken Bowl": { is_a: ["light_meal"], contains: ["chicken"] },
  "Quinoa Salad": { is_a: ["salad", "light_meal"] },
  "Rasmalai": { is_a: ["dessert"], contains: ["milk"], aliases: ["ras malai"] },
  "Fruit Custard": { is_a: ["dessert"], contains: ["milk"], aliases: ["custard"] },
  "Peanut Chikki": { is_a: ["dessert"], contains: ["peanut"], aliases: ["chikki"] },
  "Gulab Jamun": { is_a: ["dessert"], contains: ["milk"], aliases: ["gulab jamoon"] },
  "Chocolate Brownie": { is_a: ["dessert"], contains: ["egg", "wheat"], aliases: ["brownie"] },
  "Jeera Rice": { contains: ["rice"] },
  "Chole Bhature": { contains: ["wheat"], aliases: ["chhole bhature", "chole"] },
  "Dal Makhani": { is_a: ["curry"], contains: ["lentil", "butter"] },
  "Aloo Paratha": { is_a: ["breakfast"], contains: ["potato", "wheat"], aliases: ["paratha", "parantha"] },
  "Rogan Josh": { is_a: ["curry"], contains: ["mutton"] },
  "Butter Chicken": { is_a: ["curry"], contains: ["chicken", "butter"], aliases: ["murgh makhani"] },
  "Paneer Butter Masala": { is_a: ["curry"], contains: ["paneer", "butter"], aliases: ["paneer makhani"] },
  "Kadai Paneer": { is_a: ["curry"], contains: ["paneer"], aliases: ["kadhai paneer", "karahi paneer"] },
  "Veg Thali (Coastal)": { aliases: ["thali", "veg thali"] },
  "Fish Fry": { is_a: ["seafood"], contains: ["fish"], aliases: ["fried fish"] },
  "Crab Masala": { is_a: ["seafood", "curry"], contains: ["crab"] },
  "Prawn Curry": { is_a: ["seafood", "curry"], contains: ["prawn"], aliases: ["prawns curry", "shrimp curry"] },
};
