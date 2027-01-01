import { useTranslation } from 'react-i18next';
import { Select } from '@ksojecki/purpose-ui/forms';
import { updateLanguagePreference } from './settingsApi';

export function LanguageSelector() {
  const { i18n, t } = useTranslation('layout');
  const locale = i18n.resolvedLanguage === 'pl' ? 'pl' : 'en';

  return (
    <div className="max-w-xs">
      <Select
        label={t('languageLabel')}
        onChange={(event) => {
          const nextLanguage = event.target.value === 'pl' ? 'pl' : 'en';
          void i18n.changeLanguage(nextLanguage);
          void updateLanguagePreference(nextLanguage).catch(() => {
            // Keep local selection even if persistence fails.
          });
        }}
        value={locale}
      >
        <option value="en">{t('languageEnglish')}</option>
        <option value="pl">{t('languagePolish')}</option>
      </Select>
    </div>
  );
}
