import "./style.css";
import "./theme.css";
export const metadata = {
  title: "AgentGuard · Security console",
  description: "Local policy and approvals lab",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
