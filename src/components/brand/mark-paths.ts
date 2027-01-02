/** The Tillflow mark (owner's logo, 2027-01-02), drawn on an 800 x 800 canvas. Screens and invoices share it. */
export const MARK = {
  /** The mark itself, without the empty space around it. */
  viewBox: "150 214 496 370",
  bar: "M155 346C181 268 232 227 310 227H573C598 227 620 224 641 219C615 284 571 311 510 311H452C372 311 342 380 317 467C306 506 300 530 293 578C291 482 300 380 348 315L240 311C208 311 178 323 155 346Z",
  leaf: "M611 307C577 320 548 323 522 323C400 324 365 394 332 455C318 490 304 530 292 579C296 560 304 535 312 510C330 455 385 418 450 415C530 415 581 375 611 307Z",
  fold: "M442 416C431 500 398 570 292 579C299 548 306 520 320 490C345 445 385 420 442 416Z",
  navy: "#232c35",
  /** For dark surfaces, where the navy would not show. */
  chalk: "#eceae4",
  leafStops: [
    ["0", "#ee6f12"],
    ["0.45", "#f17716"],
    ["1", "#ff9f2e"],
  ],
  foldStops: [
    ["0", "#a73c02"],
    ["0.45", "#d0560a"],
    ["1", "#f17716"],
  ],
  leafLine: { x1: 330, y1: 470, x2: 611, y2: 307 },
  foldLine: { x1: 436, y1: 420, x2: 310, y2: 560 },
} as const;
