import { defineStore } from "pinia";
import { ref } from "vue";
import type { Clothing } from "../types";
export const useUi = defineStore("ui", () => {
  const editorOpen = ref(false),
    editingItem = ref<Clothing | null>(null);
  function openEditor(item?: Clothing) {
    editingItem.value = item ?? null;
    editorOpen.value = true;
  }
  return { editorOpen, editingItem, openEditor };
});
