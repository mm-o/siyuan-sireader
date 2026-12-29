export type I18nDict = Record<string, string>

let dict: I18nDict = {}

export const setI18n = (i18n?: I18nDict | null) => { dict = i18n || {} }

export const t = (key: string, fallback = '', params?: Record<string, string | number>, custom?: I18nDict) => {
  const raw = (custom || dict)[key] || fallback || key
  return params ? raw.replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? `{${k}}`)) : raw
}
