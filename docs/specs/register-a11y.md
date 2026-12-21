# Register accessibility: what is tested and the manual screen-reader pass

## Automated (CI)

- `tests/e2e/a11y-axe.spec.ts`: axe WCAG 2.2 A/AA on sign-up, onboarding, back office, product
  editor, till and its main dialogs, tender, billing and superadmin billing. Zero violations.
- `tests/e2e/register-keyboard.spec.ts`: the till by keyboard only (unlock, shift, cart, prompts,
  discount, park, cash and split payment, refund, scan, search, lock), focus position, dialog
  descriptions, live regions, a failed save, and the idle-lock warning.

Neither runs a screen reader. Names and live regions are read from the browser's accessibility tree.

## Manual pass (NOT yet done)

Windows, NVDA with Chrome; repeat on iPad with VoiceOver. Do not look at the screen after step 1.
Record pass or fail and what was actually said.

| #   | Do                                                          | Should hear                                                               |
| --- | ----------------------------------------------------------- | ------------------------------------------------------------------------- |
| 1   | Open a paired till                                          | "Who is using the till?" and each person's name and role                  |
| 2   | Choose a name, type the PIN, Unlock                         | The PIN label; digit count, never the digits                              |
| 3   | Open the shift                                              | Dialog title and what a float is; focus in the float field                |
| 4   | Add a product, then one with options and one age-restricted | "Added …"; each prompt's title and question                               |
| 5   | Change quantity, remove the last unit                       | Quantity; "Removed …"                                                     |
| 6   | Type a product name in search                               | How many products are shown                                               |
| 7   | Scan a known and an unknown barcode                         | "Added …"; "No product with barcode …"                                    |
| 8   | Pay: card part, then a wrong amount, then cash              | "Take payment"; what is still to pay; the error with its field            |
| 9   | Complete                                                    | "Sale complete" and the change due, then saved/printed; focus on New sale |
| 10  | Refund the sale                                             | Each step's heading; amount to give back                                  |
| 11  | Restaurant: split evenly                                    | Each person's share, in the payment window                                |
| 12  | Leave the till for 4 and a half minutes                     | The lock warning; any key keeps the till open                             |

Also to check by hand: 200% zoom and 320 px, tablet soft keyboard, a real scanner, touch use.
