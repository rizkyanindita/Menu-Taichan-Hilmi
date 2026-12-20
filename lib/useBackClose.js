import { useCallback, useEffect, useRef, useState } from "react";

// Overlay (detail item, sheet kategori, poster) yang bisa ditutup dengan tombol
// Back HP. Tanpa ini, Back saat overlay terbuka langsung keluar dari menu.
//
// Membuka = menambah satu entri history; menutup lewat tombol apa pun = mundur
// satu entri. Jadi penutupan selalu lewat satu jalur (popstate) dan history
// tidak menumpuk.
//
// `canClose` (opsional) ditanya saat tombol Back ditekan; kalau hasilnya false,
// entri history dipasang lagi dan overlay tetap terbuka. close() dari kode tidak
// menanyakannya.
export function useBackClose(canClose) {
  const [isOpen, setIsOpen] = useState(false);
  const closing = useRef(false);
  const afterClose = useRef(null);
  const guard = useRef(canClose);

  useEffect(() => { guard.current = canClose; });

  useEffect(() => {
    if (!isOpen) return;
    const onPopState = () => {
      if (!closing.current && guard.current && !guard.current()) {
        window.history.pushState(null, "");
        return;
      }
      closing.current = false;
      setIsOpen(false);
      const callback = afterClose.current;
      afterClose.current = null;
      // Tunggu browser selesai memulihkan posisi scroll dulu, kalau tidak
      // scroll yang diminta callback akan ditimpa.
      if (callback) requestAnimationFrame(() => requestAnimationFrame(callback));
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [isOpen]);

  const open = useCallback(() => {
    if (isOpen) return;
    window.history.pushState(null, "");
    setIsOpen(true);
  }, [isOpen]);

  // `closing` mencegah ketukan ganda memanggil back() dua kali dan malah keluar
  // dari halaman menu.
  const close = useCallback((callback) => {
    if (!isOpen || closing.current) return;
    closing.current = true;
    afterClose.current = typeof callback === "function" ? callback : null;
    window.history.back();
  }, [isOpen]);

  return [isOpen, open, close];
}
