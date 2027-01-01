import { useContext, useEffect } from 'react';
import { getI18n, I18nContext } from 'react-i18next';
import { useAuth } from '../auth/AuthProvider';

export function LanguageSynchronizer() {
  const { status, user } = useAuth();
  const i18n = useContext(I18nContext)?.i18n ?? getI18n();
  const language = status === 'authenticated' ? (user?.preferredLanguage ?? 'en') : 'en';

  useEffect(() => {
    if (i18n.language !== language) {
      void i18n.changeLanguage(language);
    }
  }, [i18n, language]);

  useEffect(() => {
    const syncDocumentLanguage = (nextLanguage: string) => {
      document.documentElement.lang = i18n.resolvedLanguage ?? nextLanguage;
    };

    syncDocumentLanguage(i18n.resolvedLanguage ?? i18n.language ?? 'en');
    i18n.on('languageChanged', syncDocumentLanguage);
    return () => i18n.off('languageChanged', syncDocumentLanguage);
  }, [i18n]);

  return null;
}
