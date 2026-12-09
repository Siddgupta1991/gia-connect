/**
 * English and Hindi. Texts are written in English in the code and looked up in the Hindi list,
 * so a missing Hindi text simply shows in English. `{name}` marks a value filled in at run time.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { HI } from './hi';

export type Lang = 'en' | 'hi';
const KEY = 'gia.lang';

let current: Lang = 'en';

export function currentLang(): Lang {
  return current;
}

/** Translates a UI text into the chosen language. */
export function t(text: string, vars?: Record<string, string | number>): string {
  let out = current === 'hi' ? (HI[text] ?? text) : text;
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v));
  return out;
}

/** For optional texts passed to components. */
export const tOpt = (text: string | undefined | null) => (text ? t(text) : text);

interface LangValue {
  lang: Lang;
  setLang: (l: Lang) => void;
  ready: boolean;
}

const LangContext = createContext<LangValue>({ lang: 'en', setLang: () => {}, ready: true });

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>('en');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((v) => {
        if (v === 'hi' || v === 'en') {
          current = v;
          setLangState(v);
        }
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  const setLang = useCallback((l: Lang) => {
    current = l;
    setLangState(l);
    AsyncStorage.setItem(KEY, l).catch(() => {});
  }, []);

  const value = useMemo(() => ({ lang, setLang, ready }), [lang, setLang, ready]);
  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useLang(): LangValue {
  return useContext(LangContext);
}
