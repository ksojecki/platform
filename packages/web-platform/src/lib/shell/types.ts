import type { FooterAction, FooterLink, FooterSection } from '@ksojecki/purpose-ui/layout';

export type PlatformNavigationVisibility = 'always' | 'authenticated' | 'guest';

export interface PlatformNavigationItem {
  /** Items with the same `group` are listed together in a megamenu; ungrouped items stay in the top bar. */
  group?: string;
  label: string;
  to: string;
  visibility?: PlatformNavigationVisibility;
}

export type PlatformFooterLink = FooterLink;

export type PlatformFooterAction = FooterAction;

export type PlatformFooterSection = FooterSection;
