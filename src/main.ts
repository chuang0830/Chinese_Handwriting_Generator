import { createApp } from "vue";
import App from "./App.vue";
import "./style.css";
const path = window.location.pathname.replace(/\/$/, "");
const base = import.meta.env.BASE_URL;
const tool =
  path === `${base}glyphs`
    ? "glyphs"
    : path === `${base}upload-analyze`
      ? "upload-analyze"
      : null;
if (tool) {
  void import("./admin/AdminTools.vue").then(({ default: AdminTools }) =>
    createApp(AdminTools, { tool }).mount("#app"),
  );
} else createApp(App).mount("#app");
