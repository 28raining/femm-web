import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Script from "next/script";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeBoot } from "@/lib/theme";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "FEMM Web — Serverless FEMM 5.0 Multi-Physics Studio",
  description:
    "100% browser-executed Finite Element Method Magnetics, Electrostatics, Heat Flow, and Current Flow studio powered by unmodified upstream FEMM 5.0 WebAssembly.",
};

const themeBootScript = `(function(){try{var t=localStorage.getItem("femm-theme");if(t==="light")document.documentElement.classList.remove("dark");else document.documentElement.classList.add("dark");var s=localStorage.getItem("femm-text-scale");if(s==="medium"||s==="max")document.documentElement.setAttribute("data-text-scale",s);}catch(e){}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`dark ${geistSans.variable} ${geistMono.variable} h-full overflow-hidden antialiased`}
    >
      <body className="h-full overflow-hidden bg-slate-950 text-slate-100">
        <Script id="femm-theme-boot" strategy="beforeInteractive">
          {themeBootScript}
        </Script>
        <ThemeBoot />
        <TooltipProvider>{children}</TooltipProvider>
      </body>
    </html>
  );
}
