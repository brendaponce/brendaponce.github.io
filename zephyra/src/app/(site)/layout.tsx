import localFont from "next/font/local";
import Shell from "./Shell";
import "./final.css";

const rothwell = localFont({ src: "../fonts/rothwell/Rothwell.otf", variable: "--font-rothwell", display: "swap" });

export default function FinalLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`fin ${rothwell.variable}`} data-theme="dark">
      <Shell>{children}</Shell>
    </div>
  );
}
