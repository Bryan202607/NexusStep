import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import fr from "./fr.json";
import en from "./en.json";

export const RTL_LANGS = ["ar", "he", "fa"];
export const applyDirection = (lng: string) => {
  document.documentElement.lang = lng;
  document.documentElement.dir = RTL_LANGS.includes(lng.split("-")[0]) ? "rtl" : "ltr";
};

// Langues livrées : fr, en. Ajouter es, de, pt, ar = ajouter un fichier JSON et l'enregistrer ici (clés identiques).
void i18n.use(initReactI18next).init({ resources: { fr: { translation: fr }, en: { translation: en } }, lng: "fr", fallbackLng: "en",
  interpolation: { escapeValue: false } });
i18n.on("languageChanged", applyDirection);
export default i18n;
