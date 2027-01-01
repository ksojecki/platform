/** Route keys every project defines. */
export type FrontendProjectBaseRouteKey = 'account' | 'home' | 'login' | 'register';

export interface FrontendProjectAuthConfig {
  oauthAuthenticatedFallbackTo: string;
  oauthGuestFallbackTo: string;
  postLoginRedirectTo: string;
  postRegistrationRedirectTo: string;
}

export interface FrontendProjectRegistrationConfig {
  disabledRedirectTo: string;
  enabled: boolean;
}

/** A web app's routes and auth redirects. `RouteKey` names the routes the app adds. */
export interface FrontendProjectConfig<RouteKey extends string = never> {
  auth: FrontendProjectAuthConfig;
  registration: FrontendProjectRegistrationConfig;
  routes: Record<FrontendProjectBaseRouteKey | RouteKey, string>;
}
