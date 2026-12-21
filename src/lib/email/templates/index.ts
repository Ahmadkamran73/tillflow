import * as account from "./account";
import * as billing from "./billing";
import * as ops from "./ops";

// `PayDetails` is a type export of ./billing, so only the template objects are spread in.
export const templates = { ...account, ...billing, ...ops };
export type TemplateName = keyof typeof templates;
export type PropsOf<N extends TemplateName> = Parameters<(typeof templates)[N]["subject"]>[0];
