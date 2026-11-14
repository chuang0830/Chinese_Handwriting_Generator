import { createApp } from "vue";
import App from "./App.vue";
import "./style.css";

// Vite replaces DEV with false in production, removing this import and its chunk.
if (
  import.meta.env.DEV &&
  window.location.pathname.replace(/\/$/, "") ===
    `${import.meta.env.BASE_URL}upload-analyze`
) {
  void import("./dev/UploadAnalyze.vue").then(({ default: UploadAnalyze }) =>
    createApp(UploadAnalyze).mount("#app"),
  );
} else if (
  import.meta.env.DEV &&
  window.location.pathname.replace(/\/$/, "") ===
    `${import.meta.env.BASE_URL}glyphs`
) {
  void import("./dev/GlyphManager.vue").then(({ default: GlyphManager }) => {
    createApp(GlyphManager).mount("#app");
  });
} else {
  createApp(App).mount("#app");
}
