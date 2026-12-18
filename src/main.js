import { createApp } from "vue";
import App from "./App.vue";
import { msal } from "./auth/msal";

await msal.initialize();

createApp(App).mount("#app");
