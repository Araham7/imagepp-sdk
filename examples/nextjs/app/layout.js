export const metadata = { title: "imagepp + next/image" };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: "sans-serif", maxWidth: 900, margin: "2rem auto" }}>{children}</body>
    </html>
  );
}
