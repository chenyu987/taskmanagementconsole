import { en, zh } from "@blocknote/core/locales";
import { i18n } from "@/lib/i18n";

/** BlockNote 自带的菜单文字跟着界面语言走；占位提示换成我们自己的说法 */
export function noteDictionary(placeholder: string) {
  const base = i18n.locale === "en" ? en : zh;
  return { ...base, placeholders: { ...base.placeholders, default: placeholder, emptyDocument: placeholder } };
}
