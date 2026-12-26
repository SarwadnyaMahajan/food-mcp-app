/** What people can pick about themselves, on the first questions and on the profile page. */
export const DIETS = [["veg", "Veg"], ["jain", "Jain"], ["eggetarian", "Eggetarian"], ["nonveg", "Non-veg"]] as const;
export const ALLERGENS = [["dairy", "Dairy"], ["gluten", "Gluten"], ["soy", "Soy"], ["peanut", "Peanut"], ["tree_nut", "Tree nuts"], ["egg", "Egg"], ["shellfish", "Shellfish"], ["fish", "Fish"]] as const;
export const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];

export const dietLabel = (diet: string) => DIETS.find(([id]) => id === diet)?.[1] ?? diet;
export const allergenLabel = (a: string) => ALLERGENS.find(([id]) => id === a)?.[1] ?? a.replaceAll("_", " ");
