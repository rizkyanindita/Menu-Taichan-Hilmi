import { getBrandColor } from "@/lib/brand";

export default async function MenuLayout({ children, params }) {
    const { cafeId } = await params;
    return (
        <div className="min-h-screen bg-[#FCFCFB] dark:bg-[#0a0a0a] transition-colors duration-300">
            {/* Dipasang di :root, bukan di div ini, karena popup dan sheet
                dirender langsung di <body>. */}
            <style>{`:root{--brand:${getBrandColor(cafeId)}}`}</style>
            {/* Minimalist Layout - Removed fixed header for editorial feel */}
            {children}
        </div>
    );
}
