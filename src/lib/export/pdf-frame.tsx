import "server-only";
import { StyleSheet, Text, View } from "@react-pdf/renderer";
import type { ReactNode } from "react";

// The PDF twin of `DocumentFrame` (src/components/receipt/parts.tsx): who it is from on the left,
// the title white on black with its facts on the right, a heavy rule, then the content.
const s = StyleSheet.create({
  head: {
    flexDirection: "row",
    justifyContent: "space-between",
    borderBottomWidth: 2,
    borderBottomColor: "#111111",
    paddingBottom: 8,
    marginBottom: 12,
  },
  from: { maxWidth: "55%" },
  about: { maxWidth: "42%", alignItems: "flex-end" },
  title: {
    fontSize: 14,
    fontFamily: "Helvetica-Bold",
    textAlign: "right",
    color: "#ffffff",
    backgroundColor: "#000000",
    paddingVertical: 4,
    paddingHorizontal: 8,
    marginBottom: 3,
  },
  fact: { marginTop: 2, textAlign: "right" },
});

export function PdfHeader({
  children,
  title,
  facts,
}: {
  /** The business: logo, name, address, VAT number. */
  children: ReactNode;
  title: string;
  facts: string[];
}) {
  return (
    <View style={s.head}>
      <View style={s.from}>{children}</View>
      <View style={s.about}>
        <Text style={s.title}>{title.toUpperCase()}</Text>
        {facts.map((f, i) => (
          <Text key={i} style={s.fact}>
            {f}
          </Text>
        ))}
      </View>
    </View>
  );
}
