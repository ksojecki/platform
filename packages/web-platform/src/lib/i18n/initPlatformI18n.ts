import type { i18n as I18nInstance, Resource } from 'i18next';
import { initReactI18next } from 'react-i18next';

export interface InitPlatformI18nOptions {
  resources: Resource;
  defaultNS?: string;
  ns?: readonly string[];
  fallbackLng?: string;
  /** Startup language; defaults to English. */
  lng?: string;
}

/**
 * Initialize an i18next instance with the shared platform defaults for the
 * auth and account namespaces.
 *
 * Projects compose their own resources and call this once during startup.
 * Initialization is skipped when the instance is already initialized, so it is
 * safe to call from multiple entry points.
 */
export function initPlatformI18n(
  i18nInstance: I18nInstance,
  { resources, defaultNS, ns, fallbackLng = 'en', lng = 'en' }: InitPlatformI18nOptions,
): I18nInstance {
  if (i18nInstance.isInitialized) {
    return i18nInstance;
  }

  void i18nInstance.use(initReactI18next).init({
    resources,
    lng,
    fallbackLng,
    defaultNS,
    ns: ns === undefined ? undefined : [...ns],
    interpolation: { escapeValue: false },
  });

  return i18nInstance;
}
