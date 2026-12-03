import "server-only";
import { render } from "@react-email/render";
import type { ReactElement } from "react";
import { sendMail, type MailResult } from "@/lib/email";
import { templates, type PropsOf, type TemplateName } from "./templates";

/**
 * Platform mailbox. EMAIL_FROM is no-reply@tillflow.ie once that mailbox has SPF/DKIM/DMARC;
 * until then ALERT_FROM (the Gmail sender) is used. Replies go to support.
 */
function sender(displayName?: string) {
  const configured = process.env.EMAIL_FROM || process.env.ALERT_FROM || "";
  const address = /<([^>]+)>/.exec(configured)?.[1] ?? configured;
  if (!address) return undefined;
  const name = (displayName ?? "Tillflow").replace(/[\r\n"<>]/g, " ").trim() || "Tillflow";
  return { name, address };
}

export const replyToAddress = () => process.env.EMAIL_REPLY_TO || "support@tillflow.ie";

export type RenderedEmail = { subject: string; html: string; text: string };

export async function renderEmail<N extends TemplateName>(
  name: N,
  props: PropsOf<N>,
): Promise<RenderedEmail> {
  // The union of template types cannot be narrowed by `name`; each entry matches its own props.
  const t = templates[name] as unknown as {
    subject: (p: PropsOf<N>) => string;
    render: (p: PropsOf<N>) => ReactElement;
  };
  const tree = t.render(props);
  const [html, text] = await Promise.all([render(tree), render(tree, { plainText: true })]);
  return { subject: t.subject(props), html, text };
}

/** Renders and sends one email. Never throws; never logs the recipient or the props. */
export async function sendTemplate<N extends TemplateName>(m: {
  to: string | undefined;
  template: N;
  props: PropsOf<N>;
  /** Shown as the sender's name (a receipt shows the shop). Default "Tillflow". */
  fromName?: string;
  attachments?: { filename: string; content: Buffer; contentType: string }[];
}): Promise<MailResult> {
  try {
    const { subject, html, text } = await renderEmail(m.template, m.props);
    return await sendMail({
      from: sender(m.fromName),
      to: m.to,
      replyTo: replyToAddress(),
      subject,
      text,
      html,
      attachments: m.attachments,
    });
  } catch {
    return "failed";
  }
}
