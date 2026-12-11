<script setup lang="ts">
import { ref, onMounted } from "vue";
import { db, friendlyError } from "../services/database";
import { styles } from "../types";
import { useWardrobe } from "../stores/wardrobe";
const store = useWardrobe(),
  favoriteStyles = ref<string[]>([]),
  colors = ref("");
onMounted(async () => {
  try {
    const values = await db.settings.bulkGet([
      "preferredStyles",
      "preferredColors",
    ]);
    favoriteStyles.value = JSON.parse(String(values[0]?.value ?? "[]"));
    colors.value = String(values[1]?.value ?? "");
  } catch {
    store.notify("Chưa đọc được sở thích.", true);
  }
});
async function save() {
  try {
    await db.transaction("rw", db.settings, async () => {
      await db.settings.put({
        key: "preferredStyles",
        value: JSON.stringify(favoriteStyles.value),
      });
      await db.settings.put({
        key: "preferredColors",
        value: colors.value.slice(0, 200),
      });
    });
    store.notify(
      "Đã lưu sở thích. AI sẽ dùng làm context, không huấn luyện model.",
    );
  } catch (e) {
    store.notify(friendlyError(e), true);
  }
}
</script>
<template>
  <section class="settings-card">
    <h2>Sở thích phong cách</h2>
    <p>
      AI dùng sở thích, phản hồi, outfit đã lưu và lịch sử mặc làm context cho
      lần phối tiếp theo.
    </p>
    <div class="chips">
      <button
        v-for="style in styles"
        :key="style"
        class="chip"
        :class="{ active: favoriteStyles.includes(style) }"
        :aria-pressed="favoriteStyles.includes(style)"
        @click="
          favoriteStyles = favoriteStyles.includes(style)
            ? favoriteStyles.filter((s) => s !== style)
            : [...favoriteStyles, style]
        "
      >
        {{ style }}
      </button>
    </div>
    <label
      >Màu sắc yêu thích<input
        v-model="colors"
        maxlength="200"
        placeholder="Be, trắng, xanh olive…" /></label
    ><button class="button secondary" @click="save">Lưu sở thích</button>
  </section>
</template>
