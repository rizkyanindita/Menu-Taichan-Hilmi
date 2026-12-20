"use client";

import { useEffect, useRef, useState } from "react";

const TAB = "h-11 px-3.5 shrink-0 inline-flex items-center text-[13px] font-bold capitalize whitespace-nowrap";

/* Baris kategori yang menempel di bawah kolom cari. Tab aktif mengikuti bagian
   menu yang sedang dilihat dan selalu digeser ke tengah.

   Pil warnanya adalah salinan baris tab (putih di atas warna restoran) yang
   dipotong pas di tab aktif, jadi pil meluncur dan warna teksnya ikut berganti
   tepat di tepinya — tanpa menganimasikan ukuran elemen. */
export default function CategoryTabs({ tabs, active, visible, onPick }) {
  const scrollerRef = useRef(null);
  const rowRef = useRef(null);
  const [clip, setClip] = useState(null);

  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    const measure = () => {
      const tab = row.querySelector('[aria-current="true"]');
      if (!tab) return setClip(null);
      const right = row.offsetWidth - tab.offsetLeft - tab.offsetWidth;
      setClip(`inset(4px ${right}px 4px ${tab.offsetLeft}px round 10px)`);
      return tab;
    };
    const tab = measure();
    const scroller = scrollerRef.current;
    if (tab) {
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      scroller.scrollTo({
        left: row.offsetLeft + tab.offsetLeft + tab.offsetWidth / 2 - scroller.clientWidth / 2,
        behavior: reduceMotion ? "auto" : "smooth",
      });
    }
    // Lebar tab berubah saat font selesai dimuat.
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, [active, tabs]);

  return (
    /* Absolute, bukan baris biasa: kemunculannya tidak boleh mendorong menu. */
    <nav
      aria-label="Kategori menu"
      inert={!visible}
      className={`absolute top-full inset-x-0 bg-white dark:bg-[#121212] border-b border-gray-200/60 dark:border-white/10 shadow-[0_6px_12px_-8px_rgba(0,0,0,0.18)] transition-[opacity,transform,visibility] ease-out ${visible
        ? "opacity-100 translate-y-0 visible duration-200"
        : "opacity-0 -translate-y-2 invisible duration-150"}`}
    >
      <div
        ref={scrollerRef}
        className="relative max-w-2xl mx-auto overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [mask-image:linear-gradient(to_right,transparent,#000_16px,#000_calc(100%-32px),transparent)]"
      >
        <div className="w-max px-4 pb-1">
          <div ref={rowRef} className="relative flex">
            {tabs.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                onClick={() => onPick(id)}
                aria-current={id === active ? "true" : undefined}
                className={`${TAB} text-gray-600 dark:text-gray-300 rounded-[10px] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-current`}
              >
                {label}
              </button>
            ))}
            {clip && (
              <div
                aria-hidden="true"
                className="absolute inset-0 flex bg-brand text-white pointer-events-none transition-[clip-path] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]"
                style={{ clipPath: clip }}
              >
                {tabs.map(({ id, label }) => <span key={id} className={TAB}>{label}</span>)}
              </div>
            )}
          </div>
        </div>
      </div>
    </nav>
  );
}
