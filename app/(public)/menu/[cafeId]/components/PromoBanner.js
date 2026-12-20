"use client";
import { useBackClose } from "@/lib/useBackClose";
import NextImage from "next/image";
import { driveImageUrl } from "@/lib/driveImage";


export default function PromoBanner() {
  const [isOpen, open, close] = useBackClose();
  // Read from .env and split into an array, supporting comma-separated URLs
  const rawUrls = process.env.NEXT_PUBLIC_ALL_MENU || "";
  const promoImages = rawUrls.split(",").map(url => driveImageUrl(url.trim(), 1000)).filter(url => url.length > 0);

  if (promoImages.length === 0) return null; // Don't show button if no images configured!

  return (
    <>
      <button
        onClick={open}
        aria-haspopup="dialog"
        className="h-11 px-3.5 inline-flex items-center gap-1.5 rounded-xl border border-gray-200 dark:border-white/10 bg-white dark:bg-white/5 text-[13px] font-bold text-gray-700 dark:text-gray-200 transition-colors active:scale-95"
      >
        Lihat Semua Menu 
      </button>

      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 animate-fadeIn p-4 sm:p-6"
          onClick={close}
        >
          <div
            className="relative w-full max-w-lg h-[85vh] bg-white dark:bg-[#141414] rounded-2xl overflow-hidden shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header / Close Button */}
            <div className="absolute top-2 right-2 z-10">
              <button
                onClick={close}
                aria-label="Tutup"
                className="w-11 h-11 bg-black/50 hover:bg-black/70 text-white rounded-full flex items-center justify-center transition-all active:scale-95 shadow-lg"
              >
                ✕
              </button>
            </div>

            {/* Scrollable Container */}
            <div 
              className="overflow-x-auto overflow-y-hidden w-full h-full bg-black flex flex-row snap-x snap-mandatory" 
              style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
            >
              {promoImages.map((imgSrc, idx) => (
                <div key={idx} className="w-full h-full flex-shrink-0 snap-center relative flex items-center justify-center">
                  <NextImage
                    src={imgSrc}
                    alt={`Promo Menu ${idx + 1}`}
                    fill
                    sizes="(max-width: 640px) 100vw, 512px"
                    quality={75}
                    loading={idx === 0 ? "eager" : "lazy"}
                    className="object-contain"
                  />
                </div>
              ))}
            </div>

            {/* Swipe Indicator */}
            {promoImages.length > 1 && (
              <div className="absolute bottom-6 left-0 right-0 text-center pointer-events-none z-10">
                <span className="bg-black/60 backdrop-blur text-white text-[10px] uppercase tracking-wider px-4 py-2 rounded-full font-bold shadow-lg border border-white/10">
                  Geser 👉
                </span>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
