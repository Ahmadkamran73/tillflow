import type { ReactElement } from "react";

/**
 * One email: a static subject (never any name, address, amount or number: the details go in the
 * body) and a React tree that renders to both the HTML and the plain-text part.
 */
export type Template<P> = {
  subject: (props: P) => string;
  render: (props: P) => ReactElement;
};
