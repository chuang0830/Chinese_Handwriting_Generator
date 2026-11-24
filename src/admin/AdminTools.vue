<script setup lang="ts">
import { defineAsyncComponent, onMounted, onUnmounted, ref, watch } from "vue";
import {
  adminSession,
  checkAdminSession,
  loginAdmin,
  logoutAdmin,
} from "../services/adminSession";
const home = import.meta.env.BASE_URL;
const props = defineProps<{ tool: "glyphs" | "upload-analyze" }>();
const GlyphManager = defineAsyncComponent(
  () => import("../dev/GlyphManager.vue"),
);
const UploadAnalyze = defineAsyncComponent(
  () => import("../dev/UploadAnalyze.vue"),
);
const checked = ref(false),
  busy = ref(false),
  password = ref(""),
  error = ref("");
let timer: ReturnType<typeof setTimeout> | undefined,
  disposed = false;
watch(
  adminSession,
  (value) => {
    clearTimeout(timer);
    if (value) {
      timer = setTimeout(
        () => {
          adminSession.value = null;
          error.value = "登入已過期，請重新登入。";
        },
        Math.max(0, value.expiresAt - Date.now()),
      );
    }
  },
  { immediate: true },
);
async function check() {
  try {
    await checkAdminSession();
  } catch (e) {
    if (!disposed)
      error.value = e instanceof Error ? e.message : "無法檢查登入狀態。";
  } finally {
    if (!disposed) checked.value = true;
  }
}
async function login() {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  const value = password.value;
  password.value = "";
  try {
    await loginAdmin(value);
  } catch (e) {
    error.value = e instanceof Error ? e.message : "登入失敗，請重試。";
  } finally {
    busy.value = false;
  }
}
async function logout() {
  busy.value = true;
  error.value = "";
  try {
    await logoutAdmin();
  } catch (e) {
    error.value = e instanceof Error ? e.message : "登出失敗，請重試。";
  } finally {
    busy.value = false;
  }
}
onMounted(() => {
  document.documentElement.lang = "zh-Hant";
  void check();
  window.addEventListener("focus", check);
});
onUnmounted(() => {
  disposed = true;
  clearTimeout(timer);
  window.removeEventListener("focus", check);
});
</script>
<template>
  <template v-if="checked && adminSession">
    <div class="admin-session-bar">
      <span>管理員已登入</span><a :href="home">回到作品頁</a
      ><button :disabled="busy" @click="logout">
        {{ busy ? "處理中…" : "登出" }}
      </button>
    </div>
    <p v-if="error" class="admin-error" role="alert">{{ error }}</p>
    <component :is="props.tool === 'glyphs' ? GlyphManager : UploadAnalyze" />
  </template>
  <main v-else class="admin-login">
    <a :href="home">← 回到作品頁</a>
    <p class="eyebrow">INK &amp; MEANING · ADMIN TOOLS</p>
    <h1>管理員登入</h1>
    <p>字庫管理與 PSD 分析共用此登入。</p>
    <p v-if="!checked" role="status">正在確認登入狀態…</p>
    <form v-else @submit.prevent="login">
      <label for="admin-password">管理員密碼</label
      ><input
        id="admin-password"
        v-model="password"
        type="password"
        autocomplete="current-password"
        required
        maxlength="128"
        :disabled="busy"
      /><button :disabled="busy || !password">
        {{ busy ? "登入中…" : "登入並開啟工具" }}
      </button>
    </form>
    <p v-if="error" class="admin-error" role="alert">{{ error }}</p>
  </main>
</template>
<style scoped>
.admin-login {
  max-width: 460px;
  margin: 70px auto;
  padding: 32px;
  background: #fffefb;
  border: 1px solid var(--line);
  border-radius: 10px;
}
.admin-login .eyebrow {
  margin-top: 32px;
  font-size: 11px;
}
.admin-login h1 {
  font-size: 30px;
  margin: 16px 0;
}
.admin-login p {
  font-size: 13px;
  line-height: 1.8;
}
.admin-login form {
  display: grid;
  gap: 12px;
  margin-top: 24px;
}
.admin-login input {
  min-width: 0;
  min-height: 46px;
  border: 1px solid #b8c4ad;
  border-radius: 5px;
  padding: 10px;
  font: inherit;
}
.admin-login button,
.admin-session-bar button {
  min-height: 44px;
  padding: 10px 16px;
  background: #304c3d;
  color: white;
  border: 0;
  border-radius: 5px;
  cursor: pointer;
}
.admin-login button:disabled {
  opacity: 0.5;
}
.admin-session-bar {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 18px;
  padding: 16px 24px;
  border-bottom: 1px solid var(--line);
  font-size: 13px;
}
.admin-error {
  color: #9c342b;
  overflow-wrap: anywhere;
}
.admin-session-bar + p {
  padding: 0 24px;
}
@media (max-width: 600px) {
  .admin-login {
    margin: 30px 16px;
  }
  .admin-session-bar {
    flex-wrap: wrap;
    gap: 12px;
  }
}
</style>
