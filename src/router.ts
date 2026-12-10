import { createRouter, createWebHashHistory } from "vue-router";
import HomeView from "./views/HomeView.vue";
export const router = createRouter({
  history: createWebHashHistory(import.meta.env.BASE_URL),
  routes: [
    { path: "/", component: HomeView, meta: { title: "Trang chủ" } },
    {
      path: "/wardrobe",
      component: () => import("./views/WardrobeView.vue"),
      meta: { title: "Tủ đồ" },
    },
    {
      path: "/style",
      component: () => import("./views/StyleView.vue"),
      meta: { title: "Phối đồ" },
    },
    {
      path: "/favorites",
      component: () => import("./views/FavoritesView.vue"),
      meta: { title: "Yêu thích" },
    },
    {
      path: "/settings",
      component: () => import("./views/SettingsView.vue"),
      meta: { title: "Cài đặt" },
    },
    { path: "/:pathMatch(.*)*", redirect: "/" },
  ],
  scrollBehavior: () => ({ top: 0 }),
});
