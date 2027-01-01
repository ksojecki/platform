import type { NormalizedOptions } from './shared.ts';

export function createWebIndexHtml(options: NormalizedOptions): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${options.displayName}</title>
    <base href="/" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
  </head>
  <body>
    <div id="root"><!--ssr-outlet--></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`;
}

export function createStylesCss(options?: Pick<NormalizedOptions, 'standalone'>): string {
  const webPlatformSource = options?.standalone
    ? "@source '../node_modules/@ksojecki/platform-web-platform/dist';"
    : "@source '../../../../libs/web-platform/src/**/*.{ts,tsx}';";

  return `@import 'tailwindcss';

@plugin "daisyui" {
  themes: false;
}

@import '@ksojecki/purpose-ui/theme.css';
@import '@ksojecki/purpose-ui/themes/generic.css';

@source '../node_modules/@ksojecki/purpose-ui/dist';
${webPlatformSource}
`;
}
