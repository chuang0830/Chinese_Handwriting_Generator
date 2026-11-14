<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import available, { warnings } from "virtual:glyph-manifest";
import { phrases } from "../data/phrases";
import {
  describeGlyph,
  glyphStatistics,
  searchGlyphs,
} from "../utils/glyphInventory";
import GlyphCard from "./GlyphCard.vue";
const homeUrl = import.meta.env.BASE_URL;
const query = ref("");
const notice = ref("");
const copying = ref(false);
const rescanning = ref(false);
const entries = available.map(describeGlyph);
const filtered = computed(() => searchGlyphs(entries, query.value));
const stats = glyphStatistics(phrases, available);
const filteredMissing = computed(() =>
  searchGlyphs(stats.missing, query.value),
);
const manualFilename = ref("");
let rescanTimer: ReturnType<typeof setTimeout> | undefined;
onMounted(() => {
  document.title = "Glyph Manager · 開發者字庫管理";
  document.documentElement.lang = "zh-Hant";
});
onUnmounted(() => clearTimeout(rescanTimer));
async function copyFilename(unicode: string) {
  if (copying.value) return;
  notice.value = "";
  copying.value = true;
  manualFilename.value = "";
  try {
    await navigator.clipboard.writeText(unicode);
    notice.value = `已複製 ${unicode}（不含 .png）`;
  } catch {
    manualFilename.value = unicode;
    notice.value = "無法自動複製，請選取下方檔名手動複製。";
  } finally {
    copying.value = false;
  }
}
function rescan() {
  notice.value = "正在重新掃描字庫…";
  rescanning.value = true;
  if (import.meta.hot) {
    import.meta.hot.send("glyph-manager:rescan");
    rescanTimer = setTimeout(() => {
      rescanning.value = false;
      notice.value =
        "尚未收到掃描結果，請確認開發伺服器連線後重試或重新啟動 yarn dev。";
    }, 5000);
  } else window.location.reload();
}
</script>
<template>
  <main class="glyph-manager">
    <header class="manager-heading">
      <div>
        <p class="manager-eyebrow">DEVELOPMENT ONLY</p>
        <h1>手寫字庫管理</h1>
        <p>搜尋原創字圖，確認檔名與製作進度。</p>
      </div>
      <div class="manager-actions">
        <a :href="`${homeUrl}upload-analyze`">Upload &amp; Analyze ↗</a
        ><a :href="homeUrl">回到作品頁</a
        ><button :disabled="rescanning" @click="rescan">
          {{ rescanning ? "掃描中…" : "重新掃描" }}
        </button>
      </div>
    </header>
    <dl class="manager-stats">
      <div>
        <dt>字庫總字數</dt>
        <dd>{{ stats.total }}</dd>
      </div>
      <div>
        <dt>短句所需字數</dt>
        <dd>{{ stats.required }}</dd>
      </div>
      <div>
        <dt>已完成所需字</dt>
        <dd>{{ stats.completed }}</dd>
      </div>
      <div>
        <dt>尚缺字數</dt>
        <dd>{{ stats.missing.length }}</dd>
      </div>
    </dl>
    <p class="manager-help">
      把真實 PNG 放入
      <code>public/glyphs/</code
      >，新增或替換後會自動重載。統計依檔案存在與命名計算，不代表圖片內容已通過驗收。
    </p>
    <section
      v-if="warnings.length"
      class="manager-warnings"
      aria-labelledby="warning-heading"
    >
      <h2 id="warning-heading">已忽略的檔案／掃描警告</h2>
      <ul>
        <li v-for="warning in warnings" :key="warning">{{ warning }}</li>
      </ul>
    </section>
    <label class="search-label" for="glyph-search"
      >搜尋中文字、Unicode 或檔名</label
    ><input
      id="glyph-search"
      v-model="query"
      class="manager-search"
      type="search"
      placeholder="例如：愛、611B、U+611B、611B.png"
      autocomplete="off"
    />
    <p class="manager-notice" role="status" aria-live="polite">{{ notice }}</p>
    <div v-if="manualFilename" class="manual-copy">
      <label for="manual-filename">手動複製檔名（不含 .png）</label
      ><input
        id="manual-filename"
        :value="manualFilename"
        readonly
        @focus="($event.target as HTMLInputElement).select()"
      />
    </div>
    <section aria-labelledby="library-heading">
      <h2 id="library-heading">
        已有字圖 <span>（{{ filtered.length }}）</span>
      </h2>
      <div v-if="filtered.length" class="glyph-grid">
        <GlyphCard
          v-for="entry in filtered"
          :key="entry.filename"
          :entry="entry"
          ><button
            :disabled="copying"
            :aria-label="`複製 ${entry.character} 的檔名 ${entry.unicode}`"
            @click="copyFilename(entry.unicode)"
          >
            複製檔名
          </button></GlyphCard
        >
      </div>
      <p v-else class="manager-empty">
        {{
          entries.length
            ? "找不到符合的字圖。"
            : "尚未加入任何字圖，請將 PNG 放入 public/glyphs/。"
        }}
      </p>
    </section>
    <section class="missing-section" aria-labelledby="missing-heading">
      <h2 id="missing-heading">
        待製作字圖 <span>（{{ filteredMissing.length }}）</span>
      </h2>
      <p v-if="!stats.missing.length" class="manager-empty">
        精選短句的字圖已全部備齊。
      </p>
      <p v-else-if="!filteredMissing.length" class="manager-empty">
        找不到符合的缺字。
      </p>
      <div v-else class="missing-table-wrap">
        <table>
          <thead>
            <tr>
              <th scope="col">中文字</th>
              <th scope="col">需要建立的檔名</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="entry in filteredMissing" :key="entry.filename">
              <td lang="zh-Hant">{{ entry.character }}</td>
              <td>
                <code>{{ entry.filename }}</code>
              </td>
              <td>
                <button
                  :disabled="copying"
                  :aria-label="`複製 ${entry.character} 的檔名 ${entry.unicode}`"
                  @click="copyFilename(entry.unicode)"
                >
                  複製檔名
                </button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </main>
</template>
<style scoped>
.glyph-manager {
  max-width: 1240px;
  padding: 42px 24px;
}
.manager-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 24px;
  margin-bottom: 30px;
}
.manager-eyebrow {
  color: var(--accent);
  font-size: 11px;
  letter-spacing: 2px;
  margin-bottom: 12px;
}
h1 {
  font-size: 34px;
  letter-spacing: 0;
  margin-bottom: 14px;
  font-family: inherit;
}
.manager-heading p,
.manager-help {
  font-size: 13px;
  line-height: 1.8;
}
.manager-actions {
  display: flex;
  align-items: center;
  gap: 18px;
  flex-shrink: 0;
  font-size: 13px;
}
.manager-actions a {
  text-decoration: underline;
}
button {
  padding: 10px 16px;
  border: 1px solid #b8c4ad;
  border-radius: 5px;
  background: #edf0e6;
  min-height: 44px;
}
button:hover {
  background: #dce4d3;
}
button:disabled {
  opacity: 0.6;
}
.manager-stats {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  margin: 0 0 20px;
}
.manager-stats div {
  padding: 22px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fffefb;
}
dt {
  font-size: 12px;
}
dd {
  margin: 12px 0 0;
  font-size: 32px;
  font-variant-numeric: tabular-nums;
}
.manager-help {
  margin-bottom: 24px;
}
.manager-warnings {
  padding: 20px;
  border: 1px solid #b78e67;
  background: #fff8eb;
  border-radius: 6px;
  margin-bottom: 24px;
  overflow-wrap: anywhere;
}
.manager-warnings ul {
  padding-left: 20px;
  margin-bottom: 0;
  font-size: 13px;
  line-height: 1.8;
}
.search-label {
  display: block;
  font-size: 14px;
  margin-bottom: 10px;
}
.manager-search,
.manual-copy input {
  width: 100%;
  padding: 13px 16px;
  border: 1px solid #a7b39b;
  background: #fffefb;
  color: var(--green);
  border-radius: 6px;
}
.manager-notice {
  min-height: 36px;
  padding: 10px 0;
  font-size: 13px;
}
.manual-copy {
  margin-bottom: 20px;
}
.manual-copy label {
  display: block;
  margin-bottom: 8px;
}
h2 {
  font-size: 18px;
  margin-bottom: 18px;
}
h2 span {
  font-weight: 400;
  font-size: 14px;
}
.glyph-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
  gap: 16px;
}
.manager-empty {
  padding: 30px 0;
  font-size: 14px;
}
.missing-section {
  margin-top: 40px;
}
.missing-table-wrap {
  overflow-x: auto;
  border: 1px solid var(--line);
  border-radius: 8px;
}
table {
  border-collapse: collapse;
  width: 100%;
  text-align: left;
  background: #fffefb;
}
th,
td {
  padding: 12px 18px;
  border-bottom: 1px solid var(--line);
  font-size: 13px;
}
th {
  background: #e8ede1;
}
tbody tr:last-child td {
  border-bottom: 0;
}
td:first-child {
  font-size: 24px;
}
@media (max-width: 680px) {
  .manager-heading {
    align-items: flex-start;
    flex-direction: column;
  }
  .manager-stats {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .manager-stats div {
    padding: 16px;
  }
  th,
  td {
    padding: 10px;
  }
  .manager-search {
    font-size: 16px;
  }
}
</style>
