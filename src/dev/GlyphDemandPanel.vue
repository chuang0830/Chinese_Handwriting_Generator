<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from "vue";
import type { DemandList } from "../../shared/glyphDemand";
import { adminJson } from "../services/adminSession";
const props = defineProps<{ revision: number; active: boolean }>();
const emit = defineEmits<{ copy: [filename: string] }>();
const result = ref<DemandList | null>(null),
  error = ref(""),
  loading = ref(false);
const query = ref(""),
  status = ref("missing"),
  sort = ref("count"),
  page = ref(1),
  pageSize = ref(30);
let controller: AbortController | undefined,
  generation = 0,
  timer: ReturnType<typeof setTimeout>;
async function load() {
  if (!props.active) return;
  const id = ++generation;
  controller?.abort();
  controller = new AbortController();
  loading.value = true;
  error.value = "";
  try {
    const params = new URLSearchParams({
      q: query.value,
      status: status.value,
      sort: sort.value,
      page: String(page.value),
      pageSize: String(pageSize.value),
    });
    const value = await adminJson<DemandList>(
      `api/glyphs?view=demand&${params}`,
      { signal: controller.signal },
    );
    if (id !== generation) return;
    result.value = value;
    if (page.value > Math.max(1, value.totalPages))
      page.value = Math.max(1, value.totalPages);
  } catch (e) {
    if (id === generation) {
      result.value = null;
      error.value = e instanceof Error ? e.message : "需求統計讀取失敗。";
    }
  } finally {
    if (id === generation) loading.value = false;
  }
}
watch([query, status, sort, pageSize], () => {
  generation++;
  controller?.abort();
  page.value = 1;
  clearTimeout(timer);
  timer = setTimeout(() => void load(), 250);
});
watch(page, () => {
  clearTimeout(timer);
  timer = setTimeout(() => void load(), 0);
});
watch(
  () => props.revision,
  () => void load(),
);
watch(
  () => props.active,
  (active) => {
    generation++;
    controller?.abort();
    clearTimeout(timer);
    loading.value = false;
    if (active) void load();
  },
);
onMounted(() => void load());
onUnmounted(() => {
  generation++;
  controller?.abort();
  clearTimeout(timer);
});
</script>
<template>
  <section
    class="demand-panel"
    aria-labelledby="demand-heading"
    :aria-busy="loading"
  >
    <h2 id="demand-heading">使用者字圖需求</h2>
    <p>
      每次文字預覽，同一字只計一次。包含精選短句與已套用翻譯；調整樣式不計次。這是字圖需求次數，不是不重複人數。
    </p>
    <p v-if="result">
      已記錄 {{ result.totalTracked }} 字 · 尚缺 {{ result.missing }} 字 ·
      已備齊 {{ result.completed }} 字
    </p>
    <div class="filters">
      <label
        >搜尋字或 Unicode<input
          v-model="query"
          type="search"
          placeholder="愛、611B、611B.png"
      /></label>
      <label
        >字圖狀態<select v-model="status">
          <option value="missing">待補字</option>
          <option value="completed">已有字圖</option>
          <option value="all">全部需求</option>
        </select></label
      >
      <label
        >排序<select v-model="sort">
          <option value="count">需求次數最多</option>
          <option value="recent">最近使用</option>
        </select></label
      >
      <label
        >每頁<select v-model.number="pageSize">
          <option :value="30">30</option>
          <option :value="40">40</option>
          <option :value="50">50</option>
        </select></label
      >
      <button :disabled="loading" @click="load">更新需求</button>
    </div>
    <p v-if="error" class="error" role="alert">
      {{ error }} <button @click="load">重試</button>
    </p>
    <p v-if="loading" role="status">正在載入需求…</p>
    <template v-if="result">
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>中文字</th>
              <th>檔名</th>
              <th>需求次數</th>
              <th>曾缺字次數</th>
              <th>最近使用</th>
              <th>目前狀態</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="item in result.items" :key="item.unicode">
              <td lang="zh-Hant">{{ item.character }}</td>
              <td>
                <code>{{ item.filename }}</code>
              </td>
              <td>{{ item.count }}</td>
              <td>{{ item.missingCount }}</td>
              <td>{{ new Date(item.lastSeen).toLocaleString("zh-TW") }}</td>
              <td>{{ item.available ? "已備齊" : "待補字" }}</td>
              <td>
                <button @click="emit('copy', item.filename)">複製檔名</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="!result.items.length">尚無符合條件的字圖需求。</p>
      <div class="filters">
        <span
          >共 {{ result.total }} 字 · 第 {{ result.totalPages ? page : 0 }} /
          {{ result.totalPages }} 頁</span
        ><button :disabled="page <= 1 || loading" @click="page--">上一頁</button
        ><button
          :disabled="page >= result.totalPages || loading"
          @click="page++"
        >
          下一頁
        </button>
      </div>
    </template>
  </section>
</template>
<style scoped>
.demand-panel {
  padding: 24px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #fffefb;
}
h2 {
  font-size: 20px;
  margin-bottom: 16px;
}
p {
  font-size: 13px;
  line-height: 1.8;
  margin: 12px 0;
}
.filters {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: end;
  margin: 18px 0;
  font-size: 13px;
}
label {
  display: grid;
  gap: 8px;
}
input,
select,
button {
  font: inherit;
  min-height: 44px;
  border: 1px solid #b8c4ad;
  border-radius: 5px;
  padding: 8px;
  background: white;
  color: var(--green);
}
button {
  background: #edf0e6;
}
button:disabled {
  opacity: 0.5;
}
.error {
  color: #9a332b;
}
.table-wrap {
  overflow-x: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
  text-align: left;
}
th,
td {
  padding: 12px;
  border-bottom: 1px solid var(--line);
  font-size: 13px;
  white-space: nowrap;
}
td:first-child {
  font-size: 24px;
}
@media (max-width: 680px) {
  .demand-panel {
    padding: 16px;
  }
  input {
    font-size: 16px;
  }
}
</style>
