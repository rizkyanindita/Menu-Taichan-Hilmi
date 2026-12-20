// Kategori khusus menu baru ("New Menu"). Di halaman pelanggan selalu tampil
// paling atas, di mana pun posisinya di database; di dashboard isinya otomatis
// mendapat label "Baru".
const NEW_CATEGORY = /^(new menu|menu baru|new|baru)$/i;

export const isNewCategory = (category) => NEW_CATEGORY.test(String(category ?? "").trim());
