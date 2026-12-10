import type { ReactNode } from "react";

export const metadata = {
  title: "Atlética Alfa Adrenérgica",
  description: "A maior torcida. Loja, eventos e plano sócio da Alfa Adrenérgica.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
