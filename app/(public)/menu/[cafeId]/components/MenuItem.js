'use client';

import { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { highlightParts } from '@/lib/menuSearch';
import { menuImageSrc } from '@/lib/driveImage';
import { getItemVariants, getVariantPriceRange } from '@/lib/variants';
import { useBackClose } from '@/lib/useBackClose';

// Keterangan di dalam "(...)" paling belakang dipisah dari teks utamanya.
// Deskripsi: "Disajikan dengan ... (Paha 10 Tusuk)" -> porsi tampil duluan.
// Nama: "Taichan Bakar Paha (BAPA)" -> nama jelas besar, kode di baris kecil.
const splitTrailingNote = (value) => {
    const text = String(value ?? "").trim();
    const match = text.match(/^(.+?)\s*\(([^)]+)\)$/s);
    return match ? { main: match[1], note: match[2].trim() } : { main: text, note: null };
};

// Menyorot kata yang benar-benar diketik pengguna, supaya jelas kenapa sebuah
// item muncul di hasil pencarian.
const Highlight = ({ text, tokens }) => {
    if (!tokens || tokens.length === 0) return text;
    return highlightParts(text, tokens).map((part, i) =>
        part.match ? (
            <mark key={i} className="bg-amber-100 dark:bg-amber-400/25 text-inherit rounded px-0.5">
                {part.text}
            </mark>
        ) : (
            <span key={i}>{part.text}</span>
        ),
    );
};

// Menu yang habis tidak dipromosikan sebagai terlaris.
export const isTopSeller = (item) => Boolean(item.isBestSeller && !item.isSoldOut);

// Label menempel di sudut foto supaya sesedikit mungkin menutupi makanannya.
// "Terlaris" memakai warna restoran, "Baru" netral — dua arti, dua tampilan.
const CardBadge = ({ topSeller }) => (
    <span
        className={`absolute top-0 left-0 rounded-br-xl px-2 py-1 text-[11px] font-bold leading-none
            ${topSeller ? "bg-brand text-white" : "bg-white/95 text-gray-900"}`}
    >
        {topSeller ? "Terlaris" : "Baru"}
    </span>
);

// Kartu tanpa petunjuk tidak terbaca sebagai sesuatu yang bisa diketuk. Ini hanya
// tulisan, bukan tombol: seluruh kartunya sudah jadi tombol.
const DetailHint = () => (
    <span className="inline-flex items-center gap-1 text-[12px] font-bold leading-5 whitespace-nowrap text-brand dark:text-gray-200">
        Lihat detail
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="transition-transform duration-200 group-hover:translate-x-0.5">
            <polyline points="9 6 15 12 9 18" />
        </svg>
    </span>
);

const shimmer =
    "bg-[length:800px_100%] bg-[linear-gradient(90deg,rgba(0,0,0,0.04)_25%,rgba(0,0,0,0.08)_37%,rgba(0,0,0,0.04)_63%)] dark:bg-[linear-gradient(90deg,rgba(255,255,255,0.04)_25%,rgba(255,255,255,0.09)_37%,rgba(255,255,255,0.04)_63%)] animate-shimmer";

export default function MenuItem({ item, isGrid = true, searchTokens = [], priority = false }) {
    const [imageError, setImageError] = useState(false);
    const [imageLoaded, setImageLoaded] = useState(false);
    const [modalImageLoaded, setModalImageLoaded] = useState(false);
    const [showModal, openModal, closeModal] = useBackClose();
    const [mounted, setMounted] = useState(false);

    // URL kartu dan URL modal dihitung sekali dan dipakai konsisten: yang sama
    // persis dipakai ulang sebagai placeholder di modal, jadi dijamin cache hit.
    const thumbSrc = menuImageSrc(item.image, isGrid ? "grid" : "list");
    const detailSrc = menuImageSrc(item.image, "detail");

    // <img> yang selesai dimuat SEBELUM React sempat memasang handler-nya tidak
    // akan pernah mengirim onLoad — dan itu kasus yang lazim, bukan langka:
    // gambar eager biasanya sudah tuntas saat hydration berjalan. Akibatnya
    // `imageLoaded` tertahan false dan kelas opacity-0 membuat gambar yang
    // sebenarnya sudah terunduh utuh tampak sebagai kotak kosong selamanya.
    // next/image menangani ini diam-diam di dalam; begitu kita pakai <img>
    // biasa demi URL yang deterministik, pemeriksaannya harus dilakukan sendiri.
    const thumbRef = useCallback((node) => {
        if (node && node.complete && node.naturalWidth > 0) setImageLoaded(true);
    }, []);
    const detailRef = useCallback((node) => {
        if (node && node.complete && node.naturalWidth > 0) setModalImageLoaded(true);
    }, []);

    // Gambar modal mulai diunduh saat pengguna menyentuh/menyorot kartu, bukan
    // saat modal selesai dipasang. Jeda pointerdown → paint modal biasanya
    // 150-300ms, dan itu head start gratis untuk request yang paling lambat.
    const prefetchDetail = () => {
        if (!detailSrc || imageError || typeof window === "undefined") return;
        const img = new window.Image();
        img.decoding = "async";
        img.src = detailSrc;
    };
    const unit = item.unit || null;
    // Item bisa masuk lebih dulu tanpa harga (mis. rilis menu baru yang
    // harganya belum final). "Rp 0" akan terbaca sebagai gratis, jadi harga
    // kosong ditampilkan sebagai label netral.
    const priceNumber = Number(item.price);
    const hasPrice = Number.isFinite(priceNumber) && priceNumber > 0;
    const hasImage = !imageError && item.image && String(item.image).trim() !== "";
    const { main: title, note: nameNote } = splitTrailingNote(item.name);
    const { main: descMain, note: descTag } = splitTrailingNote(item.description);
    // "Cireng (Isi 8)" sering punya deskripsi "Cireng (Isi 8)" juga — jangan diulang.
    const details = [nameNote, descTag]
        .filter((d, i, all) => d && all.findIndex((o) => o?.toLowerCase() === d.toLowerCase()) === i)
        .join(" · ");
    const summary = descMain.toLowerCase() === title.toLowerCase() ? "" : descMain;

    // Produk dengan pilihan (mis. Frozen/Goreng): kartu menampilkan harga
    // termurah ("Mulai Rp ..."), modal menampilkan harga varian yang dipilih.
    const variants = getItemVariants(item);
    const hasVariants = variants.length > 0;
    const [selectedVariantIndex, setSelectedVariantIndex] = useState(0);
    const priceRange = hasVariants ? getVariantPriceRange(variants) : null;
    const selectedVariant = hasVariants ? (variants[selectedVariantIndex] || variants[0]) : null;

    const cardPriceNumber = hasVariants ? priceRange.min : priceNumber;
    const cardHasPrice = hasVariants ? priceRange.min != null : hasPrice;

    const modalPriceNumber = hasVariants ? Number(selectedVariant.price) : priceNumber;
    const modalHasPrice = hasVariants
        ? Number.isFinite(modalPriceNumber) && modalPriceNumber > 0
        : hasPrice;

    useEffect(() => { setMounted(true); }, []);

    useEffect(() => {
        if (showModal) {
            document.body.style.overflow = 'hidden';
        } else {
            document.body.style.overflow = '';
        }
        return () => { document.body.style.overflow = ''; };
    }, [showModal]);

    // Accessibility: Close on ESC key
    useEffect(() => {
        const handleKeyDown = (e) => {
            if (e.key === 'Escape') closeModal();
        };
        if (showModal) window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [showModal, closeModal]);

    const modalContent = (
        <>
            <style>{`
                @keyframes fade-in {
                    from { opacity: 0; }
                    to { opacity: 1; }
                }
                @keyframes slide-up {
                    from { opacity: 0; transform: translateY(20px); }
                    to { opacity: 1; transform: translateY(0); }
                }
                @keyframes scale-in {
                    from { opacity: 0; transform: scale(0.95); }
                    to { opacity: 1; transform: scale(1); }
                }
                .modal-anim {
                    animation: slide-up 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards;
                }
                @media (min-width: 640px) {
                    .modal-anim {
                        animation: scale-in 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards;
                    }
                }
            `}</style>

            {/* OVERLAY BACKDROP */}
            <div
                className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
                style={{ animation: 'fade-in 0.2s ease-out' }}
                onClick={closeModal}
            >
                {/* MODAL CONTAINER */}
                <div
                    className="modal-anim relative flex flex-col bg-white dark:bg-[#141414] rounded-[24px] overflow-hidden shadow-2xl w-full max-w-[420px] sm:max-w-[460px] md:max-w-[520px]"
                    style={{ maxHeight: '90vh' }}
                    onClick={(e) => e.stopPropagation()}
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="modal-title"
                    tabIndex="-1"
                >
                    {/* SCROLLABLE BODY — min-h-0 is required so this flex child can actually shrink and scroll instead of pushing content (like the description) out past maxHeight */}
                    <div className="flex-1 min-h-0 overflow-y-auto w-full flex flex-col">

                        {/* Image */}
                        <div className="relative w-full aspect-[16/9] bg-gray-100 dark:bg-white/5 shrink-0 overflow-hidden">
                            {hasImage ? (
                                <>
                                    {/* Placeholder = thumbnail yang BARU SAJA diunduh kartu.
                                        Sudah ada di cache browser, jadi tampil di frame pertama
                                        modal — pengguna langsung melihat fotonya, bukan shimmer,
                                        lalu menajam saat versi besar tiba. */}
                                    {!modalImageLoaded && thumbSrc && (
                                        <img
                                            src={thumbSrc}
                                            alt=""
                                            aria-hidden="true"
                                            className="absolute inset-0 w-full h-full object-cover rounded-t-[24px] blur-[6px] scale-105"
                                        />
                                    )}
                                    <img
                                        ref={detailRef}
                                        src={detailSrc}
                                        alt={item.name}
                                        decoding="async"
                                        /* Modal dibuka atas permintaan eksplisit: request-nya harus
                                           menyalip antrean thumbnail lazy yang masih jalan. */
                                        fetchPriority="high"
                                        onLoad={() => setModalImageLoaded(true)}
                                        onError={() => setImageError(true)}
                                        className={`absolute inset-0 w-full h-full object-cover rounded-t-[24px] transition-opacity duration-300 ${modalImageLoaded ? 'opacity-100' : 'opacity-0'}`}
                                    />
                                </>
                            ) : (
                                <div className="w-full h-full flex items-center justify-center bg-gray-100 dark:bg-white/5 rounded-t-[24px]">
                                    <span className="text-4xl opacity-20">🍽️</span>
                                </div>
                            )}

                        </div>

                        {/* Content Area */}
                        <div className="p-6 flex-1 flex flex-col">
                            {/* Title & Price */}
                            <div className="flex flex-col gap-3 mb-6">
                                <h2 id="modal-title" className="text-[24px] sm:text-[28px] font-bold text-gray-900 dark:text-gray-100 leading-tight">
                                    <Highlight text={title} tokens={searchTokens} />
                                </h2>
                                <div className="flex flex-wrap items-center gap-2">
                                    {modalHasPrice ? (
                                        <span className="text-[20px] font-black tracking-tight text-gray-900 dark:text-gray-100">
                                            Rp {modalPriceNumber.toLocaleString("id-ID")}
                                        </span>
                                    ) : (
                                        <span className="inline-flex w-auto rounded-xl bg-gray-100 dark:bg-white/10 px-3 py-1.5 text-sm font-bold text-gray-500 dark:text-gray-400">
                                            Tanya Barista
                                        </span>
                                    )}
                                    {item.isNew && (
                                        <span className="inline-flex items-center gap-1.5 rounded-xl bg-gray-900 dark:bg-white px-2.5 py-1.5 text-[10px] font-black uppercase tracking-[0.12em] text-white dark:text-gray-900">
                                            Menu Baru
                                        </span>
                                    )}
                                    {unit && (
                                        <span className="text-[11px] font-bold text-gray-400 dark:text-gray-500 uppercase tracking-widest bg-gray-50 dark:bg-white/5 px-2.5 py-1.5 rounded-lg">
                                            Per {unit}
                                        </span>
                                    )}
                                </div>
                                {hasVariants && (
                                    <div className="flex flex-wrap gap-2" role="group" aria-label="Pilih varian">
                                        {variants.map((v, i) => (
                                            <button
                                                key={`${v.label}-${i}`}
                                                type="button"
                                                onClick={() => setSelectedVariantIndex(i)}
                                                className={`px-3 py-1.5 rounded-xl text-sm font-bold border transition-all active:scale-95
                                                    ${i === selectedVariantIndex
                                                        ? 'bg-gray-900 dark:bg-white text-white dark:text-gray-900 border-gray-900 dark:border-white'
                                                        : 'bg-white dark:bg-white/5 text-gray-600 dark:text-gray-300 border-gray-200 dark:border-white/10 hover:border-gray-400 dark:hover:border-white/30'
                                                    }`}
                                            >
                                                {v.label}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* Divider */}
                            <div className="w-full h-px bg-gray-100 dark:bg-white/10 mb-6 shrink-0" />

                            {/* Description */}
                            {item.description ? (
                                <div className="mb-2">
                                    {details && (
                                        <span className="block mb-1.5 text-[15px] font-bold text-gray-900 dark:text-gray-100">
                                            {details}
                                        </span>
                                    )}
                                    <p className="text-[16px] leading-[1.6] text-gray-600 dark:text-gray-400 break-words">
                                        {descMain}
                                    </p>
                                </div>
                            ) : (
                                <p className="text-[16px] leading-[1.6] text-gray-400 dark:text-gray-600 italic break-words mb-2">
                                    Deskripsi belum tersedia.
                                </p>
                            )}
                        </div>
                    </div>

                    {/* STICKY FOOTER BUTTON */}
                    <div
                        className="bg-white dark:bg-[#141414] border-t border-gray-100 dark:border-white/10 shrink-0"
                        style={{ padding: '16px', paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}
                    >
                        <button
                            onClick={closeModal}
                            className="w-full h-[56px] rounded-[16px] bg-gray-900 dark:bg-white dark:text-gray-900 text-white font-bold text-base transition-transform active:scale-[0.98]"
                        >
                            Tutup
                        </button>
                    </div>
                </div>
            </div>
        </>
    );

    // Satu penanda saja per kartu supaya fotonya tidak tertutup.
    const topSeller = isTopSeller(item);
    const showBadge = topSeller || (item.isNew && !item.isSoldOut);

    // Seluruh kartu adalah tombolnya; tidak ada tombol "Detail" terpisah.
    const cardProps = item.isSoldOut
        ? {}
        : {
            role: "button",
            tabIndex: 0,
            onClick: openModal,
            onKeyDown: (e) => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    openModal();
                }
            },
        };

    return (
        <>
            {isGrid ? (
                /* ═══ MENU ITEM GRID CARD ═══ */
                <div
                    {...cardProps}
                    onPointerEnter={prefetchDetail}
                    onPointerDown={prefetchDetail}
                    /* h-full: kartu harus mengisi tinggi baris grid, kalau tidak
                       kartu berjudul 1 baris berhenti lebih pendek dari tetangganya */
                    className={`relative flex flex-col h-full bg-white dark:bg-white/[0.03] rounded-2xl
                                shadow-[0_2px_10px_rgba(0,0,0,0.04)] border border-gray-100/80 dark:border-white/10
                                group transition-all duration-300 ease-out overflow-hidden
                                ${!item.isSoldOut
                                    ? 'cursor-pointer hover:shadow-[0_8px_25px_rgba(0,0,0,0.08)] hover:-translate-y-1'
                                    : 'opacity-60 cursor-not-allowed'
                                }`}
                >
                    {/* THUMBNAIL */}
                    <div className="w-full aspect-[4/3] flex-shrink-0 relative bg-gray-50 dark:bg-white/5 overflow-hidden">
                        {hasImage ? (
                            <>
                                {!imageLoaded && (
                                    <div className={`absolute inset-0 ${shimmer}`} />
                                )}
                                <img
                                    ref={thumbRef}
                                    src={thumbSrc}
                                    alt={item.name}
                                    decoding="async"
                                    loading={priority ? "eager" : "lazy"}
                                    fetchPriority={priority ? "high" : "low"}
                                    onLoad={() => setImageLoaded(true)}
                                    onError={() => setImageError(true)}
                                    className={`absolute inset-0 w-full h-full object-cover transition-all duration-500 ease-out group-hover:scale-105 ${imageLoaded ? 'opacity-100' : 'opacity-0'}`}
                                />
                            </>
                        ) : (
                            <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-gray-50 to-gray-100 dark:from-white/5 dark:to-white/10">
                                <span className="text-3xl opacity-20">🍽️</span>
                            </div>
                        )}
                        {showBadge && <CardBadge topSeller={topSeller} />}
                        {item.isSoldOut && (
                            <div className="absolute inset-0 bg-white/50 dark:bg-black/50 backdrop-blur-[2px] flex items-center justify-center">
                                <span className="bg-gray-900 dark:bg-white dark:text-gray-900 text-white text-[10px] font-black px-3 py-1.5 rounded-lg uppercase tracking-widest">
                                    Habis
                                </span>
                            </div>
                        )}
                    </div>

                    {/* CONTENT */}
                    <div className="p-3 flex flex-col flex-1 justify-between gap-2">
                        <div>
                            <h3 className="text-[14px] font-extrabold text-gray-900 dark:text-gray-100 leading-snug line-clamp-2">
                                <Highlight text={title} tokens={searchTokens} />
                            </h3>
                            {(details || summary) && (
                                <p className="mt-0.5 text-[12px] font-medium text-gray-600 dark:text-gray-400 leading-snug line-clamp-2">
                                    {details || summary}
                                </p>
                            )}
                        </div>

                        <div className="flex flex-col items-start gap-1">
                            {cardHasPrice ? (
                                <div className="flex flex-wrap items-baseline gap-x-1">
                                    {hasVariants && (
                                        <span className="text-[12px] font-medium text-gray-500 dark:text-gray-400">Mulai</span>
                                    )}
                                    <span className="text-[16px] font-black text-gray-900 dark:text-gray-100 tracking-tight">
                                        Rp {cardPriceNumber.toLocaleString("id-ID")}
                                    </span>
                                    {unit && (
                                        <span className="text-[12px] text-gray-500 dark:text-gray-400 font-medium">/{unit}</span>
                                    )}
                                </div>
                            ) : (
                                <span className="text-[12px] font-bold text-gray-500 dark:text-gray-400">
                                    Tanya Barista
                                </span>
                            )}
                            {!item.isSoldOut && <DetailHint />}
                        </div>
                    </div>
                </div>
            ) : (
                /* ═══ MENU ITEM LIST CARD ═══ */
                <div
                    {...cardProps}
                    onPointerEnter={prefetchDetail}
                    onPointerDown={prefetchDetail}
                    className={`relative flex gap-3 p-3 h-full bg-white dark:bg-white/[0.03] rounded-2xl
                                shadow-[0_2px_12px_rgba(0,0,0,0.04)] border border-gray-100/60 dark:border-white/10
                                group transition-all duration-300 ease-out
                                ${!item.isSoldOut
                                    ? 'cursor-pointer hover:shadow-[0_8px_30px_rgba(0,0,0,0.08)] hover:-translate-y-0.5 active:scale-[0.98]'
                                    : 'opacity-55 cursor-not-allowed'
                                }`}
                >
                    {/* THUMBNAIL */}
                    <div className="w-[88px] h-[88px] flex-shrink-0 relative bg-gray-50 dark:bg-white/5 rounded-2xl overflow-hidden">
                        {hasImage ? (
                            <>
                                {!imageLoaded && (
                                    <div className={`absolute inset-0 ${shimmer}`} />
                                )}
                                <img
                                    ref={thumbRef}
                                    src={thumbSrc}
                                    alt={item.name}
                                    width={88}
                                    height={88}
                                    decoding="async"
                                    loading={priority ? "eager" : "lazy"}
                                    fetchPriority={priority ? "high" : "low"}
                                    onLoad={() => setImageLoaded(true)}
                                    onError={() => setImageError(true)}
                                    className={`w-full h-full object-cover transition-all duration-500 ease-out group-hover:scale-105 ${imageLoaded ? 'opacity-100' : 'opacity-0'}`}
                                />
                            </>
                        ) : (
                            <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-gray-50 to-gray-100 dark:from-white/5 dark:to-white/10">
                                <span className="text-2xl opacity-20">🍽️</span>
                            </div>
                        )}
                        {showBadge && <CardBadge topSeller={topSeller} />}
                        {item.isSoldOut && (
                            <div className="absolute inset-0 bg-white/60 dark:bg-black/50 flex items-center justify-center">
                                <span className="bg-gray-900 dark:bg-white dark:text-gray-900 text-white text-[9px] font-black px-2.5 py-1 rounded-lg uppercase tracking-wider">
                                    Habis
                                </span>
                            </div>
                        )}
                    </div>

                    {/* CONTENT */}
                    <div className="flex-1 min-w-0 flex flex-col justify-between gap-1">
                        <div>
                            <h3 className="text-[15px] font-extrabold text-gray-900 dark:text-gray-100 leading-snug line-clamp-2">
                                <Highlight text={title} tokens={searchTokens} />
                            </h3>
                            {details && (
                                <p className="text-[13px] font-semibold text-gray-600 dark:text-gray-300 leading-snug line-clamp-2">
                                    {details}
                                </p>
                            )}
                            {summary && (
                                <p className="text-[12px] text-gray-500 dark:text-gray-400 leading-snug truncate">
                                    {summary}
                                </p>
                            )}
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-x-2">
                            {cardHasPrice ? (
                                <div className="flex items-baseline gap-1">
                                    {hasVariants && (
                                        <span className="text-[12px] font-medium text-gray-500 dark:text-gray-400">Mulai</span>
                                    )}
                                    <span className="text-[16px] font-black text-gray-900 dark:text-gray-100 tracking-tight">
                                        Rp {cardPriceNumber.toLocaleString("id-ID")}
                                    </span>
                                    {unit && (
                                        <span className="text-[12px] text-gray-500 dark:text-gray-400 font-medium">/{unit}</span>
                                    )}
                                </div>
                            ) : (
                                <span className="text-[12px] font-bold text-gray-500 dark:text-gray-400">
                                    Segera
                                </span>
                            )}
                            {!item.isSoldOut && <DetailHint />}
                        </div>
                    </div>
                </div>
            )}

            {mounted && showModal && createPortal(modalContent, document.body)}
        </>
    );
}
