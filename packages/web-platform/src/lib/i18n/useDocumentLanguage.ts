import { useEffect } from 'react';
import { useAppLocale } from './useAppLocale';

export function useDocumentLanguage() {
  const locale = useAppLocale();

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
}
