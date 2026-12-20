"use client";
import { useState, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import Button from "@/components/Button";
import Image from "next/image";
import { db } from "@/lib/firebase";
import {
  doc,
  onSnapshot,
  updateDoc,
  arrayUnion,
  arrayRemove,
  setDoc,
  getDoc,
} from "firebase/firestore";
import { driveImageUrl } from "@/lib/driveImage";
import { getItemVariants, getVariantPriceRange } from "@/lib/variants";
import { useBackClose } from "@/lib/useBackClose";
import { isNewCategory } from "@/lib/newCategory";
import { Field, PhotoField, PriceInput, formatPrice, inputClass } from "./MenuFormFields";

// Objek form kosong. `variants` diisi 2 baris kosong sebagai starting point
// untuk kasus umum (mis. Frozen/Goreng) — boleh ditambah/dikurangi di form.
const createEmptyItem = () => ({
  name: "",
  price: "",
  category: "",
  description: "",
  image: "",
  isNew: false,
  isBestSeller: false,
  hasVariants: false,
  variants: [{ label: "", price: "" }, { label: "", price: "" }],
});

// Di bawah ini hampir pasti kurang nol ("25" padahal maksudnya 25.000).
const MIN_LIKELY_PRICE = 1000;
// Nilai pilihan "+ Kategori baru…" di daftar kategori.
const NEW_CATEGORY_OPTION = "__new__";

export default function MenuManager() {
  const isMenuManagerDisabled = process.env.NEXT_PUBLIC_DISABLE_MENU_MANAGER === "1";

  if (isMenuManagerDisabled) {
    return (
      <div className="relative overflow-hidden rounded-3xl border border-gray-100/80 dark:border-white/10 bg-white/80 dark:bg-white/[0.03] backdrop-blur-xl shadow-[0_10px_40px_rgba(0,0,0,0.06)] p-12 text-center flex flex-col items-center justify-center">
        <div className="w-20 h-20 bg-gray-50 dark:bg-white/5 rounded-3xl flex items-center justify-center text-4xl mb-5 shadow-sm border border-gray-100 dark:border-white/10">
          🔒
        </div>
        <h3 className="text-xl font-bold text-gray-900 dark:text-gray-100 mb-2">Fitur Terkunci</h3>
        <p className="text-sm text-gray-500 dark:text-gray-400 max-w-xs mx-auto leading-relaxed">
          Hubungi admin jika Anda ingin menggunakan fitur Manajemen Menu.
        </p>
      </div>
    );
  }

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editingItem, setEditingItem] = useState(null);
  const [selectedItem, setSelectedItem] = useState(null);
  const [imageErrors, setImageErrors] = useState({});
  const [showNewCategoryInput, setShowNewCategoryInput] = useState(false);
  const [isCloning, setIsCloning] = useState(false);
  const [cloneData, setCloneData] = useState({ newId: "", newName: "" });
  const [userRole, setUserRole] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("Semua");
  const [currentPage, setCurrentPage] = useState(1);
  const availableCategories = Array.from(
    new Set(items.map((item) => item.category).filter(Boolean)),
  );

  // Varian dan "Tidak Ada Kategori" hanya ditawarkan ke restoran yang memang
  // memakainya (atau yang menunya masih kosong). Restoran lain mendapat form
  // sederhana: satu harga, kategori wajib.
  const allowVariants =
    items.length === 0 || items.some((item) => getItemVariants(item).length > 0);
  const allowNoCategory =
    items.length === 0 || items.some((item) => !item.category);

  const handleImageError = (id) => {
    setImageErrors((prev) => ({ ...prev, [id]: true }));
  };

  // Form State
  const [newItem, setNewItem] = useState(createEmptyItem());
  const [initialItem, setInitialItem] = useState(newItem);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const [pendingStock, setPendingStock] = useState({});
  const [toast, setToast] = useState(null);

  // Ref, bukan state: ketukan kedua bisa datang sebelum React sempat merender
  // tombolnya sebagai nonaktif.
  const savingRef = useRef(false);
  const pendingStockRef = useRef(new Set());
  // Naik setiap form ditutup, supaya simpan yang baru selesai belakangan tidak
  // ikut menutup form lain yang sudah telanjur dibuka.
  const formSession = useRef(0);
  const dialogRef = useRef(null);
  // Harga rendah yang sudah pernah ditanyakan; simpan kedua kali = memang benar.
  const askedLowPrice = useRef(null);
  const jumpToError = useRef(false);

  const canDiscard = () => {
    if (savingRef.current) return confirm("Masih menyimpan. Tetap tutup?");
    const isDirty = JSON.stringify(newItem) !== JSON.stringify(initialItem);
    return !isDirty || confirm("Perubahan belum disimpan. Buang perubahan?");
  };
  const [isFormOpen, showForm, closeForm] = useBackClose(canDiscard);
  const requestClose = () => {
    if (canDiscard()) closeForm();
  };

  const openForm = (item) => {
    const itemVariants = item ? getItemVariants(item) : [];
    const hasVariants = itemVariants.length > 0;
    const values = item
      ? {
          name: item.name,
          price: hasVariants ? "" : String(item.price ?? ""),
          category: item.category || "",
          description: item.description || "",
          image: item.image || "",
          isNew: !!item.isNew,
          isBestSeller: !!item.isBestSeller,
          hasVariants,
          variants: hasVariants
            ? itemVariants.map((v) => ({ label: v.label, price: String(v.price) }))
            : [{ label: "", price: "" }, { label: "", price: "" }],
        }
      : // Sedang melihat satu kategori? Menu barunya hampir pasti untuk kategori itu.
        { ...createEmptyItem(), category: selectedCategory === "Semua" ? "" : selectedCategory };
    setEditingItem(item);
    setNewItem(values);
    setInitialItem(values);
    setShowNewCategoryInput(false);
    setIsCloning(false);
    setFormError("");
    setFieldErrors({});
    askedLowPrice.current = null;
    setIsSaving(false);
    savingRef.current = false;
    showForm();
  };

  useEffect(() => {
    if (!isFormOpen) return;
    const opener = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus();
    return () => {
      formSession.current += 1;
      document.body.style.overflow = prevOverflow;
      opener?.focus?.({ preventScroll: true });
    };
  }, [isFormOpen]);

  useEffect(() => {
    if (!isFormOpen) return;
    const onKeyDown = (e) => {
      if (e.key === "Escape") requestClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  // Setelah Simpan ditolak: langsung ke isian pertama yang perlu dibetulkan.
  // Hanya sekali per Simpan, supaya kursor tidak melompat saat sedang mengetik.
  useEffect(() => {
    if (!jumpToError.current) return;
    jumpToError.current = false;
    const field = dialogRef.current?.querySelector("fieldset [aria-invalid=true]");
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: "center" });
  }, [fieldErrors]);

  // Mengubah isian juga menghapus pesan salahnya.
  const updateItem = (changes) => {
    setNewItem((prev) => ({ ...prev, ...changes }));
    setFieldErrors((prev) =>
      Object.keys(changes).some((key) => prev[key])
        ? Object.fromEntries(Object.entries(prev).filter(([key]) => !(key in changes)))
        : prev,
    );
  };

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.isError ? 6000 : 3000);
    return () => clearTimeout(timer);
  }, [toast]);

  // Semua menu ada di satu dokumen: tiap simpan membaca daftar lalu menulisnya
  // utuh. Diantrekan supaya dua perubahan cepat dari layar ini tidak saling
  // menimpa.
  const writeQueue = useRef(Promise.resolve());
  const enqueueWrite = (write) => {
    if (!navigator.onLine) return Promise.reject(new Error("offline"));
    const result = writeQueue.current.then(write);
    writeQueue.current = result.catch(() => {});
    return result;
  };
  const failureReason = (error) =>
    error.message === "offline" ? "Tidak ada koneksi internet." : "Coba lagi sebentar.";

  // Uses environment variable for multi-tenancy
  const CAFE_ID = process.env.NEXT_PUBLIC_CAFE_ID || "demo-cafe";
  const CAFE_NAME =
    process.env.NEXT_PUBLIC_CAFE_NAME || "Taichan Goreng Bang BoyS";

  useEffect(() => {
    const savedUser = localStorage.getItem("user");
    if (savedUser) {
        try {
            const user = JSON.parse(savedUser);
            setUserRole(user.role);
        } catch (e) {
            console.error("Failed to parse user from localStorage", e);
        }
    }

    const unsub = onSnapshot(
      doc(db, "menus", CAFE_ID),
      (doc) => {
        if (doc.exists()) {
          const data = doc.data();
          setItems(Array.isArray(data.items) ? data.items : []);
        } else {
          setItems([]);
        }
        setLoading(false);
      },
      (error) => {
        console.error("Error fetching menu:", error);
        setLoading(false);
        alert("Error connecting to Firebase. Check console.");
      },
    );

    return () => unsub();
  }, []);

  // Bangun field harga eksplisit: item HANYA punya `price` ATAU `variants`,
  // tidak pernah dua-duanya — supaya tidak ada field basi tertinggal saat
  // pengguna pindah mode (polos <-> varian).
  const buildPriceFields = () => {
    if (newItem.hasVariants) {
      const cleanVariants = newItem.variants
        .map((v) => ({ label: v.label.trim(), price: parseFloat(v.price) }))
        .filter((v) => v.label && Number.isFinite(v.price) && v.price > 0);
      return cleanVariants.length > 0 ? { variants: cleanVariants } : null;
    }
    const priceNumber = parseFloat(newItem.price);
    return Number.isFinite(priceNumber) && priceNumber >= 0 ? { price: priceNumber } : null;
  };

  const isInNewCategory = isNewCategory(newItem.category);

  const findErrors = () => {
    const errors = {};
    if (!newItem.name.trim()) errors.name = "Isi nama menunya dulu.";
    if (!newItem.category.trim() && (showNewCategoryInput || !allowNoCategory)) {
      errors.category = showNewCategoryInput ? "Isi nama kategorinya." : "Pilih kategorinya dulu.";
    }

    const filled = newItem.variants.filter((v) => v.label.trim() || v.price);
    if (newItem.hasVariants) {
      if (filled.length === 0) errors.variants = "Isi minimal satu pilihan dan harganya.";
      else if (filled.some((v) => !v.label.trim() || !(Number(v.price) > 0))) {
        errors.variants = "Lengkapi nama dan harga di setiap pilihan.";
      }
    } else if (newItem.price === "") errors.price = "Isi harganya dulu.";

    const prices = newItem.hasVariants ? filled.map((v) => Number(v.price)) : [Number(newItem.price)];
    const low = prices.find((price) => price < MIN_LIKELY_PRICE);
    const key = newItem.hasVariants ? "variants" : "price";
    if (!errors[key] && low !== undefined && askedLowPrice.current !== low) {
      askedLowPrice.current = low;
      errors[key] = `Harganya Rp ${formatPrice(low)}? Kalau kurang nol, betulkan dulu. Kalau sudah benar, tekan Simpan sekali lagi.`;
    }
    return errors;
  };

  // Tombol hanya diaktifkan lagi kalau gagal: kalau berhasil, form-nya sedang
  // ditutup dan ketukan tambahan tidak boleh menyimpan dua kali.
  const failForm = (session, message, hint = "") => {
    if (session !== formSession.current) {
      setToast({ text: message, isError: true });
      return;
    }
    savingRef.current = false;
    setIsSaving(false);
    setFormError(message + hint);
  };

  const handleSubmitItem = async (e) => {
    e.preventDefault();
    if (savingRef.current) return;

    const errors = findErrors();
    setFormError("");
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) {
      jumpToError.current = true;
      return;
    }
    const priceFields = buildPriceFields();

    // "snack" dan "SNACK" tidak boleh jadi dua kategori.
    const typedCategory = newItem.category.trim();
    const category =
      availableCategories.find((c) => c.toLowerCase() === typedCategory.toLowerCase()) ?? typedCategory;

    const commonFields = {
      name: newItem.name.trim(),
      category: availableCategories.includes(newItem.category) ? newItem.category : category,
      description: newItem.description,
      image: newItem.image.trim(),
      // Label "Baru" tidak ditanyakan di form: ikut kategori "New Menu". Menu lain
      // yang sudah punya labelnya dibiarkan, supaya tidak hilang saat ganti harga.
      isNew: !!newItem.isNew || isInNewCategory,
      isBestSeller: !!newItem.isBestSeller,
    };

    const session = formSession.current;
    savingRef.current = true;
    setIsSaving(true);

    try {
      await enqueueWrite(async () => {
        const docRef = doc(db, "menus", CAFE_ID);
        const docSnap = await getDoc(docRef);
        const currentItems = docSnap.exists() && Array.isArray(docSnap.data().items)
          ? docSnap.data().items
          : [];

        let updatedItems;

        if (editingItem) {
          // 🔁 EDIT MODE
          updatedItems = currentItems.map((item) =>
            item.id === editingItem.id
              ? {
                  id: item.id,
                  isSoldOut: !!item.isSoldOut,
                  ...commonFields,
                  ...priceFields,
                }
              : item,
          );
        } else {
          // ➕ ADD MODE
          const itemToAdd = {
            id: Date.now(),
            isSoldOut: false,
            ...commonFields,
            ...priceFields,
          };

          updatedItems = [...currentItems, itemToAdd];
        }

        await setDoc(
          docRef,
          {
            name: CAFE_NAME,
            items: updatedItems,
          },
          { merge: true },
        );
      });

      setToast({ text: editingItem ? "Tersimpan ✓" : `Tersimpan ✓ ${commonFields.name} sudah ada di menu` });
      if (!editingItem) {
        // Menu baru ada di urutan terakhir: tunjukkan halamannya, jangan
        // biarkan pemilik mencarinya. `safePage` membatasi ke halaman terakhir.
        setSearchQuery("");
        setSelectedCategory(commonFields.category || "Semua");
        setCurrentPage(Infinity);
      }
      if (session === formSession.current) closeForm();
    } catch (error) {
      console.error(error);
      const message = `Gagal menyimpan. ${failureReason(error)}`;
      failForm(session, message, " Isianmu masih ada.");
    }
  };

  const handleToggleStock = async (item) => {
    if (pendingStockRef.current.has(item.id)) return;
    pendingStockRef.current.add(item.id);
    setPendingStock((prev) => ({ ...prev, [item.id]: true }));

    const isSoldOut = !item.isSoldOut;
    try {
      await enqueueWrite(async () => {
        const docRef = doc(db, "menus", CAFE_ID);
        const docSnap = await getDoc(docRef);
        if (!docSnap.exists()) throw new Error("Menu tidak ditemukan");

        const itemsField = docSnap.data().items;
        const currentItems = Array.isArray(itemsField) ? itemsField : [];
        // Update just the specific item
        const updatedItems = currentItems.map((i) =>
          i.id === item.id ? { ...i, isSoldOut } : i,
        );

        await updateDoc(docRef, {
          items: updatedItems,
        });
      });
      setToast({ text: `${item.name} ${isSoldOut ? "ditandai habis" : "tersedia lagi"} ✓` });
    } catch (error) {
      console.error("Error updating stock:", error);
      setToast({ text: `Gagal mengubah stok ${item.name}. ${failureReason(error)}`, isError: true });
    } finally {
      pendingStockRef.current.delete(item.id);
      setPendingStock((prev) => ({ ...prev, [item.id]: false }));
    }
  };

  const handleDelete = async () => {
    if (savingRef.current) return;
    if (!confirm(`Yakin ingin menghapus ${editingItem.name}?`)) return;

    const session = formSession.current;
    savingRef.current = true;
    setIsSaving(true);
    setFormError("");

    try {
      await enqueueWrite(async () => {
        // arrayRemove hanya cocok dengan isi yang persis sama, jadi dipakai data
        // terbaru, bukan salinan dari saat form dibuka.
        const docRef = doc(db, "menus", CAFE_ID);
        const currentItems = (await getDoc(docRef)).data()?.items;
        const current = Array.isArray(currentItems)
          && currentItems.find((i) => i.id === editingItem.id);
        if (current) await updateDoc(docRef, { items: arrayRemove(current) });
      });
      setToast({ text: `${editingItem.name} dihapus ✓` });
      if (session === formSession.current) closeForm();
    } catch (error) {
      console.error("Error deleting item:", error);
      const message = `Gagal menghapus. ${failureReason(error)}`;
      failForm(session, message);
    }
  };

  const handleCloneMenu = async (e) => {
    e.preventDefault();
    if (!cloneData.newId || !cloneData.newName) {
      alert("ID dan Nama Cafe baru wajib diisi");
      return;
    }

    const newId = cloneData.newId.toLowerCase().replace(/\s+/g, "-");

    try {
      setLoading(true);
      const newDocRef = doc(db, "menus", newId);
      const newDocSnap = await getDoc(newDocRef);

      if (newDocSnap.exists()) {
        if (!confirm(`Cafe ID "${newId}" sudah ada. Timpa datanya?`)) {
          setLoading(false);
          return;
        }
      }

      await setDoc(newDocRef, {
        name: cloneData.newName,
        items: items,
      });

      alert(`Berhasil menduplikasi menu ke ID: ${newId}`);
      setIsCloning(false);
      setCloneData({ newId: "", newName: "" });
    } catch (error) {
      console.error("Error cloning menu:", error);
      alert("Gagal menduplikasi menu");
    } finally {
      setLoading(false);
    }
  };

  const PAGE_SIZE = 6;

  // Tab kategori: "Semua" + tiap kategori yang benar-benar dipakai, masing-masing
  // dengan jumlah item-nya, supaya list panjang kebagi per jenis produk.
  const categoryTabs = [
    { label: "Semua", count: items.length },
    ...availableCategories.map((cat) => ({
      label: cat,
      count: items.filter((item) => item.category === cat).length,
    })),
  ];

  const handleSelectCategory = (cat) => {
    setSelectedCategory(cat);
    setCurrentPage(1);
  };

  const categoryFilteredItems =
    selectedCategory === "Semua"
      ? items
      : items.filter((item) => item.category === selectedCategory);

  // Filter items by search
  const filteredItems = categoryFilteredItems.filter((item) =>
    item.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    (item.category && item.category.toLowerCase().includes(searchQuery.toLowerCase()))
  );

  // Pagination hanya relevan kalau kategori/pencarian yang aktif masih
  // menyisakan lebih dari satu halaman — kategori kecil tidak perlu halaman.
  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const pageStart = (safePage - 1) * PAGE_SIZE;
  const pagedItems = filteredItems.slice(pageStart, pageStart + PAGE_SIZE);

  if (loading) {
    return (
      <div className="relative overflow-hidden rounded-3xl border border-gray-100 dark:border-white/10 bg-white/80 dark:bg-white/[0.03] backdrop-blur-xl p-8 shadow-[0_10px_30px_rgba(0,0,0,0.06)]">
        <div className="flex items-center justify-center gap-3">
          <div className="w-8 h-8 border-[3px] border-primary border-t-transparent rounded-full animate-spin"></div>
          <span className="text-gray-500 dark:text-gray-400 font-medium text-sm">Memuat menu...</span>
        </div>
      </div>
    );
  }

  return (
    <div className="relative rounded-3xl border border-gray-100/80 dark:border-white/10 bg-white/80 dark:bg-white/[0.03] backdrop-blur-xl shadow-[0_10px_40px_rgba(0,0,0,0.06)]">

      {/* ═══════════ HEADER ═══════════ */}
      <div className="p-5 sm:p-6 border-b border-gray-100/80 dark:border-white/10 rounded-t-3xl overflow-hidden">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-primary/10 to-orange-100 dark:to-orange-500/10">
              <span className="text-xl">🍽️</span>
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900 dark:text-gray-100 leading-tight">Menu Management</h2>
              <p className="text-xs text-gray-600 dark:text-gray-400 mt-0.5">
                {items.length} item{items.length !== 1 ? "s" : ""} · {CAFE_NAME}
              </p>
            </div>
          </div>
          <button
            onClick={() => openForm(null)}
            disabled={userRole === "staff"}
            className={`
              inline-flex items-center gap-2 h-11 px-5
              text-sm font-semibold rounded-xl
              transition-all duration-200 active:scale-[0.97]
              ${userRole === "staff"
                ? "bg-gray-100 dark:bg-white/5 text-gray-600 dark:text-gray-400 cursor-not-allowed"
                : "bg-orange-700 hover:bg-orange-800 text-white shadow-lg"
              }
            `}
          >
            + Tambah Item
          </button>
        </div>
      </div>

      {/* ═══════════ SEARCH + TAB KATEGORI (sticky) ═══════════
          Nempel di bawah nav dashboard (h-16 = 64px) saat di-scroll, supaya tidak
          perlu scroll balik ke atas buat ganti kategori/cari di list yang panjang.
          Kategori satu baris yang digeser: kalau dibungkus, 12 tab menutupi
          hampir separuh layar HP. */}
      {items.length > 0 && (
        <div className="sticky top-16 z-10 bg-white/95 dark:bg-[#141414]/95 backdrop-blur-sm py-2 border-b border-gray-100/80 dark:border-white/10">
          <div className="mx-5 sm:mx-6 relative">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm pointer-events-none" aria-hidden="true">🔍</span>
            <input
              type="text"
              placeholder="Cari menu..."
              aria-label="Cari menu"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full h-11 pl-10 pr-4 text-base text-gray-900 dark:text-gray-100 bg-gray-50/80 dark:bg-white/5 border border-gray-200/80 dark:border-white/10 rounded-xl
                         focus:bg-white dark:focus:bg-white/10 focus:border-orange-600 focus:ring-2 focus:ring-orange-600/20
                         outline-none transition-all duration-200 placeholder:text-gray-600 dark:placeholder:text-gray-400"
            />
          </div>

          <div className="mt-2 px-5 sm:px-6 flex gap-2 overflow-x-auto overscroll-x-contain [scrollbar-width:none] lg:[scrollbar-width:thin]">
            {categoryTabs.map((cat) => (
              <button
                key={cat.label}
                type="button"
                aria-pressed={selectedCategory === cat.label}
                onClick={(e) => {
                  handleSelectCategory(cat.label);
                  e.currentTarget.scrollIntoView({ block: "nearest", inline: "center" });
                }}
                className={`h-11 shrink-0 inline-flex items-center px-4 rounded-full text-[13px] font-bold whitespace-nowrap border transition-colors duration-200
                  ${selectedCategory === cat.label
                    ? "bg-orange-700 text-white border-transparent"
                    : "bg-gray-50 dark:bg-white/5 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-white/10 hover:border-gray-400 dark:hover:border-white/30"
                  }`}
              >
                {cat.label} ({cat.count})
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ═══════════ ADD / EDIT FORM ═══════════
          Di-portal ke <body>: kartu ini memakai backdrop-blur, dan itu membuat
          `fixed` di dalamnya menempel ke kartu, bukan ke layar. */}
      {isFormOpen && createPortal(
        <div
          className="fixed inset-0 z-[60] flex justify-center sm:items-center sm:p-6 bg-black/50 animate-fadeIn"
          onMouseDown={(e) => { if (e.target === e.currentTarget) requestClose(); }}
        >
          <form
            ref={dialogRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-labelledby="menu-form-title"
            onSubmit={handleSubmitItem}
            noValidate
            className="dark:[color-scheme:dark] w-full h-full sm:h-auto sm:max-h-full sm:max-w-xl flex flex-col bg-white dark:bg-[#141414] sm:rounded-3xl overflow-hidden shadow-2xl outline-none"
          >
            <div
              className="shrink-0 px-5 sm:px-6 pb-4 border-b border-gray-100 dark:border-white/10"
              style={{ paddingTop: "max(1rem, env(safe-area-inset-top))" }}
            >
              <h3 id="menu-form-title" className="text-lg font-bold text-gray-900 dark:text-gray-100">
                {editingItem ? "Edit Menu" : "Tambah Menu Baru"}
              </h3>
            </div>

            {/* Yang menggulir div, bukan fieldset: isi fieldset tembus ke belakang
                tombol Simpan saat tinggi form dibatasi layar. */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
            <fieldset disabled={isSaving} className="min-w-0 px-5 sm:px-6 py-5 space-y-4">
              {!editingItem && (
                <p className="text-sm text-gray-700 dark:text-gray-300">
                  Cukup isi nama, harga, dan kategori. Sisanya boleh menyusul.
                </p>
              )}

              <Field id="menu-name" label="Nama menu" error={fieldErrors.name}>
                <input
                  id="menu-name"
                  type="text"
                  autoComplete="off"
                  placeholder="Contoh: Nasi Goreng"
                  value={newItem.name}
                  onChange={(e) => updateItem({ name: e.target.value })}
                  aria-invalid={!!fieldErrors.name || undefined}
                  aria-describedby={fieldErrors.name ? "menu-name-note" : undefined}
                  className={inputClass(!!fieldErrors.name)}
                />
              </Field>

              {/* Produk polos vs produk dengan pilihan (varian) */}
              {allowVariants && (
                <label className="flex items-center gap-3 p-3.5 rounded-xl border border-gray-200 dark:border-white/10 bg-white dark:bg-white/5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!!newItem.hasVariants}
                    onChange={(e) => updateItem({ hasVariants: e.target.checked })}
                    className="w-5 h-5 accent-orange-700 cursor-pointer"
                  />
                  <span className="flex-1">
                    <span className="block text-sm font-bold text-gray-900 dark:text-gray-100">Harganya lebih dari satu</span>
                    <span className="block text-xs text-gray-600 dark:text-gray-400 mt-0.5">
                      Misal Frozen/Goreng atau Isi 3/Isi 5
                    </span>
                  </span>
                </label>
              )}

              {newItem.hasVariants ? (
                <Field id="menu-variant-0" label="Pilihan dan harganya" error={fieldErrors.variants}>
                  <div className="space-y-2">
                    {newItem.variants.map((variant, idx) => {
                      const change = (changes) =>
                        updateItem({ variants: newItem.variants.map((v, i) => (i === idx ? { ...v, ...changes } : v)) });
                      const isUnused = !variant.label.trim() && !variant.price;
                      const incomplete =
                        !!fieldErrors.variants && (!isUnused || newItem.variants.every((v) => !v.label.trim() && !v.price));
                      return (
                        <div key={idx} className="flex gap-2">
                          <input
                            id={`menu-variant-${idx}`}
                            type="text"
                            autoComplete="off"
                            aria-label={`Nama pilihan ${idx + 1}`}
                            placeholder="Frozen"
                            value={variant.label}
                            onChange={(e) => change({ label: e.target.value })}
                            aria-invalid={(incomplete && !variant.label.trim()) || undefined}
                            className={`${inputClass(incomplete && !variant.label.trim())} flex-1 min-w-0`}
                          />
                          <div className="w-32 sm:w-36 shrink-0">
                            <PriceInput
                              aria-label={`Harga pilihan ${idx + 1}`}
                              value={variant.price}
                              onChange={(price) => change({ price })}
                              hasError={incomplete && !(Number(variant.price) >= MIN_LIKELY_PRICE)}
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              const updated = newItem.variants.filter((_, i) => i !== idx);
                              updateItem({ variants: updated.length ? updated : [{ label: "", price: "" }] });
                            }}
                          className="w-11 shrink-0 py-3 bg-gray-100 dark:bg-white/5 text-gray-600 dark:text-gray-400 rounded-xl border border-gray-200 dark:border-white/10 hover:bg-red-50 dark:hover:bg-red-500/10 hover:text-red-500 dark:hover:text-red-400 hover:border-red-100 dark:hover:border-red-500/20 transition-all text-sm font-bold"
                            aria-label={`Hapus pilihan ${idx + 1}`}
                          >
                            ✕
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => updateItem({ variants: [...newItem.variants, { label: "", price: "" }] })}
                    className="mt-1 h-11 text-sm font-bold text-orange-700 dark:text-orange-400 hover:underline"
                  >
                    + Tambah pilihan
                  </button>
                </Field>
              ) : (
                <Field id="menu-price" label="Harga" error={fieldErrors.price}>
                  <PriceInput
                    id="menu-price"
                    value={newItem.price}
                    onChange={(price) => updateItem({ price })}
                    hasError={!!fieldErrors.price}
                    aria-describedby={fieldErrors.price ? "menu-price-note" : undefined}
                  />
                </Field>
              )}

              <Field
                id="menu-category"
                label="Kategori"
                optional={allowNoCategory}
                error={fieldErrors.category}
                hint={isInNewCategory && "Tampil paling atas di halaman menu, dengan label “Baru” di foto."}
              >
                {showNewCategoryInput ? (
                  <div className="flex gap-2">
                    <input
                      id="menu-category"
                      type="text"
                      autoComplete="off"
                      autoFocus
                      placeholder="Nama kategori baru"
                      value={newItem.category}
                      onChange={(e) => updateItem({ category: e.target.value })}
                      aria-invalid={!!fieldErrors.category || undefined}
                      aria-describedby={fieldErrors.category || isInNewCategory ? "menu-category-note" : undefined}
                      className={`${inputClass(!!fieldErrors.category)} flex-1 min-w-0`}
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setShowNewCategoryInput(false);
                        updateItem({ category: initialItem.category });
                      }}
                      className="h-[50px] px-4 shrink-0 rounded-xl text-sm font-bold border border-gray-300 dark:border-white/20 text-gray-800 dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-white/5"
                    >
                      Batal baru
                    </button>
                  </div>
                ) : (
                  /* <select> asli: HP menampilkan pemilih besar yang sudah dikenal. */
                  <div className="relative">
                    <select
                      id="menu-category"
                      value={newItem.category}
                      onChange={(e) => {
                        const isNewOption = e.target.value === NEW_CATEGORY_OPTION;
                        setShowNewCategoryInput(isNewOption);
                        updateItem({
                        category: isNewOption ? "" : e.target.value,
                        // Dipindah keluar dari "New Menu" = sudah tidak baru lagi.
                        ...(isInNewCategory && { isNew: false }),
                      });
                      }}
                      aria-invalid={!!fieldErrors.category || undefined}
                      aria-describedby={fieldErrors.category || isInNewCategory ? "menu-category-note" : undefined}
                      className={`${inputClass(!!fieldErrors.category)} appearance-none pr-11 truncate cursor-pointer`}
                    >
                      <option value="" disabled={!allowNoCategory}>
                        {allowNoCategory ? "Tidak Ada Kategori" : "Pilih kategori"}
                      </option>
                      {availableCategories.map((cat) => <option key={cat} value={cat}>{cat}</option>)}
                      <option value={NEW_CATEGORY_OPTION}>+ Kategori baru…</option>
                    </select>
                    <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"
                      className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-gray-600 dark:text-gray-400">
                      <polyline points="6 9 12 15 18 9" />
                    </svg>
                  </div>
                )}
              </Field>

              <PhotoField value={newItem.image} onChange={(link) => updateItem({ image: driveImageUrl(link, 1000) })} />

              <Field
                id="menu-description"
                label="Keterangan"
                optional
                hint="Tulis porsi di dalam kurung paling akhir, misalnya (10 Tusuk), supaya tampil di kartu menu."
              >
                <textarea
                  id="menu-description"
                  rows="2"
                  placeholder="Contoh: Sate ayam bumbu manis (10 Tusuk)"
                  value={newItem.description}
                  onChange={(e) => updateItem({ description: e.target.value })}
                  aria-describedby="menu-description-note"
                  className={`${inputClass(false)} resize-none [field-sizing:content] min-h-[76px] max-h-60`}
                />
              </Field>

              <label
                className={`flex items-center gap-3 p-4 rounded-xl border cursor-pointer transition-colors
                  ${newItem.isBestSeller
                    ? "border-orange-700 dark:border-orange-400 bg-orange-50 dark:bg-orange-500/10"
                    : "border-gray-200 dark:border-white/10 bg-white dark:bg-white/5"}`}
              >
                <input
                  type="checkbox"
                  checked={!!newItem.isBestSeller}
                  onChange={(e) => updateItem({ isBestSeller: e.target.checked })}
                  className="w-5 h-5 accent-orange-700 cursor-pointer"
                />
                <span className="flex-1">
                  <span className="block text-sm font-bold text-gray-900 dark:text-gray-100">Menu terlaris</span>
                  <span className="block text-xs text-gray-600 dark:text-gray-400 mt-0.5">
                    Diberi label &ldquo;Terlaris&rdquo; dan tampil paling atas di kategorinya
                  </span>
                </span>
              </label>

              {/* Hapus sengaja jauh dari tombol Simpan. */}
              {editingItem && userRole !== "staff" && (
                <div className="pt-4 border-t border-gray-100 dark:border-white/10">
                  <button
                    type="button"
                    onClick={handleDelete}
                    className="h-11 px-4 text-sm font-semibold rounded-xl border border-red-200 dark:border-red-500/30 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10 transition-colors"
                  >
                    Hapus menu ini
                  </button>
                </div>
              )}
            </fieldset>
            </div>

            {/* Action Buttons */}
            <div
              className="shrink-0 px-5 sm:px-6 pt-3 border-t border-gray-100 dark:border-white/10"
              style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
            >
              {formError && (
                <p role="alert" className="mb-3 text-sm font-semibold text-red-700 dark:text-red-400">
                  {formError}
                </p>
              )}
              <div className="flex gap-3">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="flex-1 h-12 text-sm font-bold rounded-xl text-white bg-orange-700 hover:bg-orange-800
                             disabled:bg-gray-600 disabled:cursor-wait transition-all duration-200 active:scale-[0.98]"
                >
                  {isSaving ? "Menyimpan…" : editingItem ? "Simpan Perubahan" : "Simpan Menu"}
                </button>
                <button
                  type="button"
                  onClick={requestClose}
                  className="h-12 px-5 text-sm font-semibold rounded-xl
                             border border-gray-200 dark:border-white/10 text-gray-600 dark:text-gray-300
                             hover:bg-gray-50 dark:hover:bg-white/5 transition-all"
                >
                  Batal
                </button>
              </div>
            </div>
          </form>
        </div>,
        document.body,
      )}

      {/* Kabar hasil simpan. Wadahnya selalu ada supaya pembaca layar
          mengumumkan isinya saat muncul. */}
      {createPortal(
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-0 bottom-0 z-[70] flex justify-center px-4 pointer-events-none"
          style={{ paddingBottom: "max(1.5rem, calc(env(safe-area-inset-bottom) + 0.5rem))" }}
        >
          {toast && (
            <div
              className={`max-w-sm px-5 py-3 rounded-2xl text-sm font-bold text-white shadow-2xl animate-fadeIn
                ${toast.isError ? "bg-red-700" : "bg-emerald-700"}`}
            >
              {toast.text}
            </div>
          )}
        </div>,
        document.body,
      )}

      {/* ═══════════ ITEMS LIST ═══════════ */}
      <div className="p-5 sm:p-6">
        {items.length === 0 ? (
          <div className="text-center py-16">
            <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-gray-50 dark:bg-white/5 mb-4">
              <span className="text-3xl">🍽️</span>
            </div>
            <p className="text-sm font-semibold text-gray-600 dark:text-gray-400">Belum ada menu</p>
            <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">Tambahkan item pertama Anda!</p>
          </div>
        ) : (
          <>
            <p className="text-xs text-gray-600 dark:text-gray-400 font-medium mb-3">
              {filteredItems.length === 0
                ? "Tidak ada menu yang cocok"
                : `Menampilkan ${pageStart + 1}-${Math.min(pageStart + PAGE_SIZE, filteredItems.length)} dari ${filteredItems.length} item${selectedCategory !== "Semua" ? ` di kategori ${selectedCategory}` : ""}`}
            </p>
            <div className="space-y-2.5">
            {filteredItems.length === 0 && (
              <div className="text-center py-10">
                <p className="text-sm text-gray-600 dark:text-gray-400">
                  {searchQuery
                    ? <>Tidak ada menu yang cocok dengan &ldquo;{searchQuery}&rdquo;</>
                    : "Tidak ada menu di kategori ini"}
                </p>
              </div>
            )}
            {pagedItems.map((item) => (
              <div
                key={item.id}
                onClick={() => setSelectedItem(item)}
                className={`group flex flex-wrap sm:flex-nowrap items-center gap-x-3.5 gap-y-2.5 p-3.5 rounded-2xl border cursor-pointer
                            transition-all duration-200
                            ${item.isSoldOut
                              ? "bg-gray-50 dark:bg-white/[0.02] border-gray-200 dark:border-white/5"
                              : "bg-white/60 dark:bg-white/[0.03] border-gray-100/80 dark:border-white/10 hover:shadow-md"
                            }`}
              >
                {/* Image */}
                <div className={`w-14 h-14 rounded-xl overflow-hidden relative flex-shrink-0 bg-gray-100 dark:bg-white/5 ring-1 ring-gray-200/60 dark:ring-white/10 transition-all ${item.isSoldOut ? "opacity-50 grayscale" : ""}`}>
                  {item.image && !imageErrors[item.id] && (item.image.startsWith("/") || item.image.startsWith("http")) ? (
                    <Image
                      src={driveImageUrl(item.image, 180)}
                      alt={item.name}
                      fill
                      className="object-cover"
                      sizes="56px"
                      onError={() => handleImageError(item.id)}
                    />
                  ) : (
                    <div className="absolute inset-0 bg-gray-100 dark:bg-white/5 flex items-center justify-center">
                      <span className="text-lg opacity-40">🖼️</span>
                    </div>
                  )}
                </div>

                {/* Info */}
                <div className="flex-1 min-w-0">
                  <p className="text-[15px] font-bold text-gray-900 dark:text-gray-100 leading-tight line-clamp-2" title={item.name}>
                    {item.name}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 mt-1">
                    {item.category && (
                      <span className="text-xs text-gray-600 dark:text-gray-400 font-medium truncate" title={item.category}>
                        {item.category}
                      </span>
                    )}
                    {item.isNew && !item.isSoldOut && (
                      <span className="text-xs font-bold text-orange-800 dark:text-orange-300 bg-orange-100 dark:bg-orange-500/15 px-1.5 rounded-md">
                        Baru
                      </span>
                    )}
                    {item.isBestSeller && !item.isSoldOut && (
                      <span className="text-xs font-bold text-amber-800 dark:text-amber-300 bg-amber-100 dark:bg-amber-500/15 px-1.5 rounded-md">
                        Terlaris
                      </span>
                    )}
                  </div>
                  {(() => {
                    const itemVariants = getItemVariants(item);
                    if (itemVariants.length > 0) {
                      const range = getVariantPriceRange(itemVariants);
                      return (
                        <span className="block text-sm font-bold text-orange-700 dark:text-orange-400 mt-1">
                          Mulai Rp {range.min.toLocaleString("id-ID")} · {itemVariants.length} varian
                        </span>
                      );
                    }
                    return (
                      <span className="block text-sm font-bold text-orange-700 dark:text-orange-400 mt-1">
                        Rp {Number(item.price || 0).toLocaleString("id-ID")}
                      </span>
                    );
                  })()}
                </div>

                {/* Actions */}
                <div className="w-full sm:w-auto flex items-center justify-between gap-2 flex-shrink-0" onClick={(e) => e.stopPropagation()}>
                  {/* Saklar stok: nyala = tersedia */}
                  <button
                    type="button"
                    role="switch"
                    aria-checked={!item.isSoldOut}
                    aria-label={`${item.name}: ${item.isSoldOut ? "Habis" : "Tersedia"}`}
                    aria-busy={!!pendingStock[item.id]}
                    aria-disabled={!!pendingStock[item.id]}
                    onClick={() => handleToggleStock(item)}
                    className={`h-11 pr-2 inline-flex items-center gap-2 rounded-xl text-[13px] font-bold
                      ${pendingStock[item.id]
                        ? "cursor-wait text-gray-600 dark:text-gray-400"
                        : item.isSoldOut
                          ? "text-red-700 dark:text-red-400"
                          : "text-emerald-700 dark:text-emerald-400"
                      }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`relative w-10 h-6 rounded-full transition-colors duration-200
                        ${item.isSoldOut ? "bg-gray-500" : "bg-emerald-600"}
                        ${pendingStock[item.id] ? "animate-pulse" : ""}`}
                    >
                      <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform duration-200 ${item.isSoldOut ? "" : "translate-x-4"}`} />
                    </span>
                    <span className="min-w-[76px] text-left">
                      {pendingStock[item.id] ? "Mengubah…" : item.isSoldOut ? "Habis" : "Tersedia"}
                    </span>
                  </button>

                  {/* Edit */}
                  <button
                    type="button"
                    onClick={() => openForm(item)}
                    aria-label={`Edit ${item.name}`}
                    className="h-11 px-5 text-sm font-bold text-gray-800 dark:text-gray-100 rounded-xl
                               border border-gray-300 dark:border-white/20 hover:bg-gray-50 dark:hover:bg-white/10 transition-colors"
                  >
                    Edit
                  </button>
                </div>
              </div>
            ))}
            </div>

            {/* Pagination — pola kompak "‹ Halaman X dari Y ›" supaya tetap muat
                di layar sempit walau jumlah menu tumbuh jadi ratusan item. */}
            {totalPages > 1 && (
              <div className="mt-5 pt-4 border-t border-gray-100/80 dark:border-white/10 flex items-center justify-center gap-4">
                <button
                  type="button"
                  onClick={() => setCurrentPage(Math.max(1, safePage - 1))}
                  disabled={safePage === 1}
                  className="w-11 h-11 flex items-center justify-center rounded-xl border border-gray-200 dark:border-white/10 text-gray-700 dark:text-gray-300 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-gray-50 dark:hover:bg-white/5 hover:border-gray-300 dark:hover:border-white/20 transition-all"
                  aria-label="Halaman sebelumnya"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                </button>
                <span className="text-xs font-bold text-gray-600 dark:text-gray-300 min-w-[110px] text-center">
                  Halaman {safePage} dari {totalPages}
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentPage(Math.min(totalPages, safePage + 1))}
                  disabled={safePage === totalPages}
                  className="w-11 h-11 flex items-center justify-center rounded-xl border border-gray-200 dark:border-white/10 text-gray-700 dark:text-gray-300 disabled:opacity-30 disabled:cursor-not-allowed hover:bg-gray-50 dark:hover:bg-white/5 hover:border-gray-300 dark:hover:border-white/20 transition-all"
                  aria-label="Halaman berikutnya"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round">
                    <path d="m9 18 6-6-6-6" />
                  </svg>
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* ═══════════ DETAIL MODAL ═══════════ */}
      {selectedItem && createPortal(
        <div
          className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-sm flex items-center justify-center px-4 animate-fadeIn"
          onClick={() => setSelectedItem(null)}
        >
          <div
            className="bg-white dark:bg-[#141414] rounded-3xl max-w-sm w-full overflow-hidden shadow-2xl relative"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Close */}
            <button
              onClick={() => setSelectedItem(null)}
              aria-label="Tutup"
              className="absolute top-3 right-3 z-10 w-11 h-11 flex items-center justify-center rounded-full
                         bg-white/90 dark:bg-black/50 backdrop-blur text-gray-600 dark:text-gray-300 border border-gray-200/60 dark:border-white/10
                         shadow-md hover:bg-gray-100 dark:hover:bg-black/70 active:scale-95 transition-all text-sm"
            >
              ✕
            </button>

            {/* Image */}
            <div className="w-full h-48 bg-gradient-to-br from-gray-100 to-gray-50 dark:from-white/10 dark:to-white/5 relative overflow-hidden">
              {selectedItem.image && !imageErrors[selectedItem.id] && (selectedItem.image.startsWith("/") || selectedItem.image.startsWith("http")) ? (
                <Image
                  src={driveImageUrl(selectedItem.image, 800)}
                  alt={selectedItem.name}
                  fill
                  className="object-cover"
                  onError={() => handleImageError(selectedItem.id)}
                />
              ) : (
                <div className="flex items-center justify-center h-full w-full">
                  <span className="text-5xl opacity-20">🖼️</span>
                </div>
              )}
            </div>

            {/* Content */}
            <div className="p-5">
              <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100 leading-tight">{selectedItem.name}</h3>

              <div className="flex items-center gap-2 mt-2">
                {getItemVariants(selectedItem).length === 0 && (
                  <span className="text-base font-bold text-orange-700 dark:text-orange-400">
                    Rp {Number(selectedItem.price || 0).toLocaleString("id-ID")}
                  </span>
                )}
                {selectedItem.category && (
                  <span className="text-xs bg-gray-100 dark:bg-white/10 px-2.5 py-1 rounded-full text-gray-600 dark:text-gray-300 font-medium">
                    {selectedItem.category}
                  </span>
                )}
              </div>

              {getItemVariants(selectedItem).length > 0 && (
                <div className="flex flex-wrap gap-2 mt-3">
                  {getItemVariants(selectedItem).map((v, i) => (
                    <span
                      key={`${v.label}-${i}`}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-700 dark:text-gray-200 bg-gray-50 dark:bg-white/5 border border-gray-100 dark:border-white/10 px-2.5 py-1.5 rounded-lg"
                    >
                      {v.label}
                      <span className="text-orange-700 dark:text-orange-400">Rp {Number(v.price).toLocaleString("id-ID")}</span>
                    </span>
                  ))}
                </div>
              )}

              {selectedItem.description && (
                <p className="mt-3 text-sm text-gray-600 dark:text-gray-400 leading-relaxed">
                  {selectedItem.description}
                </p>
              )}

              <button
                onClick={() => setSelectedItem(null)}
                className="w-full mt-5 h-11 text-sm font-semibold rounded-xl bg-gray-100 dark:bg-white/10 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-white/20 transition-all"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
