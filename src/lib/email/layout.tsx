import type { CSSProperties, ReactNode } from "react";

/**
 * Shared email shell. Plain React elements with inline styles (no email component library:
 * `@react-email/components` is unsupported). Table layout, 600 px, light colours that stay readable
 * when a mail client forces dark mode. The plain-text part is rendered from the same tree.
 */

const font = "Helvetica, Arial, sans-serif";
const ink = "#1b1a17";
const muted = "#5c5850";
const ember = "#c8430f"; // darker than the app's ember so white text on it passes 4.5:1

const s = {
  body: { margin: 0, padding: 0, backgroundColor: "#f3efe7", fontFamily: font } as CSSProperties,
  card: { backgroundColor: "#ffffff", borderRadius: 8, padding: "28px 32px" } as CSSProperties,
  h1: { margin: "0 0 16px", fontSize: 22, lineHeight: "28px", color: ink } as CSSProperties,
  p: { margin: "0 0 14px", fontSize: 16, lineHeight: "24px", color: ink } as CSSProperties,
  small: { margin: "0 0 8px", fontSize: 13, lineHeight: "20px", color: muted } as CSSProperties,
};

export function Layout({
  preview,
  title,
  children,
  supportEmail = "support@tillflow.ie",
}: {
  /** Inbox preview line. Same no-personal-data rule as the subject. */
  preview: string;
  title: string;
  children: ReactNode;
  supportEmail?: string;
}) {
  return (
    <html lang="en-IE">
      {/* eslint-disable-next-line @next/next/no-head-element -- an email document, not a Next page */}
      <head>
        <meta httpEquiv="Content-Type" content="text/html; charset=UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title}</title>
      </head>
      <body style={s.body}>
        <div style={{ display: "none", maxHeight: 0, overflow: "hidden" }}>{preview}</div>
        <table role="presentation" width="100%" cellPadding={0} cellSpacing={0}>
          <tbody>
            <tr>
              <td align="center" style={{ padding: "24px 12px" }}>
                <table
                  role="presentation"
                  width="100%"
                  cellPadding={0}
                  cellSpacing={0}
                  style={{ maxWidth: 600 }}
                >
                  <tbody>
                    <tr>
                      <td
                        style={{ padding: "0 0 12px", fontSize: 18, fontWeight: 700, color: ink }}
                      >
                        Tillflow <span style={{ color: ember }}>POS</span>
                      </td>
                    </tr>
                    <tr>
                      <td style={s.card}>
                        <h1 style={s.h1}>{title}</h1>
                        {children}
                      </td>
                    </tr>
                    <tr>
                      <td style={{ padding: "16px 4px 0" }}>
                        <p style={s.small}>
                          Questions? Reply to this email or write to {supportEmail}. This message
                          was sent by Tillflow POS (tillflow.ie).
                        </p>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
          </tbody>
        </table>
      </body>
    </html>
  );
}

export const P = ({ children }: { children: ReactNode }) => <p style={s.p}>{children}</p>;
export const Small = ({ children }: { children: ReactNode }) => <p style={s.small}>{children}</p>;

export function Button({ href, children }: { href: string; children: ReactNode }) {
  return (
    <p style={{ margin: "20px 0" }}>
      <a
        href={href}
        style={{
          display: "inline-block",
          backgroundColor: ember,
          color: "#ffffff",
          fontWeight: 700,
          fontSize: 16,
          textDecoration: "none",
          padding: "12px 24px",
          borderRadius: 999,
        }}
      >
        {children}
      </a>
    </p>
  );
}

/** Label / value rows (bank details, totals). Reads as "Label: value" in the text version. */
export function Facts({ rows }: { rows: [label: string, value: string][] }) {
  return (
    <table
      role="presentation"
      width="100%"
      cellPadding={0}
      cellSpacing={0}
      style={{ margin: "0 0 16px", borderTop: "1px solid #e4dfd3" }}
    >
      <tbody>
        {rows.map(([label, value]) => (
          <tr key={label}>
            <td
              style={{
                padding: "8px 8px 8px 0",
                fontSize: 14,
                color: muted,
                borderBottom: "1px solid #e4dfd3",
                width: "38%",
                verticalAlign: "top",
              }}
            >
              {label}:
            </td>
            <td
              style={{
                padding: "8px 0",
                fontSize: 15,
                color: ink,
                borderBottom: "1px solid #e4dfd3",
                fontWeight: 600,
              }}
            >
              {value}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Pre-formatted lines (receipt, Z-report): monospace, whitespace kept. */
export function Mono({ text }: { text: string }) {
  return (
    <pre
      style={{
        margin: "0 0 16px",
        padding: 12,
        backgroundColor: "#f7f5f0",
        fontFamily: "Courier New, monospace",
        fontSize: 13,
        lineHeight: "18px",
        color: ink,
        whiteSpace: "pre-wrap",
        overflowX: "auto",
      }}
    >
      {text}
    </pre>
  );
}
