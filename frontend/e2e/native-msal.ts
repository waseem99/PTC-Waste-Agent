// Test-only Vite alias. Never included in the production Vite build.
// Only replaces the external identity provider with a short-lived local test JWT;
// all application requests and backend token/scope validation remain real.
declare global { interface Window { __nativeFixtureToken?: string; } }
export class InteractionRequiredAuthError extends Error {}
export class PublicClientApplication {
  constructor(_config: unknown) {}
  async initialize() {}
  async loginPopup(_request:unknown){
    if(!window.__nativeFixtureToken) throw new Error("Local fixture identity missing");
    return {account:{homeAccountId:"invented-local-fixture"}};
  }
  async acquireTokenSilent(_request:unknown){
    if(!window.__nativeFixtureToken) throw new InteractionRequiredAuthError();
    return {accessToken:window.__nativeFixtureToken};
  }
  async logoutPopup(_request:unknown){}
}
