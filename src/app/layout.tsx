import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-jakarta",
  display: "swap",
});

export const metadata: Metadata = {
  title: "BetiMusic | Personal Drive Music Player",
  description: "Private coastal music player streaming directly from your Google Drive.",
  appleWebApp: {
    capable: true,
    title: "BetiMusic",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: "/icons/betimusic-192.png",
    apple: "/icons/betimusic-512.png",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0A131F",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" data-theme="midnight" className={jakarta.variable} suppressHydrationWarning>
      <body className="coastal-backdrop antialiased">{children}</body>
    </html>
  );
}
