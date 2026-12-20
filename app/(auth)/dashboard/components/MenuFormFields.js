"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { isDriveUrl, menuImageSrc } from "@/lib/driveImage";

export const inputClass = (hasError) =>
  `w-full px-4 py-3 text-base text-gray-900 dark:text-gray-100 bg-white dark:bg-white/5 border rounded-xl
   focus:border-orange-600 focus:ring-2 focus:ring-orange-600/20
   outline-none transition-all duration-200 placeholder:text-gray-500 dark:placeholder:text-gray-400 font-medium
   ${hasError ? "border-red-600 dark:border-red-400" : "border-gray-200 dark:border-white/10"}`;

const secondaryButton =
  "h-[50px] px-4 shrink-0 rounded-xl text-sm font-bold border border-gray-300 dark:border-white/20 text-gray-800 dark:text-gray-100 hover:bg-gray-50 dark:hover:bg-white/5 active:scale-95 transition-all";

/* Judul + isian + pesan salah dalam satu paket, supaya pesannya selalu muncul
   tepat di bawah isian yang bermasalah. */
export function Field({ id, label, optional = false, error, hint, children }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-bold text-gray-900 dark:text-gray-100 mb-1.5">
        {label}
        {optional && <span className="font-medium text-gray-600 dark:text-gray-400"> (boleh kosong)</span>}
      </label>
      {children}
      {error ? (
        <p id={`${id}-note`} className="mt-1.5 text-sm font-semibold text-red-700 dark:text-red-400">{error}</p>
      ) : hint ? (
        <p id={`${id}-note`} className="mt-1.5 text-xs text-gray-600 dark:text-gray-400">{hint}</p>
      ) : null}
    </div>
  );
}

export const formatPrice = (value) =>
  value === "" || value == null ? "" : Number(value).toLocaleString("id-ID");

/* Harga dengan titik ribuan ("25.000") supaya salah nol langsung terlihat.
   `value` dan onChange tetap memakai angka polos ("25000"). */
export function PriceInput({ value, onChange, hasError, ...props }) {
  const ref = useRef(null);
  const digitsAfterCaret = useRef(null);
  const text = formatPrice(value);

  // Titiknya berpindah saat angka diketik; kursor dikembalikan ke angka semula.
  useLayoutEffect(() => {
    let left = digitsAfterCaret.current;
    if (left === null) return;
    digitsAfterCaret.current = null;
    let pos = text.length;
    while (left > 0 && pos > 0) if (/\d/.test(text[--pos])) left--;
    ref.current.setSelectionRange(pos, pos);
  });

  const handleChange = (e) => {
    const caret = e.target.selectionStart ?? e.target.value.length;
    let before = e.target.value.slice(0, caret).replace(/\D/g, "");
    const after = e.target.value.slice(caret).replace(/\D/g, "");
    // Menghapus titik berarti menghapus angka di depannya.
    if (e.nativeEvent.inputType === "deleteContentBackward" && before + after === String(value)) {
      before = before.slice(0, -1);
    }
    digitsAfterCaret.current = after.length;
    onChange((before + after).replace(/^0+(?=\d)/, "").slice(0, 9));
  };

  return (
    <div className="relative">
      <span aria-hidden="true" className="absolute left-4 top-1/2 -translate-y-1/2 text-base text-gray-600 dark:text-gray-400 font-bold">Rp</span>
      <input
        {...props}
        ref={ref}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="25.000"
        value={text}
        onChange={handleChange}
        aria-invalid={hasError || undefined}
        className={`${inputClass(hasError)} pl-12`}
      />
    </div>
  );
}

/* Foto masih berupa link Google Drive, tapi hasilnya langsung diperiksa lewat
   jalur gambar yang sama dengan menu pelanggan: kalau di sini tampil, di sana
   juga tampil. */
export function PhotoField({ value, onChange }) {
  const inputRef = useRef(null);
  const [isTyping, setIsTyping] = useState(false);
  const [problem, setProblem] = useState("");
  const [checked, setChecked] = useState({ src: null, ok: false });

  const link = (value || "").trim();
  const src = link && !isTyping ? menuImageSrc(link, "grid") : null;
  const status = !src ? "empty" : checked.src !== src ? "checking" : checked.ok ? "ok" : "broken";
  const showInput = status === "empty" || status === "broken";

  useEffect(() => {
    if (status !== "broken" || problem) return;
    setProblem(
      isDriveUrl(link)
        ? "Fotonya belum bisa dibuka. Di Google Drive, ubah aksesnya jadi “Siapa saja yang memiliki link”, lalu tempel lagi."
        : "Link ini tidak bisa dibuka sebagai foto. Pakai link foto dari Google Drive.",
    );
  }, [status, problem, link]);

  const accept = (text) => {
    setChecked({ src: null, ok: false });
    setProblem(/\/folders\//.test(text) ? "Ini link folder. Buka satu fotonya dulu, lalu salin link foto itu." : "");
    onChange(text);
  };

  const pasteFromClipboard = async () => {
    const text = await navigator.clipboard.readText().catch(() => null);
    if (text === null) return inputRef.current?.focus();
    if (!/^https?:\/\/\S+$/.test(text.trim())) {
      return setProblem("Belum ada link yang disalin. Salin dulu link fotonya di Google Drive.");
    }
    setIsTyping(false);
    accept(text.trim());
  };

  return (
    <Field id="menu-photo" label="Foto" optional>
      {(status === "checking" || status === "ok") && (
        <div className="flex items-center gap-4">
          <div className="relative w-24 h-24 shrink-0 rounded-xl overflow-hidden bg-gray-100 dark:bg-white/10">
            <img
              key={src}
              ref={(node) => {
                if (node?.complete && node.naturalWidth > 0 && checked.src !== src) setChecked({ src, ok: true });
              }}
              src={src}
              alt="Foto menu"
              onLoad={() => setChecked({ src, ok: true })}
              onError={() => setChecked({ src, ok: false })}
              className={`w-full h-full object-cover transition-opacity duration-200 ${status === "ok" ? "opacity-100" : "opacity-0"}`}
            />
            {status === "checking" && (
              <span aria-hidden="true" className="absolute inset-0 m-auto w-6 h-6 border-2 border-orange-700 border-t-transparent rounded-full animate-spin" />
            )}
          </div>
          <div className="min-w-0">
            <p role="status" className="text-sm font-semibold text-gray-800 dark:text-gray-200 mb-2">
              {status === "ok" ? "Fotonya bisa dilihat pelanggan ✓" : "Memeriksa foto…"}
            </p>
            <button
              type="button"
              onClick={() => {
                accept("");
                requestAnimationFrame(() => inputRef.current?.focus());
              }}
              className={secondaryButton}
            >
              Ganti foto
            </button>
          </div>
        </div>
      )}

      {showInput && (
        <>
          <div className="flex gap-2">
            <input
              id="menu-photo"
              ref={inputRef}
              type="text"
              inputMode="url"
              autoComplete="off"
              placeholder="Link foto Google Drive"
              value={value || ""}
              onFocus={() => value && setIsTyping(true)}
              onChange={(e) => {
                setIsTyping(e.nativeEvent.inputType !== "insertFromPaste");
                accept(e.target.value);
              }}
              onBlur={() => setIsTyping(false)}
              aria-invalid={!!problem || undefined}
              aria-describedby={problem ? "menu-photo-problem" : undefined}
              className={`${inputClass(!!problem)} min-w-0 flex-1`}
            />
            {/* Browser hanya membolehkan ini di https atau localhost. */}
            {navigator.clipboard?.readText && (
              <button type="button" onClick={pasteFromClipboard} className={secondaryButton}>
                Tempel
              </button>
            )}
          </div>
          {problem && (
            <p id="menu-photo-problem" role="alert" className="mt-1.5 text-sm font-semibold text-red-700 dark:text-red-400">
              {problem}
            </p>
          )}
          <details className="mt-1 text-sm text-gray-700 dark:text-gray-300">
            <summary className="min-h-[44px] flex items-center cursor-pointer font-bold text-orange-700 dark:text-orange-400 underline underline-offset-4">
              Cara mengambil link foto
            </summary>
            <ol className="list-decimal pl-5 pb-2 space-y-1">
              <li>Buka fotonya di Google Drive.</li>
              <li>Tekan <b>Bagikan</b>, lalu pilih <b>Siapa saja yang memiliki link</b>.</li>
              <li>Tekan <b>Salin link</b>, kembali ke sini, lalu tempel.</li>
            </ol>
          </details>
        </>
      )}
    </Field>
  );
}
