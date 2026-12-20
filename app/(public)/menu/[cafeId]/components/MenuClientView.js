"use client";

import { useState, useEffect, useMemo, useRef, useDeferredValue } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { db } from "@/lib/firebase";
import { doc, onSnapshot } from "firebase/firestore";
import { searchMenuItems, tokenize } from "@/lib/menuSearch";
import NextImage from "next/image";
import MenuItem, { isTopSeller } from "./MenuItem";
import { driveImageUrl } from "@/lib/driveImage";
import PromoBanner from "./PromoBanner";
import CategoryTabs from "./CategoryTabs";
import ThemeToggle from "@/components/ThemeToggle";
import { useBackClose } from "@/lib/useBackClose";

/* Jumlah kategori yang langsung ditampilkan. Sisanya disembunyikan di balik
   "+N lainnya" supaya makanan pertama sudah terlihat di layar pertama HP. */
const VISIBLE_CATEGORIES = 4;

// Slot yang terlihat itu terbatas, jadi isinya diprioritaskan: paket hemat dan
// minuman selalu dapat slot, sedangkan kategori pelengkap ("Tambahan", topping,
// extra) didorong ke overflow — orang jarang membuka menu untuk mencari itu duluan.
const PINNED_CATEGORIES = [/paket|hemat/, /minum|drink|beverage|kopi|coffee/];
const DEMOTED_CATEGORY = /tambah|extra|topping|add\s?on|pelengkap/;

// Kategori menu baru selalu tampil paling atas, di mana pun posisinya di database.
const NEW_CATEGORY = /^(new menu|menu baru|new|baru)$/i;
const isNewCategory = (category) => NEW_CATEGORY.test(String(category).trim());

// Kunci semu buat item tanpa `category` (mis. dari opsi "Tidak Ada Kategori" di
// dashboard) — dipakai supaya mereka tetap punya section sendiri saat filter
// "Semua" dipilih, alih-alih hilang karena tidak match kategori manapun.
const UNCATEGORIZED = "__uncategorized__";

// Kunci semu untuk tab "Baru".
const NEW = "__new__";

// Tinggi bar cari + tab kategori yang menempel: judul section harus berhenti
// tepat di bawahnya, bukan tertutup.
const STICKY_HEIGHT = 120;

const SearchIcon = (props) => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" {...props}>
    <circle cx="11" cy="11" r="7" />
    <line x1="20" y1="20" x2="16.65" y2="16.65" />
  </svg>
);

const CloseIcon = (props) => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" {...props}>
    <line x1="18" y1="6" x2="6" y2="18" />
    <line x1="6" y1="6" x2="18" y2="18" />
  </svg>
);

const GridIcon = (props) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" {...props}>
    <rect x="3" y="3" width="7" height="7" rx="1.5" />
    <rect x="14" y="3" width="7" height="7" rx="1.5" />
    <rect x="14" y="14" width="7" height="7" rx="1.5" />
    <rect x="3" y="14" width="7" height="7" rx="1.5" />
  </svg>
);

const ListIcon = (props) => (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" {...props}>
    <line x1="8" y1="6" x2="21" y2="6" />
    <line x1="8" y1="12" x2="21" y2="12" />
    <line x1="8" y1="18" x2="21" y2="18" />
    <line x1="3" y1="6" x2="3.01" y2="6" />
    <line x1="3" y1="12" x2="3.01" y2="12" />
    <line x1="3" y1="18" x2="3.01" y2="18" />
  </svg>
);

// Kedua opsi tampil sekaligus DENGAN teks: ikon grid/list saja terbukti tidak
// dikenali pelanggan awam, dan tooltip hover tidak ada gunanya di layar sentuh.
const LayoutToggle = ({ isGrid, onToggle }) => {
  const segment = (active) =>
    `relative h-full px-2.5 inline-flex items-center justify-center gap-1.5 text-[12px] font-bold transition-colors duration-200 ${active
      ? "text-gray-900 dark:text-white"
      : "text-gray-500 dark:text-gray-400"}`;
  return (
    <div
      role="group"
      aria-label="Tampilan menu"
      className="relative grid grid-cols-2 shrink-0 items-center h-11 rounded-xl bg-gray-100 dark:bg-white/5 border border-gray-200/70 dark:border-white/10 p-0.5"
    >
      <span
        aria-hidden="true"
        className={`absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-[10px] bg-white dark:bg-white/10 shadow-sm transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${isGrid ? "" : "translate-x-full"}`}
      />
      <button type="button" onClick={() => !isGrid && onToggle()} aria-pressed={isGrid} className={segment(isGrid)}>
        <GridIcon />
        Kotak
      </button>
      <button type="button" onClick={() => isGrid && onToggle()} aria-pressed={!isGrid} className={segment(!isGrid)}>
        <ListIcon />
        List
      </button>
    </div>
  );
};

/* Judul section. `action` dipakai section pertama untuk menaruh toggle tampilan
   tanpa memakan satu baris sendiri. */
const SectionHeading = ({ title, action }) => (
  <div className="flex items-center gap-2.5 mb-3 min-h-[44px]">
    <h2 className="flex-1 min-w-0 text-[15px] font-black uppercase tracking-[0.08em] leading-tight text-gray-900 dark:text-gray-100">
      {title}
    </h2>
    {action}
  </div>
);

/* Chip kategori dipakai di dua tempat (blok utama & bottom sheet) — satu
   komponen supaya state aktif/hitungannya tidak pernah beda tampilan. */
const CategoryChip = ({ label, count, active, onClick, full = false, className = "" }) => (
  <button
    onClick={onClick}
    aria-pressed={active}
    className={`h-11 px-3 rounded-xl text-[13px] font-bold inline-flex items-center gap-1.5 border transition-all duration-200 active:scale-95
      ${full ? "w-full justify-start" : ""} ${className}
      ${active
        ? "bg-brand text-white border-brand"
        : "bg-white dark:bg-white/[0.04] text-gray-600 dark:text-gray-300 border-gray-200/70 dark:border-white/10 hover:border-gray-400 dark:hover:border-white/30 hover:text-gray-900 dark:hover:text-white"
      }`}
  >
    <span className="capitalize truncate">{label}</span>
    {/* Jumlah item hanya di sheet: di blok utama angkanya bikin chip melebar
        dan menambah baris, padahal tidak membantu memilih. */}
    {full && (
      <span
        className={`ml-auto text-[12px] font-bold tabular-nums px-1.5 py-0.5 rounded-md
          ${active ? "bg-white/25 text-white" : "bg-gray-100 dark:bg-white/10 text-gray-500 dark:text-gray-400"}`}
      >
        {count}
      </span>
    )}
  </button>
);

export default function MenuClientView({ initialItems, cafeId, cafeName }) {
  const [items, setItems] = useState(initialItems);
  const [loading, setLoading] = useState(
    !initialItems || initialItems.length === 0,
  );
  // Kategori tidak menyaring daftar, hanya melompat ke bagiannya — jadi pelanggan
  // selalu bisa lanjut menggulir. Satu-satunya saringan adalah "Baru".
  const [showNew, setShowNew] = useState(false);
  const [activeSection, setActiveSection] = useState(null);
  const [jump, setJump] = useState(null);
  const [query, setQuery] = useState("");
  const [categoriesPassed, setCategoriesPassed] = useState(false);
  const [expandCategories, setExpandCategories] = useState(false);
  const [sheetOpen, openSheet, closeSheet] = useBackClose();
  const [mounted, setMounted] = useState(false);

  const searchRef = useRef(null);
  const categoriesRef = useRef(null);
  const mainRef = useRef(null);
  // Tab yang baru diketuk. Selama halaman meluncur ke sana, sorotan tidak ikut
  // berkedip melewati semua kategori di antaranya.
  const pickedRef = useRef(null);

  // Default tampilan kotak. .env hanya dipakai untuk menurunkannya ke list
  // (NEXT_PUBLIC_MENU_LAYOUT=0); nilai lain / tidak diset tetap kotak.
  const [isGrid, setIsGrid] = useState(process.env.NEXT_PUBLIC_MENU_LAYOUT !== "0");

  useEffect(() => { setMounted(true); }, []);

  /* ================= FIRESTORE ================= */

  useEffect(() => {
    const docRef = doc(db, "menus", cafeId);
    const unsub = onSnapshot(
      docRef,
      (docSnap) => {
        if (docSnap.exists()) {
          const data = docSnap.data();
          setItems(Array.isArray(data.items) ? data.items : []);
        }
        setLoading(false);
      },
      (error) => {
        console.error("Firestore error:", error);
        setLoading(false);
      },
    );
    return () => unsub();
  }, [cafeId]);

  /* ================= SEARCH ================= */
  // useDeferredValue: ketikan tetap responsif di HP kentang — React boleh
  // menunda render ulang daftar tanpa menahan input.
  const deferredQuery = useDeferredValue(query);
  const searchTokens = useMemo(() => tokenize(deferredQuery), [deferredQuery]);
  const isSearching = searchTokens.length > 0;
  const searchResults = useMemo(
    () => (isSearching ? searchMenuItems(items, deferredQuery) : []),
    [items, deferredQuery, isSearching],
  );

  const handleQueryChange = (value) => {
    // Mulai mencari dari tengah halaman: kembali ke atas supaya hasil pertama
    // tepat di bawah kolom cari, bukan di luar layar.
    if (!query.trim() && value.trim()) window.scrollTo(0, 0);
    setQuery(value);
    if (value.trim()) setShowNew(false);
  };

  const clearQuery = () => {
    setQuery("");
    searchRef.current?.focus();
  };

  const searchKeyDown = (e) => {
    // Escape mengosongkan, Enter menutup keyboard HP — hasil sudah tampil live
    // jadi tidak ada yang perlu di-"submit".
    if (e.key === "Escape") clearQuery();
    if (e.key === "Enter") e.currentTarget.blur();
  };

  /* ================= CATEGORIES ================= */

  const allCategories = useMemo(
    () => [...new Set(items.map((item) => item.category).filter(Boolean))]
      .sort((a, b) => Number(isNewCategory(b)) - Number(isNewCategory(a))),
    [items],
  );
  // Rilis baru dapat satu chip sendiri di depan — pengganti banner promo yang
  // biasanya menutupi menu. Chip-nya hilang sendiri begitu tidak ada item baru.
  // Kalau restoran sudah punya kategori menu baru sendiri, chip ini tidak perlu:
  // dua tombol "baru" bersebelahan dengan isi berbeda cuma membingungkan.
  const newItems = useMemo(
    () => (allCategories.some(isNewCategory) ? [] : items.filter((item) => item.isNew)),
    [items, allCategories],
  );

  const categoryCounts = useMemo(() => {
    const counts = new Map();
    for (const item of items) {
      counts.set(item.category, (counts.get(item.category) || 0) + 1);
    }
    return counts;
  }, [items]);

  // Urutan chip: urutan asli menu, kecuali kategori pelengkap yang digeser ke
  // belakang.
  const orderedCategories = useMemo(
    () => [...allCategories].sort(
      (a, b) => Number(DEMOTED_CATEGORY.test(a.toLowerCase())) - Number(DEMOTED_CATEGORY.test(b.toLowerCase())),
    ),
    [allCategories],
  );

  const shortlist = useMemo(() => {
    const pinned = PINNED_CATEGORIES
      .map((pattern) => orderedCategories.find((c) => pattern.test(c.toLowerCase())))
      .filter(Boolean);
    const promoted = orderedCategories.filter(isNewCategory);
    const rest = orderedCategories.filter((c) => !pinned.includes(c) && !promoted.includes(c));
    const chosen = new Set([...promoted, ...pinned, ...rest.slice(0, Math.max(VISIBLE_CATEGORIES - pinned.length, 0))]);
    return orderedCategories.filter((c) => chosen.has(c));
  }, [orderedCategories]);

  const hiddenCount = orderedCategories.length - shortlist.length;
  const visibleCategories = expandCategories ? orderedCategories : shortlist;

  const hasUncategorized = useMemo(() => items.some((item) => !item.category), [items]);
  const displayCategories = useMemo(
    () => [...allCategories, ...(hasUncategorized ? [UNCATEGORIZED] : [])],
    [allCategories, hasUncategorized],
  );

  // Urutan tab = urutan section di halaman, supaya pil bergerak searah gulir.
  const tabs = useMemo(
    () => [
      ...(newItems.length > 0 ? [{ id: NEW, label: "Baru" }] : []),
      ...displayCategories.map((id) => ({ id, label: id === UNCATEGORIZED ? "Lainnya" : id })),
    ],
    [newItems.length, displayCategories],
  );
  const activeTab = showNew ? NEW : activeSection;

  /* ================= LOMPAT & IKUTI KATEGORI ================= */

  // `target`: nama kategori, NEW, atau null untuk kembali ke atas.
  const pickCategory = (target) => {
    const go = () => {
      setQuery("");
      setShowNew(target === NEW);
      setJump({ target });
    };
    if (sheetOpen) closeSheet(go);
    else go();
  };

  // Lewat effect karena section tujuan mungkin baru dirender setelah keluar dari
  // tampilan "Baru".
  useEffect(() => {
    if (!jump) return;
    const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    const section = jump.target
      && [...mainRef.current.querySelectorAll("[data-category]")].find((el) => el.dataset.category === jump.target);
    if (!section) {
      pickedRef.current = null;
      window.scrollTo({ top: 0, behavior });
      return;
    }
    pickedRef.current = jump.target;
    if (jump.target !== NEW) setActiveSection(jump.target);
    section.scrollIntoView({ block: "start", behavior });
  }, [jump]);

  // Begitu pelanggan menggulir sendiri, sorotan kembali mengikuti layar.
  useEffect(() => {
    const release = () => { pickedRef.current = null; };
    const events = ["wheel", "touchstart", "pointerdown", "keydown"];
    events.forEach((name) => window.addEventListener(name, release, { passive: true }));
    return () => events.forEach((name) => window.removeEventListener(name, release));
  }, []);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      // Tab muncul tepat saat blok kategori di atas mulai tertutup bar.
      const block = categoriesRef.current?.getBoundingClientRect();
      setCategoriesPassed(Boolean(block) && block.bottom < STICKY_HEIGHT);

      if (pickedRef.current || !mainRef.current) return;
      const sections = [...mainRef.current.querySelectorAll("[data-category]")]
        .filter((el) => el.dataset.category !== NEW);
      if (sections.length === 0) return;
      // Section pendek di akhir menu tidak akan pernah sampai ke atas layar.
      const atBottom = window.scrollY > 0
        && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
      const current = atBottom
        ? sections.at(-1)
        : sections.findLast((el) => el.getBoundingClientRect().top <= STICKY_HEIGHT + 40) || sections[0];
      setActiveSection(current.dataset.category);
    };
    const onScroll = () => { frame ||= requestAnimationFrame(update); };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [items, showNew, isGrid, isSearching, loading]);

  /* ================= CATEGORY SHEET ================= */

  useEffect(() => {
    if (!sheetOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e) => { if (e.key === "Escape") closeSheet(); };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [sheetOpen, closeSheet]);

  /* ================= LOADING ================= */

  if (loading) {
    const shimmer =
      "bg-[length:800px_100%] bg-[linear-gradient(90deg,rgba(0,0,0,0.04)_25%,rgba(0,0,0,0.08)_37%,rgba(0,0,0,0.04)_63%)] dark:bg-[linear-gradient(90deg,rgba(255,255,255,0.04)_25%,rgba(255,255,255,0.09)_37%,rgba(255,255,255,0.04)_63%)] animate-shimmer";
    return (
      <div className="bg-gray-50/50 dark:bg-[#0a0a0a] min-h-screen p-6 max-w-2xl mx-auto flex flex-col gap-4">
        <div className={`h-32 rounded-3xl w-full mb-8 shadow-sm ${shimmer}`}></div>
        {[1, 2, 3, 4, 5].map((i) => (
          <div key={i} className={`h-28 rounded-3xl shadow-[0_4px_20px_rgba(0,0,0,0.02)] ${shimmer}`}></div>
        ))}
      </div>
    );
  }

  // Anggaran "eager" harus dihitung lintas-section. renderItems dipanggil sekali
  // per kategori, jadi indeks lokal `i` selalu mulai dari 0 lagi: memakainya apa
  // adanya membuat SETIAP kategori menyumbang 6 gambar eager — terukur 45
  // <link rel="preload"> sekaligus di HTML, yang justru memperlambat karena
  // semuanya berebut bandwidth dengan gambar yang benar-benar terlihat.
  const eagerBudget = isGrid ? 6 : 4;
  let eagerUsed = 0;
  const takeEager = () => (eagerUsed < eagerBudget ? (eagerUsed++, true) : false);

  const renderItems = (list) => (
    <div className={isGrid ? "grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 sm:gap-4" : "grid grid-cols-1 md:grid-cols-2 gap-3"}>
      {list.map((item) => (
        <div key={item.id} className="card-reveal h-full">
          <MenuItem item={item} isGrid={isGrid} searchTokens={searchTokens} priority={takeEager()} />
        </div>
      ))}
    </div>
  );

  const layoutToggle = <LayoutToggle isGrid={isGrid} onToggle={() => setIsGrid(!isGrid)} />;

  const categorySheet = (
    <div
      className="fixed inset-0 z-[9998] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm animate-fadeIn"
      onClick={() => closeSheet()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Pilih kategori"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-white dark:bg-[#141414] rounded-t-[28px] sm:rounded-[28px] shadow-2xl animate-slideUp flex flex-col max-h-[80vh]"
      >
        <div className="pt-3 pb-1 flex justify-center sm:hidden">
          <span className="w-10 h-1.5 rounded-full bg-gray-200 dark:bg-white/15" />
        </div>
        <div className="px-5 pt-3 pb-4 flex items-center justify-between">
          <h2 className="text-[15px] font-black text-gray-900 dark:text-gray-100">Pilih Kategori</h2>
          <button
            onClick={() => closeSheet()}
            aria-label="Tutup"
            className="w-11 h-11 flex items-center justify-center rounded-full bg-gray-100 dark:bg-white/10 text-gray-500 dark:text-gray-400 active:scale-90 transition-transform"
          >
            <CloseIcon />
          </button>
        </div>
        <div
          className="px-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2"
          style={{ paddingBottom: "max(20px, env(safe-area-inset-bottom))" }}
        >
          <CategoryChip
            full
            label="Semua Menu"
            count={items.length}
            active={false}
            onClick={() => pickCategory(null)}
          />
          {newItems.length > 0 && (
            <CategoryChip
              full
              label="Menu Baru"
              count={newItems.length}
              active={activeTab === NEW}
              onClick={() => pickCategory(NEW)}
            />
          )}
          {orderedCategories.map((category) => (
            <CategoryChip
              key={category}
              full
              label={category}
              count={categoryCounts.get(category) || 0}
              active={activeTab === category}
              onClick={() => pickCategory(category)}
            />
          ))}
        </div>
      </div>
    </div>
  );

  return (
    /* overflow-x-clip, bukan hidden: hidden menjadikan div ini scroll container
       dan membuat bar cari yang sticky di bawah berhenti menempel. */
    <div className="bg-[#F8F9FA] dark:bg-[#0a0a0a] min-h-screen font-sans selection:bg-orange-100 flex flex-col items-center pb-8 overflow-x-clip w-full transition-colors duration-300">
      {/* ================= HEADER ================= */}
      {/* Satu baris saja: pelanggan sudah tahu sedang di restoran mana, yang
          dicari makanannya. */}
      <header
        className="w-full bg-white dark:bg-[#121212]"
        style={{ paddingTop: "env(safe-area-inset-top)" }}
      >
        <div className="max-w-2xl mx-auto px-4 pt-3 pb-1 flex items-center gap-2.5 min-[360px]:gap-3">
          <NextImage
            src={driveImageUrl(process.env.NEXT_PUBLIC_CAFE_LOGO, 220)}
            alt=""
            width={56}
            height={56}
            sizes="56px"
            /* Di atas lipatan: jangan pernah lazy. */
            priority
            className="w-14 h-14 shrink-0 object-contain rounded-xl bg-white"
          />
          <h1 className="flex-1 min-w-0 text-[17px] min-[360px]:text-[20px] sm:text-[24px] font-black font-jakarta text-gray-900 dark:text-white tracking-[-0.02em] leading-tight">
            {process.env.NEXT_PUBLIC_CAFE_NAME}
          </h1>
          <div className="flex shrink-0">
            <ThemeToggle inline labeled />
          </div>
        </div>
      </header>

      {/* ================= BAR CARI (STICKY) ================= */}
      {/* Satu kolom cari untuk seluruh halaman: menempel di atas saat digulir,
          jadi tidak perlu salinan kedua. Isinya hanya cari + Kategori supaya
          tetap muat di HP 320px. */}
      <div
        className="sticky top-0 z-40 w-full bg-white/95 dark:bg-[#121212]/95 backdrop-blur-md border-b border-gray-200/60 dark:border-white/10"
        style={{ paddingTop: categoriesPassed ? "env(safe-area-inset-top)" : undefined }}
      >
        <div className="max-w-2xl mx-auto px-4 py-2.5 flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-400">
              <SearchIcon />
            </span>
            {/* text-16px: di bawah itu iOS Safari otomatis zoom saat kolom disentuh. */}
            <input
              ref={searchRef}
              type="text"
              value={query}
              onChange={(e) => handleQueryChange(e.target.value)}
              onKeyDown={searchKeyDown}
              placeholder="Cari menu…"
              aria-label="Cari menu"
              enterKeyHint="search"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              className="w-full h-11 pl-11 pr-11 rounded-xl bg-gray-100 dark:bg-white/[0.06] border border-transparent focus:border-brand dark:focus:border-white/40 focus:bg-white dark:focus:bg-white/[0.09] text-[16px] font-semibold text-gray-800 dark:text-gray-100 placeholder:font-medium placeholder:text-gray-500 dark:placeholder:text-gray-400 outline-none transition-colors duration-200"
            />
            {query && (
              <button
                onClick={clearQuery}
                aria-label="Hapus pencarian"
                className="absolute right-0 top-0 w-11 h-11 flex items-center justify-center text-gray-500 dark:text-gray-400"
              >
                <CloseIcon />
              </button>
            )}
          </div>

          {categoriesPassed && !isSearching && (
            <button
              onClick={openSheet}
              aria-haspopup="dialog"
              className="h-11 px-3 rounded-xl inline-flex items-center gap-1.5 text-[13px] font-bold border shrink-0 bg-white dark:bg-white/5 text-gray-700 dark:text-gray-200 border-gray-200 dark:border-white/10 active:scale-95 transition-transform animate-fadeIn"
            >
              Kategori
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 opacity-70">
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>
          )}
        </div>
        {allCategories.length > 0 && (
          <CategoryTabs
            tabs={tabs}
            active={activeTab}
            visible={categoriesPassed && !isSearching}
            onPick={pickCategory}
          />
        )}
      </div>

      {/* ================= KATEGORI (WRAP, TANPA GESER) ================= */}
      {/* Disembunyikan saat mencari supaya hasil langsung di bawah kolom cari. */}
      {allCategories.length > 0 && !isSearching && (
        <div ref={categoriesRef} className="w-full max-w-2xl px-4 mt-3">
          <div className="flex items-center justify-between mb-2 min-h-[44px]">
            <h2 className="text-[15px] font-black text-gray-900 dark:text-gray-100">
              Kategori
            </h2>
            <PromoBanner />
          </div>

          <div className="flex flex-wrap gap-2">
            <CategoryChip
              label="Semua"
              active={!showNew}
              onClick={() => pickCategory(null)}
            />
            {newItems.length > 0 && (
              <CategoryChip
                label="Baru"
                active={showNew}
                onClick={() => pickCategory(NEW)}
              />
            )}
            {visibleCategories.map((category) => (
              <CategoryChip
                key={category}
                label={category}
                className={shortlist.includes(category) ? "" : "animate-popIn"}
                onClick={() => pickCategory(category)}
              />
            ))}

            {hiddenCount > 0 && (
              <button
                onClick={() => setExpandCategories((v) => !v)}
                aria-expanded={expandCategories}
                className="h-11 px-3 rounded-xl text-[13px] font-bold inline-flex items-center gap-1.5 border border-dashed border-gray-300 dark:border-white/20 text-gray-600 dark:text-gray-300 transition-colors active:scale-95"
              >
                {expandCategories ? "Lebih sedikit" : `+${orderedCategories.length - visibleCategories.length} lainnya`}
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" className={`transition-transform duration-200 ${expandCategories ? "rotate-180" : ""}`}>
                  <polyline points="6 9 12 15 18 9" />
                </svg>
              </button>
            )}
          </div>
        </div>
      )}

      {/* ================= MENU CONTENT ================= */}
      <main ref={mainRef} className="w-full max-w-2xl px-4 mt-4 relative z-0">
        {items.length === 0 ? (
          <div className="py-20 text-center flex flex-col items-center">
            <div className="w-20 h-20 bg-gray-100 dark:bg-white/5 rounded-full flex items-center justify-center mb-4">
              <span className="text-3xl opacity-40">🍽️</span>
            </div>
            <p className="text-gray-400 dark:text-gray-500 text-sm font-bold">Menu belum tersedia</p>
          </div>
        ) : isSearching ? (
          /* ================= HASIL PENCARIAN ================= */
          /* Hasil sengaja tidak dikelompokkan per kategori: urutan relevansi
             lebih berguna daripada urutan menu saat pengguna sedang mencari. */
          searchResults.length === 0 ? (
            <div className="py-20 text-center flex flex-col items-center animate-fadeIn">
              <div className="w-20 h-20 bg-gray-100 dark:bg-white/5 rounded-full flex items-center justify-center mb-4">
                <span className="text-3xl opacity-40">🔍</span>
              </div>
              <p className="text-gray-700 dark:text-gray-200 text-sm font-bold mb-1">
                Tidak ada menu untuk “{query.trim()}”
              </p>
              <p className="text-gray-400 dark:text-gray-500 text-[13px] font-medium mb-5 max-w-xs">
                Coba kata kunci lain, misalnya nama menu, kategori, atau kisaran harga.
              </p>
              <button
                onClick={clearQuery}
                className="h-10 px-5 rounded-full bg-brand text-white text-xs font-bold active:scale-95 transition-transform"
              >
                Hapus pencarian
              </button>
            </div>
          ) : (
            <section className="mb-8 animate-fadeIn">
              <SectionHeading title={`${searchResults.length} Hasil`} action={layoutToggle} />
              {renderItems(searchResults)}
            </section>
          )
        ) : showNew ? (
          <section data-category={NEW} className="mb-8 animate-fadeIn" style={{ scrollMarginTop: STICKY_HEIGHT }}>
            <SectionHeading title="Menu Baru" action={layoutToggle} />
            {renderItems(newItems)}
          </section>
        ) : (
          displayCategories.map((category, index) => {
            const isFirstSection = index === 0;
            const isUncategorized = category === UNCATEGORIZED;
            // Yang terlaris tampil duluan di kategorinya; urutan lain tetap.
            const itemsInCategory = items
              .filter((i) => (isUncategorized ? !i.category : i.category === category))
              .sort((a, b) => Number(isTopSeller(b)) - Number(isTopSeller(a)));
            if (itemsInCategory.length === 0) return null;

            return (
              <section key={category} data-category={category} className="mb-8 animate-fadeIn" style={{ scrollMarginTop: STICKY_HEIGHT }}>
                {(!isUncategorized || isFirstSection) && (
                  <SectionHeading
                    title={isUncategorized ? "Menu" : category}
                    action={isFirstSection ? layoutToggle : null}
                  />
                )}
                {renderItems(itemsInCategory)}
              </section>
            );
          })
        )}
      </main>

      {/* Bukan untuk pelanggan, jadi ditaruh paling bawah. */}
      <div className="w-full max-w-2xl px-4 flex items-center justify-center text-[13px] font-semibold text-gray-500 dark:text-gray-400">
        <Link href="/login" className="min-h-[44px] flex items-center underline underline-offset-4">
          Login admin
        </Link>
      </div>

      {mounted && sheetOpen && createPortal(categorySheet, document.body)}
    </div>
  );
}
