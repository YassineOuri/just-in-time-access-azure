import { createApp } from "vue";
import App from "./App.vue";
import "./style.css";
import { msal } from "./auth/msal";

await msal.initialize();

createApp(App).mount("#app");
