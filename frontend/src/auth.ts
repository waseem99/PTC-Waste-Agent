import type {PublicClientApplication} from "@azure/msal-browser";
type Config={mode:"demo"|"verified";tenant?:string;client_id?:string;scope?:string};
let config:Config|null=null;
let client:PublicClientApplication|null=null;
let account:Awaited<ReturnType<PublicClientApplication["loginPopup"]>>["account"]|null=null;
export const verified=()=>config?.mode==="verified";
export async function initialize(){
 const response=await fetch("/api/v1/auth/config",{cache:"no-store"});
 if(!response.ok)throw new Error("Authentication configuration unavailable");
 config=await response.json() as Config;
 if(config.mode==="demo")return true;
 if(config.mode!=="verified"||!config.tenant||!config.client_id||!config.scope)throw new Error("Verified workspace is not configured");
 const {PublicClientApplication}=await import("@azure/msal-browser");
 client=new PublicClientApplication({auth:{clientId:config.client_id,authority:"https://login.microsoftonline.com/"+config.tenant,redirectUri:window.location.origin+"/"},cache:{cacheLocation:"memoryStorage"}});
 await client.initialize();
 // No account selected automatically; never guess which identity to use.
 return false;
}
export async function signIn(){
 if(!client||!config?.scope)throw new Error("Authentication not configured");
 const response=await client.loginPopup({scopes:[config.scope],prompt:"select_account"});
 account=response.account;
 if(!account)throw new Error("Sign-in did not return an account");
}
export async function signOut(){
 const selected=account;
 account=null;
 try{if(client&&selected)await client.logoutPopup({account:selected,postLogoutRedirectUri:window.location.origin+"/"});}
 finally{window.location.reload();}
}
async function token(){
 if(!client||!account||!config?.scope)throw new Error("Sign in required");
 try{return (await client.acquireTokenSilent({account,scopes:[config.scope]})).accessToken;}
 catch(e){if(e instanceof (await import("@azure/msal-browser")).InteractionRequiredAuthError)throw new Error("Session expired. Sign out and sign in again.");throw new Error("Authentication unavailable");}
}
export async function request<T>(path:string,body?:unknown):Promise<T>{
 if(!config)throw new Error("Authentication configuration unavailable");
 const headers:Record<string,string>={};
 let target=path, payload=body;
 if(verified()){
   headers.Authorization="Bearer "+await token();
   // Only server verified endpoints; strip demo personas from requests.
   const [pathname,query]=path.split("?",2);
   const params=new URLSearchParams(query??"");params.delete("role");
   target="/verified"+pathname.replace(/^\/demo(?=\/)/,"")+(params.size?"?"+params.toString():"");
   if(body&&typeof body==="object"){
     const data={...body as Record<string,unknown>};delete data.role;
     if("owner" in data){data.owner_oid=data.owner;delete data.owner;}
     payload=data;
   }
 }else if(body!==undefined){headers["X-Demo-Command"]="synthetic-only";}
 if(body!==undefined)headers["Content-Type"]="application/json";
 const result=await fetch("/api/v1"+target,{headers,cache:"no-store",...(body===undefined?{}:{method:"POST",body:JSON.stringify(payload)})});
 if(!result.ok){const err=await result.json().catch(()=>null);throw new Error(err?.detail?.code?.replaceAll("_"," ")??"Request failed ("+result.status+")");}
 return result.json() as Promise<T>;
}
