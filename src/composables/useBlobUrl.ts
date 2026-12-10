import { ref, watch, onBeforeUnmount, type Ref } from "vue";
export function useBlobUrl(blob: Ref<Blob | undefined>) {
  const url = ref("");
  function release() {
    if (url.value) URL.revokeObjectURL(url.value);
  }
  watch(
    blob,
    (value) => {
      release();
      url.value = value ? URL.createObjectURL(value) : "";
    },
    { immediate: true },
  );
  onBeforeUnmount(release);
  return url;
}
