// Warna aksen halaman menu per restoran (kategori aktif, badge "Terlaris").
// Kuncinya ID restoran di URL: /menu/<id>. Pilih warna yang cukup gelap supaya
// teks putih di atasnya tetap terbaca.
const BRAND_COLORS = {
  "demo-cafe": "#8B0A14", // BangBoy Taichan Goreng — marun dari logo
  keekitchen_melissa: "#C23411", // Kee Kitchen — merah bata
};

// Restoran yang belum didaftarkan mendapat abu-abu netral, bukan warna
// restoran lain.
const DEFAULT_BRAND_COLOR = "#374151";

export const getBrandColor = (cafeId) =>
  Object.hasOwn(BRAND_COLORS, cafeId) ? BRAND_COLORS[cafeId] : DEFAULT_BRAND_COLOR;
