import { Configuration, PopupRequest } from "@azure/msal-browser";

// Config object to be passed to Msal on creation
export const msalConfig: Configuration = {
  auth: {
    clientId: process.env.REACT_APP_AZURE_CLIENT_ID || "80db64bb-0f72-4a16-986f-11fe75ad82e9",
    authority: `https://login.microsoftonline.com/${process.env.REACT_APP_AZURE_TENANT_ID || "adc08ef2-3443-4daa-af55-1788ec4fd711"}`,
    redirectUri: process.env.NODE_ENV === 'development'
      ? "http://localhost:3000/app"
      : process.env.REACT_APP_REDIRECT_URI || "https://your-production-domain.com/app",
    navigateToLoginRequestUrl: false,
  },
  cache: {
    storeAuthStateInCookie: true, // Set this to "true" for better IE11/Edge compatibility
  },
  system: {
  }
};

// Add here scopes for id token to be used at MS Identity Platform endpoints.
export const loginRequest: PopupRequest = {
  scopes: ["User.Read"]
};

// Add here the endpoints for MS Graph API services you would like to use.
export const graphConfig = {
  graphMeEndpoint: "https://graph.microsoft.com/v1.0/me"
};
