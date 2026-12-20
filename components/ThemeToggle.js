"use client";

import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { usePathname } from "next/navigation";

const applyTheme = (dark) => {
    document.documentElement.classList.toggle("dark", dark);
    localStorage.setItem("theme", dark ? "dark" : "light");
};

// Tema baru menyebar berbentuk lingkaran dari tombol yang ditekan. Browser yang
// belum mendukung, atau HP yang disetel "kurangi gerakan", langsung berganti.
const revealTheme = (button, update) => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!document.startViewTransition || reduceMotion) {
        update();
        return;
    }
    const root = document.documentElement;
    const rect = button.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));

    root.classList.add("theme-switching");
    const transition = document.startViewTransition(() => flushSync(update));
    transition.ready
        .then(() => root.animate(
            { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
            { duration: 450, easing: "cubic-bezier(0.4,0,0.2,1)", pseudoElement: "::view-transition-new(root)" },
        ))
        .catch(() => {}); // Animasi dilewati browser; temanya tetap berganti.
    transition.finished.finally(() => root.classList.remove("theme-switching"));
};

const iconProps = {
    width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
    strokeWidth: 2.2, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": true,
};

const MoonIcon = () => (
    <svg {...iconProps}>
        <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />
    </svg>
);

const SunIcon = () => (
    <svg {...iconProps}>
        <circle cx="12" cy="12" r="4.5" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
);

// Dashboard dan halaman menu punya bar sendiri yang sticky di atas — toggle
// mengambang ini akan tumpang-tindih di sana, jadi disembunyikan; keduanya
// memasang instance-nya sendiri lewat prop `inline`.
//
// `labeled`: tombol bertulisan untuk halaman pelanggan. Saklar tanpa teks tidak
// dimengerti orang awam, jadi tombolnya menyebut apa yang terjadi kalau ditekan.
export default function ThemeToggle({ inline = false, labeled = false }) {
    const pathname = usePathname();
    const [isDark, setIsDark] = useState(false);
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        setMounted(true);
        setIsDark(document.documentElement.classList.contains("dark"));
    }, []);

    if (!inline && (pathname?.startsWith("/dashboard") || pathname?.startsWith("/menu"))) {
        return null;
    }

    const toggle = (e) => {
        const next = !isDark;
        const update = () => {
            setIsDark(next);
            applyTheme(next);
        };
        if (labeled) revealTheme(e.currentTarget, update);
        else update();
    };

    if (labeled) {
        // Kedua versi dirender dan dipilih lewat CSS `dark:`, jadi tulisannya
        // sudah benar sejak HTML pertama, sebelum JavaScript selesai dimuat.
        const face = "flex-col items-center justify-center gap-0.5";
        return (
            <button
                type="button"
                onClick={toggle}
                className="min-w-[72px] h-[52px] px-1.5 rounded-xl border border-gray-200 dark:border-white/15 bg-white dark:bg-white/[0.06] text-gray-800 dark:text-gray-100 text-[12px] font-bold leading-tight whitespace-nowrap active:scale-95 transition-transform duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
            >
                <span className={`flex dark:hidden ${face}`}>
                    <span className="animate-iconIn"><MoonIcon /></span>
                    Mode gelap
                </span>
                <span className={`hidden dark:flex ${face}`}>
                    <span className="animate-iconIn"><SunIcon /></span>
                    Mode terang
                </span>
            </button>
        );
    }

    if (!mounted) {
        // Static placeholder shown before hydration — pure CSS (no JS state), so it's
        // visible immediately instead of leaving a blank gap while JS loads on mobile.
        return (
            <div
                className="relative w-12 h-6 rounded-full bg-gray-200 dark:bg-white/10 border border-gray-300/60 dark:border-white/10 shadow-sm"
                aria-hidden="true"
            >
                <span className="absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-sm" />
            </div>
        );
    }

    return (
        <button
            type="button"
            onClick={toggle}
            aria-label="Mode gelap"
            aria-pressed={isDark}
            /* before: memperluas area sentuh jadi 44px tanpa mengubah ukurannya. */
            className="relative before:absolute before:-inset-x-1 before:-inset-y-[11px] before:content-[''] w-12 h-6 rounded-full bg-gray-200 dark:bg-gradient-to-r dark:from-indigo-500 dark:to-purple-500 border border-gray-300/60 dark:border-transparent shadow-sm transition-colors duration-300 active:scale-90 focus:outline-none focus:ring-2 focus:ring-primary/40"
        >
            <span
                className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow-sm flex items-center justify-center text-[10px] transition-transform duration-300 ease-out ${
                    isDark ? "translate-x-6 rotate-[360deg]" : "translate-x-0"
                }`}
            >
                {isDark ? "🌙" : "☀️"}
            </span>
        </button>
    );
}
